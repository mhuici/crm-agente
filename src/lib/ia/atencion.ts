import "server-only";
import { randomUUID } from "node:crypto";
import { conSistema, type Ctx } from "../base";
import { registrar } from "../dominio/acciones";
import { cambiarEstadoTurno, horarios, huecos, recursos, reprogramar, reservar, servicios, turnosDe, verTurno, type Turno } from "../dominio/agenda";
import { reservarConSena, verCuenta } from "../dominio/cobros";
import { anotar, cambiarContacto, campos, etapas, moverContacto, verContacto } from "../dominio/contactos";
import { verNegocio } from "../dominio/negocios";
import { saberActivo } from "../dominio/saber";
import { ErrorNegocio, noEsta } from "../errores";
import { fechaLarga, plata } from "../fechas";
import { cerrarEnlace, pedirEnlace } from "../mercadopago/cobrar";
import { pensar, type Charla, type Decision, type Manos, type TurnoVisto } from "./atencion-cerebro";
import type { Llamar } from "./nucleo";

export type { Decision };

/** Lo que el agente sabe del negocio. Nada de contactos. */
export async function leerNegocio(c: Ctx): Promise<Pick<Charla, "negocio" | "servicios" | "recursos" | "horarios" | "etapas" | "campos" | "saber">> {
  // Sin Mercado Pago conectado no hay cómo cobrarla: el agente reserva como si no hubiera seña.
  const cobra = !!(await verCuenta(c)), ss = (await servicios(c)).map((s) => (cobra ? s : { ...s, sena: null }));
  return { negocio: await verNegocio(c), servicios: ss, recursos: await recursos(c), horarios: await horarios(c), etapas: await etapas(c), campos: await campos(c), saber: await saberActivo(c) };
}
/** Respuestas del agente en el mes, en la zona del negocio. Las que no salieron no cuentan. */
export const respuestasDelMes = async (c: Ctx) => (await c.q<{ n: number }>(
  // El comienzo del mes se saca primero: así busca por fecha y no repasa todos los mensajes.
  `select count(*) as n from mensaje where autor = 'agente' and estado <> 'fallido' and creado_en >= (select date_trunc('month', now() at time zone zona) at time zone zona from negocio where id = app_negocio())`))[0].n;

const NO_LEE: [RegExp, que: string, texto: string][] = [
  [/audio|voz|voice/i, "un audio", "Recibimos tu audio. Lo escucha una persona del equipo y te contesta."],
  [/imag|foto|sticker/i, "una imagen", "Recibimos tu imagen. La mira una persona del equipo y te contesta."],
  [/video/i, "un video", "Recibimos tu video. Lo mira una persona del equipo y te contesta."],
];

/**
 * Decide qué contestar en una charla. Puede reservar turnos o mover al contacto con el que habla, pero no manda ni guarda mensajes:
 * eso lo hace quien la llama (src/lib/whatsapp). `persona`: el agente frena; si trae `texto`, se manda antes de frenar.
 */
