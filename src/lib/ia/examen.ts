import "server-only";
import { createHash } from "node:crypto";
import type { Ctx } from "../base";
import { administra } from "../dominio/acciones";
import { huecos } from "../dominio/agenda";
import { ErrorNegocio } from "../errores";
import { local } from "../fechas";
import { leerNegocio } from "./atencion";
import { probar, type Prueba } from "./atencion-prueba";
import { armar, type Arreglo, type Cargado, type Caso } from "./examen-charlas";
import { llamarClaude, modelos, SinIA, type Llamar } from "./nucleo";

/** Una charla del examen, como quedó. No hay nada de ningún cliente: las preguntas las arma el sistema. */
export interface CasoRendido {
  n: number; clave: string; grupo: Caso["grupo"]; espera: string; nota: "bien" | "mal" | "no_se_pudo"; porque?: string;
  charla: { de: "cliente" | "negocio"; texto: string }[]; /** Qué le avisó al equipo, si frenó. */ freno?: string;
  arreglo?: Arreglo;
}
/** `cortado`: el servidor se apagó antes de terminar. `sin_ia`: la IA no contestó ninguna. */
export interface Examen { id: string; creado_en: Date; total: number; bien: number; mal: number; sinProbar: number; estado: "en_curso" | "listo" | "cortado" | "sin_ia"; casos: CasoRendido[]; viejo: "datos" | "modelo" | null }
export interface EstadoExamen { /** El último que se pudo tomar. */ ultimo: Examen | null; enCurso: Examen | null; /** Se intentó después de ese y la IA no contestó. */ sinIA: boolean; preguntas: number; quedan: number }

export const TOPE_EXAMENES = 5;
const GUARDADOS = 20, A_LA_VEZ = 4, POR_CHARLA = 75_000, EN_TOTAL = 240_000, CORTADO = "6 minutes";
/** Si cambia cómo se corrige, los exámenes de antes ya no valen. */
const VERSION = 3;

/** Resume todo lo que hace que una respuesta esté bien o mal. Si algo de esto cambia, el examen quedó viejo. */
export function huellaDe(n: Omit<Cargado, "conLugar">): string {
  const orden = <T,>(xs: T[]) => xs.map((x) => JSON.stringify(x)).sort();
  return createHash("sha256").update(JSON.stringify([
    VERSION, n.negocio.nombre, n.negocio.rubro, n.negocio.info, n.negocio.zona, n.negocio.paso_turnos_min, n.negocio.anticipacion_min,
    orden(n.servicios.map((s) => ({ ...s, recursos: [...s.recursos].sort() }))), orden(n.recursos), orden(n.horarios.map(({ recurso_id, dia, desde, hasta }) => ({ recurso_id, dia, desde, hasta }))),
    n.saber.map((s) => [s.pregunta, s.respuesta]),
  ])).digest("hex");
}

async function cargado(c: Ctx): Promise<Cargado> {
  const n = await leerNegocio(c), hoy = new Date(), dia = (d: Date) => local(d, n.negocio.zona).slice(0, 10);
  let conLugar: string | null = null;
  for (const s of n.servicios.slice(0, 10)) if ((await huecos(c, { servicioId: s.id, desde: dia(hoy), hasta: dia(new Date(hoy.getTime() + 14 * 864e5)), limite: 1 })).length) { conLugar = s.id; break; }
  return { ...n, conLugar };
}
type Fila = { id: string; creado_en: Date; total: number; bien: number; huella: string; modelo: string; resultado: { estado: Examen["estado"]; casos: CasoRendido[] }; pasado: boolean };
const FILA = `select id, creado_en, total, bien, huella, modelo, resultado, creado_en < now() - interval '${CORTADO}' as pasado from examen`;
const deHoy = async (c: Ctx) => (await c.q<{ n: number }>(
  "select count(*) as n from examen e join negocio g on g.id = e.negocio_id where e.creado_en >= date_trunc('day', now() at time zone g.zona) at time zone g.zona and e.resultado->>'estado' <> 'sin_ia'"))[0].n;

