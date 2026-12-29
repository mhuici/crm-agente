import "server-only";
import { conSistema, type Ctx } from "../base";
import { anotarDuda } from "../dominio/saber";
import { ErrorNegocio } from "../errores";
import { pensarRespuesta } from "../ia/atencion";
import { SinIA } from "../ia/nucleo";
import { ABIERTA, despachar, dormir, guardarSaliente, mostrarEscribiendo, pasarAPersona } from "./enviar";
import { VENTANA_CERRADA } from "./meta";

export const TIEMPOS = {
  junta: 6_000, juntaMax: 20_000, // la gente escribe en varios mensajes cortos: se espera a que termine
  reintentos: [5_000, 20_000, 45_000, 90_000],
  limite: 230_000, // un proceso en Vercel vive hasta 300 segundos: lo que no entra lo sigue la tarea programada
};
const INTENTOS = 5;
/** Con esto no hay reintento que valga. */
const SIN_VUELTA = ["ia_sin_clave", "ia_tope", "ia_rechazo"];

export type Fin = "contestada" | "persona" | "nada" | "despues";
export interface Opciones { pensar?: typeof pensarRespuesta; tiempos?: Partial<typeof TIEMPOS> }

/** Contesta lo que esté sin contestar en una charla. Se puede llamar de más y a la vez: la contesta uno solo. */
export async function procesar(negocioId: string, conversacionId: string, o: Opciones = {}): Promise<Fin> {
  const t = { ...TIEMPOS, ...o.tiempos }, hasta = Date.now() + t.limite;
  await juntar(negocioId, conversacionId, t);
  for (;;) {
    const toma = await tomar(negocioId, conversacionId);
    if (!toma) return "nada";
    let fin: Fin | "falta";
    try { fin = toma.intentos > INTENTOS ? await rendirse(negocioId, conversacionId, toma, null) : await contestar(negocioId, conversacionId, toma, o.pensar ?? pensarRespuesta, t); }
    catch (e) {
      if (e instanceof ErrorNegocio && e.codigo === "sin_pendientes") { await conSistema(negocioId, async (c) => { if ((await mirar(c, conversacionId))?.toma === toma.toma) await soltar(c, conversacionId); }); return "nada"; }
      if (!(e instanceof ErrorNegocio)) console.error("Falló una respuesta:", e);
      if (toma.intentos >= INTENTOS || (e instanceof ErrorNegocio && SIN_VUELTA.includes(e.codigo))) return rendirse(negocioId, conversacionId, toma, e);
      const espera = t.reintentos[toma.intentos - 1] ?? 60_000;
      // La charla queda reservada durante la espera. Si este proceso se corta, la sigue la tarea programada.
      const sigue = await conSistema(negocioId, (c) => c.q("update conversacion set tomada_hasta = now() + make_interval(secs => $3) where id = $1 and tomada_hasta = $2::timestamptz returning id", [conversacionId, toma.toma, espera / 1000]));
      if (!sigue.length) return "nada";
      if (Date.now() + espera > hasta) return "despues";
      await dormir(espera + 50);
      continue;
    }
    if (fin !== "falta") return fin;
    if (Date.now() > hasta) return "despues";
    await juntar(negocioId, conversacionId, t);
  }
}

async function juntar(negocioId: string, id: string, t: typeof TIEMPOS): Promise<void> {
  for (const fin = Date.now() + t.juntaMax; ;) {
    const [u] = await conSistema(negocioId, (c) => c.q<{ hace: number | null }>("select (extract(epoch from now() - max(creado_en)) * 1000)::float8 as hace from mensaje where conversacion_id = $1 and autor = 'cliente'", [id]));
    const falta = Math.min(t.junta - (u.hace ?? Infinity), fin - Date.now());
    if (!(falta > 0)) return;
    await dormir(falta);
  }
}

/** `toma` es el comprobante de la reserva: quien ya no tiene el último, no manda. */
interface Toma { toma: string; intentos: number }
const tomar = async (negocioId: string, id: string) => (await conSistema(negocioId, (c) => c.q<Toma>(
  `update conversacion set tomada_hasta = now() + interval '5 minutes', intentos = intentos + 1
   where id = $1 and responder_desde is not null and (tomada_hasta is null or tomada_hasta < now()) returning tomada_hasta::text as toma, intentos`, [id])))[0];

interface Mirada { toma: string | null; atiende: "agente" | "persona"; agente_activo: boolean; falta: boolean; abierta: boolean; mensajes: number; externo_id: string | null }
async function mirar(c: Ctx, id: string): Promise<Mirada | undefined> {
  // Primero se traba la charla y después se lee: en una sola consulta, un mensaje que entra mientras se espera la traba no se vería.
  await c.q("select 1 from conversacion where id = $1 for update", [id]);
  return (await c.q<Mirada>(
    `select v.tomada_hasta::text as toma, v.atiende, n.agente_activo, v.responder_desde is not null as falta, ${ABIERTA} as abierta, u.externo_id,
       (select count(*) from mensaje where conversacion_id = v.id and autor in ('cliente', 'sistema') and tipo <> 'reaccion') as mensajes
     from conversacion v join negocio n on n.id = v.negocio_id
     left join lateral (select externo_id from mensaje where conversacion_id = v.id and autor = 'cliente' and tipo <> 'reaccion' order by creado_en desc, id limit 1) u on true
     where v.id = $1`, [id]))[0];
}
const soltar = (c: Ctx, id: string, falta = false) => c.q("update conversacion set responder_desde = case when $2 then now() end, tomada_hasta = null, intentos = 0 where id = $1", [id, falta]);

