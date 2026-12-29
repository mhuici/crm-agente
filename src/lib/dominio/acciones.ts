import "server-only";
import type { Ctx, Rol } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { plata } from "../fechas";
import { crearTarea } from "./agenda";
import { miembros } from "./negocios";

/** Corre un cambio hecho por un agente y deja anotado cómo deshacerlo. Si falla, no queda nada. */
export function registrar<T>(c: Ctx, d: { pedidoId: string; agente: "interno" | "atencion"; herramienta: string }, fn: () => Promise<{ valor: T; resumen: string }>): Promise<T> {
  return c.intentar(async () => {
    const [{ id }] = await c.q<{ id: string }>("insert into accion (negocio_id, pedido_id, agente, usuario_id, herramienta) values ($1, $2, $3, $4, $5) returning id", [c.negocioId, d.pedidoId, d.agente, c.usuarioId, d.herramienta]);
    await c.q("select set_config('app.accion', $1, true)", [id]);
    const { valor, resumen } = await fn();
    await c.q("select set_config('app.accion', '', true)");
    await c.q("update accion set resumen = $2 where id = $1", [id, resumen.slice(0, 500)]);
    return valor;
  });
}

/** Deshace todo lo que salió de un pedido, o nada. Devuelve cuántas acciones deshizo: 0 si ya estaba deshecho. */
export async function deshacer(c: Ctx, pedidoId: string): Promise<number> {
  try { return (await c.q<{ n: number }>("select deshacer_pedido($1) as n", [pedidoId]))[0].n; }
  catch (e) {
    const { code, detail, message } = e as { code?: string; detail?: string; message?: string };
    if (message === "cambio_posterior" && detail) throw noSePuede(JSON.parse(detail));
    if (code === "40P01") throw new ErrorNegocio("ocupado", "Alguien está cambiando lo mismo en este momento. Probá de nuevo.");
    throw e;
  }
}
/** Después se borran las copias que permiten deshacer (limpiar_registros). */
export const DIAS_PARA_DESHACER = 90;
/** Para el botón Deshacer: si no había nada por deshacer, dice por qué. */
export async function deshacerOExplicar(c: Ctx, pedidoId: string): Promise<void> {
  const [{ viejo }] = await c.q<{ viejo: boolean | null }>("select bool_or(creada_en < now() - make_interval(days => $2)) as viejo from accion where pedido_id = $1 and deshecha_en is null", [pedidoId, DIAS_PARA_DESHACER]);
  if (viejo) throw new ErrorNegocio("muy_viejo", `Pasaron más de ${DIAS_PARA_DESHACER} días: ya no se puede deshacer. Si hace falta, cambialo a mano.`);
  await soltarSenas(c, pedidoId);
  // Lo que el agente de atención hizo con un turno, el cliente ya lo sabe por el chat.
  const avisar = await c.q<{ id: string; nombre: string }>(
    `select distinct k.id, k.nombre from accion a join accion_cambio x on x.negocio_id = a.negocio_id and x.accion_id = a.id join contacto k on k.id = (coalesce(x.despues, x.antes) ->> 'contacto_id')::uuid
     where a.pedido_id = $1 and a.agente = 'atencion' and a.deshecha_en is null and x.tabla = 'turno'`, [pedidoId]);
  if (await deshacer(c, pedidoId)) {
    // Si se había soltado un lugar que esperaba la seña, el turno vuelve a esperar y su seña también.
    await c.q("update cobro b set estado = 'pendiente' from turno t where t.id = b.turno_id and t.estado = 'retenido' and b.estado = 'anulado' and t.id in (select x.fila_id from accion a join accion_cambio x on x.negocio_id = a.negocio_id and x.accion_id = a.id where a.pedido_id = $1 and x.tabla = 'turno')", [pedidoId]);
    for (const k of avisar) await crearTarea(c, { texto: `Avisarle a ${k.nombre}: deshiciste algo de su turno y el agente ya se lo había confirmado.`, vence: new Date(), contactoId: k.id, origen: "persona" });
    return;
  }
  const [a] = await c.q<{ por: string | null }>("select deshecha_por as por from accion where pedido_id = $1 order by deshecha_en desc nulls last limit 1", [pedidoId]);
  if (!a) throw noEsta("Ese pedido");
  const quien = a.por === c.usuarioId ? "tu usuario" : (await miembros(c)).find((m) => m.usuario_id === a.por)?.nombre;
  throw new ErrorNegocio("ya_deshecho", quien ? `Eso ya estaba deshecho: lo deshizo ${quien}.` : "Eso ya estaba deshecho.");
}