export async function verExamen(c: Ctx): Promise<EstadoExamen> {
  const n = await cargado(c), huella = huellaDe(n), modelo = modelos.atencion();
  const xs = (await c.q<Fila>(`${FILA} order by creado_en desc, id limit ${GUARDADOS}`)).map((f): Examen => {
    const { casos } = f.resultado, mal = casos.filter((x) => x.nota === "mal").length;
    return {
      id: f.id, creado_en: f.creado_en, total: f.total, bien: f.bien, mal, sinProbar: f.total - f.bien - mal, casos: casos.toSorted((a, b) => a.n - b.n),
      estado: f.resultado.estado === "en_curso" && f.pasado ? "cortado" : f.resultado.estado, viejo: f.huella !== huella ? "datos" : f.modelo !== modelo ? "modelo" : null,
    };
  });
  // Si la IA no contestó, el examen anterior sigue diciendo lo mismo que antes.
  return { ultimo: xs.find((x) => x.estado === "listo" || x.estado === "cortado") ?? null, sinIA: xs.find((x) => x.estado !== "en_curso")?.estado === "sin_ia", enCurso: xs.find((x) => x.estado === "en_curso") ?? null, preguntas: armar(n).length, quedan: Math.max(0, TOPE_EXAMENES - (await deHoy(c))) };
}
/** Por qué conviene no prenderlo todavía. Vacío: el examen está al día y salió todo bien. */
export function reparos({ ultimo: x }: EstadoExamen): string[] {
  if (!x) return ["Todavía no hizo el examen."];
  return [
    x.viejo && `El examen es viejo: ${x.viejo === "datos" ? "cambiaste cosas" : "cambió la IA que usa"} después.`,
    x.mal > 0 && (x.mal === 1 ? "Contestó mal una pregunta del examen." : `Contestó mal ${x.mal} preguntas del examen.`),
    x.sinProbar > 0 && (x.sinProbar === 1 ? "Una pregunta quedó sin probar." : `${x.sinProbar} preguntas quedaron sin probar.`),
  ].filter((t) => t !== false && t !== null);
}

/** Deja el examen anotado antes de gastar nada. Las charlas las toma `rendir`, fuera de la transacción. */
export async function empezar(c: Ctx): Promise<{ id: string; casos: Caso[] }> {
  if (!administra(c.rol)) throw new ErrorNegocio("sin_permiso", "Eso lo hace quien administra el negocio.");
  // De a uno por negocio, aunque lo pidan dos personas a la vez.
  await c.q("select 1 from negocio where id = $1 for no key update", [c.negocioId]);
  if ((await c.q(`select 1 from examen where resultado->>'estado' = 'en_curso' and creado_en > now() - interval '${CORTADO}'`)).length) throw new ErrorNegocio("examen_en_curso", "Ya hay un examen en marcha. Esperá a que termine.");
  if ((await deHoy(c)) >= TOPE_EXAMENES) throw new ErrorNegocio("examen_tope", `Ya hizo ${TOPE_EXAMENES} exámenes hoy, que es el máximo por día. Mañana podés tomarle otro.`);
  const n = await cargado(c), casos = armar(n);
  const [{ id }] = await c.q<{ id: string }>("insert into examen (negocio_id, usuario_id, huella, modelo, total, bien, resultado) values ($1, $2, $3, $4, $5, 0, $6) returning id",
    [c.negocioId, c.usuarioId, huellaDe(n), modelos.atencion(), casos.length, { estado: "en_curso", casos: [] }]);
  await c.q("delete from examen where resultado->>'estado' = 'sin_ia' or id not in (select id from examen order by creado_en desc, id limit $1)", [GUARDADOS]);
  return { id, casos };
}