export async function pensarRespuesta(negocioId: string, conversacionId: string, o: { llamar?: Llamar } = {}): Promise<Decision> {
  const leido = await conSistema(negocioId, async (c): Promise<{ decision: Decision } | { charla: Charla; contactoId: string }> => {
    const [conv] = await c.q<{ contacto_id: string; atiende: string; motivo_persona: string | null }>("select contacto_id, atiende, motivo_persona from conversacion where id = $1", [conversacionId]);
    if (!conv) throw noEsta("La conversación");
    const n = await leerNegocio(c);
    if (!n.negocio.agente_activo) return { decision: { tipo: "persona", motivo: "El agente está apagado." } };
    if (conv.atiende === "persona") return { decision: { tipo: "persona", motivo: conv.motivo_persona ?? "La charla la lleva una persona." } };

    // Un mensaje automático es algo que dijo el negocio, pero no contesta nada: no cuenta como respuesta.
    const todos = (await c.q<{ autor: string; tipo: string; texto: string; creado_en: Date }>(
      "select autor, tipo, texto, creado_en from mensaje where conversacion_id = $1 and tipo <> 'reaccion' and estado <> 'fallido' order by creado_en desc, id desc limit 30", [conversacionId])).reverse();
    const mensajes = todos.slice(0, todos.findLastIndex((m) => m.autor !== "sistema") + 1);
    const pendientes = mensajes.slice(mensajes.findLastIndex((m) => m.autor === "agente" || m.autor === "persona") + 1).filter((m) => m.autor === "cliente");
    if (!pendientes.length) throw new ErrorNegocio("sin_pendientes", "No hay mensajes del cliente sin contestar.");

    // El tope es un límite de gasto: pasado ese número no sale ni el aviso.
    if ((await respuestasDelMes(c)) >= n.negocio.tope_respuestas) return { decision: { tipo: "persona", motivo: `El agente llegó al tope de ${n.negocio.tope_respuestas} respuestas de este mes.` } };
    // Aunque después haya escrito, la respuesta puede depender de lo que mandó.
    const ajeno = pendientes.find((m) => m.tipo !== "texto" || !m.texto.trim());
    if (ajeno) {
      const [, que, texto] = NO_LEE.find(([re]) => re.test(ajeno.tipo)) ?? [null, "algo que no es texto", "Recibimos lo que mandaste. Lo mira una persona del equipo y te contesta."];
      return { decision: { tipo: "persona", motivo: `Mandó ${que} y el agente solo lee texto.`, texto } };
    }

    const k = await verContacto(c, conv.contacto_id), turnos = (await turnosDe(c, k.id)).filter((t) => t.inicio > new Date()).reverse();
    // Se cortó entre guardar el lugar y tener el enlace: no hay cómo confirmarlo, y eso no queda a criterio de la IA.
    const trunco = turnos.find((t) => t.estado === "retenido" && sigueEnPie(t) && t.sena?.estado === "pendiente" && !t.sena.enlace);
    if (trunco) return { decision: { tipo: "persona", motivo: `El lugar para ${trunco.titulo}, ${fechaLarga(trunco.inicio, n.negocio.zona)}, quedó guardado sin el enlace de la seña. Confirmalo o soltalo desde la Agenda.`, texto: "Ahora no puedo generar el enlace para la seña, así que el turno todavía no está confirmado. Te va a contestar una persona del equipo para seguir." } };
    // Lo que tocó después del último mensaje que salió: pensó una respuesta y no se llegó a mandar. Lo que nació y se soltó en el medio, el cliente no lo vio nunca.
    const tocados = new Map((await c.q<{ id: string; nacio: boolean }>(
      `select x.fila_id as id, bool_or(x.antes is null) as nacio from accion a join accion_cambio x on x.negocio_id = a.negocio_id and x.accion_id = a.id
       where a.agente = 'atencion' and a.deshecha_en is null and x.tabla = 'turno' and x.fila_id = any($1)
         and a.creada_en > coalesce((select max(creado_en) from mensaje where conversacion_id = $2 and autor in ('agente', 'persona') and estado <> 'fallido'), '-infinity') group by x.fila_id`, [turnos.map((t) => t.id), conversacionId])).map((x) => [x.id, x.nacio]));
    const conAviso = (t: Turno): TurnoVisto => ({ ...visto(t), ...(tocados.has(t.id) && !(t.estado === "cancelado" && tocados.get(t.id)) && { sinAvisar: true }) });
    return {
      contactoId: k.id,
      charla: {
        ...n,
        contacto: { nombre: k.nombre, telefono: k.telefono, etapaId: k.etapa_id, datos: Object.fromEntries(n.campos.filter((x) => k.datos[x.id]).map((x) => [x.nombre, k.datos[x.id]])) },
        turnos: turnos.filter(sigueEnPie).map(conAviso), cancelados: turnos.filter((t) => t.estado === "cancelado").map(conAviso),
        mensajes: mensajes.map((m) => ({ de: m.autor === "cliente" ? "cliente" : "negocio", texto: m.texto, cuando: m.creado_en })),
      },
    };
  });
  if ("decision" in leido) return leido.decision;
  const { decision, hizo, fallo } = await pensar(leido.charla, manosDelContacto(negocioId, conversacionId, leido.contactoId), o);
  // Un tropiezo de la IA se vuelve a intentar antes de molestar a una persona, salvo que ya haya hecho algo.
  if (fallo?.codigo === "ia_caida" && !hizo.length) { fallo.paraElCliente = decision.texto; throw fallo; }
  return decision;
}

const sigueEnPie = (t: Turno) => t.estado === "reservado" || (t.estado === "retenido" && t.vence_en! > new Date());
const visto = (t: Turno): TurnoVisto => ({
  id: t.id, servicioId: t.servicio_id, servicio: t.titulo, inicio: t.inicio, fin: t.fin, recurso: t.recurso,
  ...(t.sena && (t.estado === "retenido" || t.sena.estado === "pagado") && { sena: { monto: t.sena.monto, pagada: t.estado !== "retenido", enlace: t.sena.enlace ?? "", hasta: t.vence_en ?? t.inicio } }),
});

