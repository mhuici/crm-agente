import "server-only";
import { randomUUID } from "node:crypto";
import { conSistema, type Ctx } from "../base";
import { registrar } from "../dominio/acciones";
import { cambiarEstadoTurno, horarios, huecos, recursos, reprogramar, reservar, servicios, turnosDe, verTurno, type Turno } from "../dominio/agenda";
import { anotar, cambiarContacto, campos, etapas, moverContacto, verContacto } from "../dominio/contactos";
import { verNegocio } from "../dominio/negocios";
import { saberActivo } from "../dominio/saber";
import { ErrorNegocio, noEsta } from "../errores";
import { fechaLarga } from "../fechas";
import { pensar, type Charla, type Decision, type Manos, type TurnoVisto } from "./atencion-cerebro";
import type { Llamar } from "./nucleo";

export type { Decision };

/** Lo que el agente sabe del negocio. Nada de contactos. */
export async function leerNegocio(c: Ctx): Promise<Pick<Charla, "negocio" | "servicios" | "recursos" | "horarios" | "etapas" | "campos" | "saber">> {
  return { negocio: await verNegocio(c), servicios: await servicios(c), recursos: await recursos(c), horarios: await horarios(c), etapas: await etapas(c), campos: await campos(c), saber: await saberActivo(c) };
}
/** Respuestas del agente en el mes, en la zona del negocio. Las que no salieron no cuentan. */
export const respuestasDelMes = async (c: Ctx) => (await c.q<{ n: number }>(
  `select count(*) as n from mensaje m join negocio g on g.id = m.negocio_id where m.autor = 'agente' and m.estado <> 'fallido' and m.creado_en >= date_trunc('month', now() at time zone g.zona) at time zone g.zona`))[0].n;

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
    return {
      contactoId: k.id,
      charla: {
        ...n,
        contacto: { nombre: k.nombre, telefono: k.telefono, etapaId: k.etapa_id, datos: Object.fromEntries(n.campos.filter((x) => k.datos[x.id]).map((x) => [x.nombre, k.datos[x.id]])) },
        turnos: turnos.filter((t) => t.estado === "reservado").map(visto), cancelados: turnos.filter((t) => t.estado === "cancelado").map(visto),
        mensajes: mensajes.map((m) => ({ de: m.autor === "cliente" ? "cliente" : "negocio", texto: m.texto, cuando: m.creado_en })),
      },
    };
  });
  if ("decision" in leido) return leido.decision;
  return (await pensar(leido.charla, manosDelContacto(negocioId, conversacionId, leido.contactoId), o)).decision;
}

const visto = (t: Turno): TurnoVisto => ({ id: t.id, servicioId: t.servicio_id, servicio: t.titulo, inicio: t.inicio, fin: t.fin, recurso: t.recurso });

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
    if (t.estado !== "reservado" || t.inicio <= new Date()) throw new ErrorNegocio("turno_cerrado", "Ese turno ya pasó o ya no está reservado.");
    return t;
  };
  const quien = async (c: Ctx) => { const [k] = await c.q<{ nombre: string; zona: string }>("select k.nombre, n.zona from contacto k join negocio n on n.id = k.negocio_id where k.id = $1", [contactoId]); return { nombre: k.nombre, cuando: (d: Date) => fechaLarga(d, k.zona) }; };

  return {
    horarios: (f) => conSistema(negocioId, (c) => huecos(c, f)),
    reservar: (f) => cambiar("reservar_turno", async (c) => {
      const t = await reservar(c, { ...f, contactoId, origen: "atencion" }), k = await quien(c);
      return { valor: visto(t), resumen: `Reservó ${t.titulo} para ${k.nombre}: ${k.cuando(t.inicio)}` };
    }),
    reprogramar: (id, inicio) => cambiar("reprogramar_turno", async (c) => {
      const antes = await suyo(c, id), t = await reprogramar(c, id, inicio), k = await quien(c);
      return { valor: visto(t), resumen: `Cambió el turno de ${k.nombre}: ${t.titulo}, del ${k.cuando(antes.inicio)} al ${k.cuando(t.inicio)}` };
    }),
    cancelar: (id) => cambiar("cancelar_turno", async (c) => {
      const t = await suyo(c, id), k = await quien(c);
      await cambiarEstadoTurno(c, id, "cancelado");
      return { valor: undefined, resumen: `Canceló el turno de ${k.nombre}: ${t.titulo}, ${k.cuando(t.inicio)}` };
    }),
    anotar: (texto) => cambiar("anotar", async (c) => { await anotar(c, contactoId, texto, "atencion"); return { valor: undefined, resumen: `Anotó en ${(await quien(c)).nombre}: ${texto}` }; }),
    mover: (e) => cambiar("mover_etapa", async (c) => { await moverContacto(c, contactoId, e.id); return { valor: undefined, resumen: `Movió a ${(await quien(c)).nombre} a ${e.nombre}` }; }),
    guardar: (d) => cambiar("guardar_dato", async (c) => { await cambiarContacto(c, contactoId, d); return { valor: undefined, resumen: `Guardó un dato de ${(await quien(c)).nombre}: ${[d.nombre, d.correo, ...Object.values(d.datos ?? {})].filter(Boolean).join(", ")}` }; }),
  };
}