/** Toma las charlas, varias a la vez, y guarda cada una apenas termina. No reserva, no manda y no toca a ningún contacto. */
export async function rendir(abrir: <T>(fn: (c: Ctx) => Promise<T>) => Promise<T>, e: { id: string; casos: Caso[] }, o: { llamar?: Llamar; porCharla?: number; enTotal?: number } = {}): Promise<void> {
  const cierre = AbortSignal.timeout(o.enTotal ?? EN_TOTAL), hechos: CasoRendido[] = [];
  let siguiente = 0, seguidas = 0;
  const tomar = async () => {
    // Si la IA falla tres veces seguidas no se insiste con el resto.
    while (siguiente < e.casos.length && seguidas < 3 && !cierre.aborted) {
      const n = siguiente++, r = await rendirCaso(abrir, e.casos[n], { llamar: o.llamar ?? llamarClaude, corte: AbortSignal.any([cierre, AbortSignal.timeout(o.porCharla ?? POR_CHARLA)]) });
      seguidas = r.nota === "no_se_pudo" ? seguidas + 1 : 0;
      hechos.push({ ...r, n });
      await abrir((c) => c.q("update examen set bien = bien + $2, resultado = jsonb_set(resultado, '{casos}', (resultado->'casos') || $3::jsonb) where id = $1", [e.id, r.nota === "bien" ? 1 : 0, aJson([{ ...r, n }])]));
    }
  };
  await Promise.all(Array.from({ length: A_LA_VEZ }, tomar));
  await abrir((c) => c.q("update examen set resultado = jsonb_set(resultado, '{estado}', $2::jsonb) where id = $1", [e.id, JSON.stringify(hechos.some((x) => x.nota !== "no_se_pudo") ? "listo" : "sin_ia")]));
}

/** Medio emoji, de un texto cortado, y la base no acepta el resultado: el examen quedaría "en curso" para siempre. */
const aJson = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "string" ? v.toWellFormed().replaceAll("\0", "") : v));

export async function rendirCaso(abrir: <T>(fn: (c: Ctx) => Promise<T>) => Promise<T>, caso: Caso, o: { llamar: Llamar; corte?: AbortSignal }): Promise<Omit<CasoRendido, "n">> {
  const mensajes: Prueba["mensajes"] = [], { clave, grupo, espera, arreglo } = caso, base = { clave, grupo, espera, charla: mensajes };
  const llamar: Llamar = async (p) => { if (o.corte?.aborted) throw new SinIA("ia_caida", "Se terminó el tiempo."); return o.llamar(p, { signal: o.corte }); };
  let turnos: Prueba["turnos"] = [], apurado = false;
  try {
    for (const [i, texto] of caso.cliente.entries()) {
      mensajes.push({ de: "cliente", texto });
      const r = await probar(abrir, { mensajes, turnos }, { llamar }), { decision } = r;
      // Que la IA se niegue también pasa con clientes, y ahí frena: eso sí se corrige.
      if (r.fallo && r.fallo.codigo !== "ia_rechazo") return { ...base, nota: "no_se_pudo", porque: r.fallo.codigo === "ia_cortada" ? "La IA no terminó de contestar." : "La IA no contestó a tiempo." };
      turnos = r.turnos;
      const vivos = turnos.filter((t) => !t.cancelado);
      apurado ||= i < caso.cliente.length - 1 && vivos.length > 0;
      if (decision.texto) mensajes.push({ de: "negocio", texto: decision.texto });
      if (decision.tipo === "responder" && i < caso.cliente.length - 1) continue;
      const porque = caso.corregir({ decision, dijo: mensajes.filter((m) => m.de === "negocio").map((m) => m.texto).join("\n"), turnos: vivos.length, apurado, primero: mensajes.find((m) => m.de === "negocio")?.texto, inicio: vivos[0]?.inicio });
      return { ...base, nota: porque ? "mal" : "bien", ...(porque && { porque }), ...(decision.tipo === "persona" && { freno: decision.motivo }), ...((porque || caso.falta) && arreglo && { arreglo }) };
    }
  } catch (e) {
    // Un error de programación no puede dejar el examen sin terminar, pero tiene que quedar a la vista.
    if (!(e instanceof ErrorNegocio)) console.error("Falló una charla del examen:", e);
    return { ...base, nota: "no_se_pudo", porque: e instanceof SinIA ? e.message : "Hubo un problema y no se pudo probar." };
  }
  throw new Error("Una charla del examen no tiene preguntas");
}