/** ¿Sigue haciendo falta que conteste el agente? Si no, deja la charla como corresponde. */
async function revisar(c: Ctx, id: string, toma: string): Promise<Mirada | Fin> {
  const m = await mirar(c, id);
  if (!m || m.toma !== toma) return "nada";
  if (m.atiende === "persona" || !m.agente_activo || !m.falta) { await soltar(c, id); return m.atiende === "persona" ? "persona" : "nada"; }
  if (!m.abierta) { await pasarAPersona(c, id, VENTANA_CERRADA); return "persona"; }
  return m;
}

async function contestar(negocioId: string, id: string, toma: Toma, pensar: typeof pensarRespuesta, t: typeof TIEMPOS): Promise<Fin | "falta"> {
  for (let vuelta = 1; ; vuelta++) {
    const antes = await conSistema(negocioId, (c) => revisar(c, id, toma.toma));
    if (typeof antes === "string") return antes;
    if (vuelta === 1) await mostrarEscribiendo(negocioId, antes.externo_id);
    const d = await pensar(negocioId, id);
    const texto = d.texto?.trim() ?? "";
    if (d.tipo === "responder" && !texto) throw new ErrorNegocio("ia_vacia", "La IA contestó vacío.");

    // Mientras pensaba pudo escribir el cliente, salir un mensaje automático (entró la seña), tomar la charla una persona o vencerse la reserva.
    const r = await conSistema(negocioId, async (c): Promise<Fin | { toma: string } | { mensajeId: string | null; falta: boolean }> => {
      const ahora = await revisar(c, id, toma.toma);
      if (typeof ahora === "string") return ahora;
      // Se cuentan, y no se mira el último: los avisos pueden llegar desordenados.
      const nuevo = ahora.mensajes !== antes.mensajes;
      // Con alguien que no para de escribir, a la cuarta sale lo que haya y se sigue con el resto.
      if (nuevo && vuelta < 4) return (await c.q<{ toma: string }>("update conversacion set tomada_hasta = now() + interval '5 minutes' where id = $1 returning tomada_hasta::text as toma", [id]))[0];
      if (d.tipo === "persona") await pasarAPersona(c, id, d.motivo.trim() || "El agente pidió que siga una persona."); else await soltar(c, id, nuevo);
      if (d.tipo === "persona" && d.duda) await anotarDuda(c, id, d.duda);
      return { mensajeId: texto ? await guardarSaliente(c, { conversacionId: id, autor: "agente", texto }) : null, falta: nuevo && d.tipo === "responder" };
    });
    if (typeof r === "string") return r;
    if ("toma" in r) { toma.toma = r.toma; await juntar(negocioId, id, t); continue; }

    if (r.mensajeId) {
      const s = await despachar(negocioId, r.mensajeId);
      if (s.estado !== "enviado") { await conSistema(negocioId, (c) => noSalio(c, id, s.error)); return "persona"; }
    }
    return d.tipo === "persona" ? "persona" : r.falta ? "falta" : "contestada";
  }
}
/** Una respuesta que no salió no se vuelve a pensar: la ve una persona. Si el agente ya había frenado, queda el motivo que dio. */
export const noSalio = (c: Ctx, id: string, error: string) => c.q(
  "update conversacion set atiende = 'persona', motivo_persona = coalesce(case when atiende = 'persona' then motivo_persona end, $2), responder_desde = null, tomada_hasta = null where id = $1", [id, `El último mensaje automático no salió. ${error}`]);

async function rendirse(negocioId: string, id: string, toma: Toma, e: unknown): Promise<Fin> {
  const texto = e instanceof SinIA ? e.paraElCliente : undefined;
  const r = await conSistema(negocioId, async (c): Promise<Fin | { mensajeId: string | null }> => {
    const m = await revisar(c, id, toma.toma);
    if (typeof m === "string") return m;
    await pasarAPersona(c, id, `El agente no pudo contestar. ${e instanceof ErrorNegocio ? e.message : "Lo intentó varias veces."}`);
    return { mensajeId: texto ? await guardarSaliente(c, { conversacionId: id, autor: "agente", texto }) : null };
  });
  if (typeof r === "string") return r;
  if (r.mensajeId) { const s = await despachar(negocioId, r.mensajeId); if (s.estado !== "enviado") await conSistema(negocioId, (c) => noSalio(c, id, s.error)); }
  return "persona";
}