/**
 * Un turno que esperaba una seña se deshace: la seña queda anulada y sin turno, y si igual entra un pago se avisa.
 * Con la plata ya cobrada no, porque deshacer borra el turno y la plata sigue en Mercado Pago.
 */
async function soltarSenas(c: Ctx, pedidoId: string): Promise<void> {
  const senas = await c.q<{ id: string; estado: string; monto: number; contacto: string }>(
    `select b.id, b.estado, b.monto, k.nombre as contacto from accion a join accion_cambio x on x.negocio_id = a.negocio_id and x.accion_id = a.id join cobro b on b.turno_id = x.fila_id join turno t on t.id = b.turno_id join contacto k on k.id = t.contacto_id
     where a.pedido_id = $1 and a.deshecha_en is null and x.tabla = 'turno' and x.antes is null order by t.id for update of t`, [pedidoId]);
  const paga = senas.find((b) => b.estado === "pagado" || b.estado === "devuelto");
  if (paga) throw new ErrorNegocio("cobro_pagado", `No se puede deshacer: ${paga.contacto} ya pagó la seña de ${plata(paga.monto)}. Si el turno no va, cancelalo desde la Agenda. La seña se devuelve desde Mercado Pago.`);
  await c.q("update cobro set turno_id = null, estado = case when estado = 'pendiente' then 'anulado' else estado end where id = any($1)", [senas.map((b) => b.id)]);
}

interface Porque { por: "cambio" | "borrado" | "uso" | "choque" | "permiso"; tabla: string; nombre: string | null; contacto: string | null; campos?: string[]; quien?: string; regla?: string }
const CAMPOS: Record<string, string> = {
  nombre: "el nombre", telefono: "el teléfono", correo: "el correo", valor: "el valor", etapa_id: "la etapa", etapa_desde: "la etapa", datos: "los datos", acepta_mensajes: "el permiso para escribirle",
  orden: "el orden", tipo: "el tipo", inicio: "el horario", fin: "el horario", recurso_id: "la agenda", estado: "el estado", texto: "el texto", vence_en: "la fecha", hecha_en: "el estado", dias: "los días", activo: "el estado", accion: "la acción",
};
const EN_USO: Record<string, string> = { turno: "un turno", nota: "una nota", tarea: "una tarea", conversacion: "una charla", seguimiento: "un seguimiento", seguimiento_hecho: "un seguimiento", contacto: "contactos", cobro: "una seña pedida" };
const CHOQUES: Record<string, string> = { turno_sin_encimar: "el horario de antes ya lo ocupó otro turno", contacto_negocio_id_telefono_key: "otro contacto ya usa el teléfono de antes", etapa_nombre: "otra etapa ya usa el nombre de antes", campo_nombre: "otro dato ya usa el nombre de antes" };

function noSePuede(p: Porque): ErrorNegocio {
  if (p.por === "permiso") return new ErrorNegocio("sin_permiso", "Ese pedido cambió cómo está armado el CRM: lo deshace quien administra el negocio.");
  const de = p.contacto ? ` de ${p.contacto}` : "", n = (p.nombre ?? "").slice(0, 80);
  const cosa = { contacto: n, etapa: `la etapa “${n}”`, campo: `el dato “${n}”`, nota: `una nota${de}`, turno: `el turno${de} (${n})`, tarea: `la tarea “${n}”${de}`, seguimiento: `el seguimiento “${n}”` }[p.tabla] ?? n;
  const campos = [...new Set((p.campos ?? []).map((x) => CAMPOS[x]).filter(Boolean))];
  const motivo = p.por === "borrado" ? `${cosa} ya no está`
    : p.tabla === "campo" && p.por === "uso" ? `${cosa} ya está cargado en algún contacto`
    : p.por === "uso" ? `${cosa} ya tiene ${EN_USO[p.quien ?? ""] ?? "otras cosas cargadas"}`
    : p.por === "choque" ? CHOQUES[p.regla ?? ""] ?? "lo de antes choca con algo cargado después"
    : campos.length ? `después cambió ${lista(campos)} ${cosa.startsWith("el ") ? `del ${cosa.slice(3)}` : `de ${cosa}`}` : `después cambió ${cosa}`;
  return new ErrorNegocio("cambio_posterior", `No se puede deshacer: ${motivo}. Si hace falta, cambialo a mano.`);
}
const lista = (xs: string[]) => new Intl.ListFormat("es-AR").format(xs);