/** Las herramientas de verdad. Todo lo que cambian queda registrado junto, para poder deshacerlo. */
function manosDelContacto(negocioId: string, conversacionId: string, contactoId: string): Manos {
  const pedidoId = randomUUID();
  const cambiar = <T>(nombre: string, fn: (c: Ctx) => Promise<{ valor: T; resumen: string }>) => conSistema(negocioId, async (c) => {
    // Si alguien del equipo tomó la charla mientras la IA pensaba, el agente ya no toca nada.
    const [v] = await c.q<{ atiende: string }>("select atiende from conversacion where id = $1 for share", [conversacionId]);
    if (v?.atiende !== "agente") throw new ErrorNegocio("charla_tomada", "Una persona del equipo tomó esta charla: no se puede cambiar nada. Usá pasar_a_persona.");
    return registrar(c, { pedidoId, agente: "atencion", herramienta: nombre }, () => fn(c));
  });
  const suyo = async (c: Ctx, id: string) => {
    await c.q("select 1 from turno where id = $1 for update", [id]);
    const t = await verTurno(c, id);
    if (t.contacto_id !== contactoId) throw noEsta("Ese turno de este cliente");
    if (!sigueEnPie(t) || t.inicio <= new Date()) throw new ErrorNegocio("turno_cerrado", "Ese turno ya pasó o ya no está reservado.");
    return t;
  };
  const quien = async (c: Ctx) => { const [k] = await c.q<{ nombre: string; zona: string }>("select k.nombre, n.zona from contacto k join negocio n on n.id = k.negocio_id where k.id = $1", [contactoId]); return { nombre: k.nombre, cuando: (d: Date) => fechaLarga(d, k.zona) }; };

  return {
    horarios: (f) => conSistema(negocioId, (c) => huecos(c, f)),
    reservar: async (f) => {
      const t = await cambiar("reservar_turno", async (c) => {
        const conSena = !!(await verCuenta(c)) && !!(await servicios(c)).find((s) => s.id === f.servicioId)?.sena;
        const t = await (conSena ? reservarConSena : reservar)(c, { ...f, contactoId, origen: "atencion" }), k = await quien(c);
        return { valor: t, resumen: conSena ? `Le guardó el lugar a ${k.nombre} para ${t.titulo}, ${k.cuando(t.inicio)}, hasta que pague la seña de ${plata(t.sena!.monto)}` : `Reservó ${t.titulo} para ${k.nombre}: ${k.cuando(t.inicio)}` };
      });
      // El enlace se pide con la reserva ya guardada: nada de internet con la base tomada.
      return visto(t.estado !== "retenido" ? t : await pedirEnlace(negocioId, t.id, (c) => registrar(c, { pedidoId, agente: "atencion", herramienta: "soltar_turno" }, async () => {
        await cambiarEstadoTurno(c, t.id, "cancelado");
        return { valor: undefined, resumen: "Soltó el lugar: no se pudo hacer el enlace de la seña" };
      })));
    },
    reprogramar: (id, inicio) => cambiar("reprogramar_turno", async (c) => {
      const antes = await suyo(c, id), t = await reprogramar(c, id, inicio), k = await quien(c);
      return { valor: visto(t), resumen: `Cambió el turno de ${k.nombre}: ${t.titulo}, del ${k.cuando(antes.inicio)} al ${k.cuando(t.inicio)}` };
    }),
    cancelar: async (id) => {
      const esperaba = await cambiar("cancelar_turno", async (c) => {
        const t = await suyo(c, id), k = await quien(c);
        // Qué pasa con la plata lo decide una persona.
        if (t.sena?.estado === "pagado") throw new ErrorNegocio("sena_paga", "Ese turno tiene la seña paga: lo tiene que cancelar una persona. Usá pasar_a_persona.");
        await cambiarEstadoTurno(c, id, "cancelado");
        return { valor: t.estado === "retenido", resumen: `Canceló el turno de ${k.nombre}: ${t.titulo}, ${k.cuando(t.inicio)}` };
      });
      if (esperaba) await cerrarEnlace(negocioId, id);
    },
    anotar: (texto) => cambiar("anotar", async (c) => { await anotar(c, contactoId, texto, "atencion"); return { valor: undefined, resumen: `Anotó en ${(await quien(c)).nombre}: ${texto}` }; }),
    mover: (e) => cambiar("mover_etapa", async (c) => { await moverContacto(c, contactoId, e.id); return { valor: undefined, resumen: `Movió a ${(await quien(c)).nombre} a ${e.nombre}` }; }),
    guardar: (d) => cambiar("guardar_dato", async (c) => { await cambiarContacto(c, contactoId, d); return { valor: undefined, resumen: `Guardó un dato de ${(await quien(c)).nombre}: ${[d.nombre, d.correo, ...Object.values(d.datos ?? {})].filter(Boolean).join(", ")}` }; }),
  };
}