export interface PedidoHecho {
  id: string; agente: "interno" | "atencion"; texto: string | null; quien: string | null; cuando: Date; cambios: string[];
  /** Cuándo y quién, si ya se deshizo todo. */
  deshecho: { cuando: Date; quien: string | null } | null;
  /** Falso si cambió etapas, datos o seguimientos y quien mira no administra. */
  puedeDeshacer: boolean;
  /** Ya pasó el plazo para deshacerlo. */
  viejo: boolean;
}
const POR_PAGINA = 30;
/** Lo que hicieron los agentes, del pedido más nuevo al más viejo. `antes` trae la página siguiente. */
export async function historial(c: Ctx, f: { antes?: Date } = {}): Promise<{ pedidos: PedidoHecho[]; siguiente: Date | null }> {
  const filas = await c.q<{ id: string; agente: PedidoHecho["agente"]; usuario_id: string | null; texto: string | null; cuando: Date; cambios: string[]; vivas: number; deshecha_en: Date | null; deshecha_por: string | null; ajustes: boolean }>(
    `select a.pedido_id as id, min(a.agente) as agente, min(a.usuario_id) as usuario_id, min(p.texto) as texto, max(a.creada_en) as cuando,
       array_agg(a.resumen order by a.creada_en, a.id) as cambios, count(*) filter (where a.deshecha_en is null) as vivas, max(a.deshecha_en) as deshecha_en, min(a.deshecha_por) as deshecha_por,
       bool_or(exists (select 1 from accion_cambio k where k.negocio_id = a.negocio_id and k.accion_id = a.id and k.tabla in ('etapa', 'campo', 'seguimiento', 'servicio', 'recurso', 'horario'))) as ajustes
     from accion a left join pedido p on p.negocio_id = a.negocio_id and p.id = a.pedido_id
     group by a.pedido_id having $1::timestamptz is null or max(a.creada_en) < $1 order by max(a.creada_en) desc, a.pedido_id limit $2`, [f.antes ?? null, POR_PAGINA + 1]);
  const nombres = new Map((await miembros(c)).map((m) => [m.usuario_id, m.nombre]));
  const nombre = (id: string | null) => (id && nombres.get(id)) || null;
  const pagina = filas.slice(0, POR_PAGINA);
  return {
    siguiente: filas.length > POR_PAGINA ? pagina[POR_PAGINA - 1].cuando : null,
    pedidos: pagina.map((x) => ({
      id: x.id, agente: x.agente, texto: x.texto, quien: nombre(x.usuario_id), cuando: x.cuando, cambios: x.cambios.filter(Boolean),
      deshecho: x.vivas ? null : { cuando: x.deshecha_en!, quien: nombre(x.deshecha_por) },
      puedeDeshacer: administra(c.rol) || !x.ajustes, viejo: x.cuando.getTime() < Date.now() - DIAS_PARA_DESHACER * 864e5,
    })),
  };
}

export const administra = (rol: Rol) => rol === "implementador" || rol === "duenio";

/** El mismo límite que tiene la columna. */
export const LARGO_PEDIDO = 2000;
const TOPE = 100;
export function topePedidos(): number {
  const n = Number(process.env.TOPE_PEDIDOS_DIA || TOPE);
  return Number.isInteger(n) && n >= 0 ? n : TOPE;
}
/** Anota un pedido al agente interno, si el negocio no llegó al tope del día. Los pedidos simultáneos se cuentan de a uno. */
export async function anotarPedido(c: Ctx, texto: string): Promise<string> {
  await c.q("select pg_advisory_xact_lock(hashtextextended('pedido:' || $1, 0))", [c.negocioId]);
  const [{ hoy }] = await c.q<{ hoy: number }>("select count(*) as hoy from pedido where creado_en >= (select date_trunc('day', now() at time zone zona) at time zone zona from negocio where id = $1)", [c.negocioId]);
  const tope = topePedidos();
  if (hoy >= tope) throw new ErrorNegocio("ia_tope", `El agente llegó al tope de ${tope} pedidos por día de este negocio. Mañana sigue; mientras tanto podés hacer los cambios a mano.`);
  return (await c.q<{ id: string }>("insert into pedido (negocio_id, usuario_id, texto) values ($1, $2, $3) returning id", [c.negocioId, c.usuarioId, texto]))[0].id;
}
