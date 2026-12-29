import "server-only";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { pidePersona, temaDelicado } from "../ia/atencion-control";
import { canonico } from "../ia/precios";
import { administra } from "./acciones";
import { limpiar } from "./contactos";

/** Una pregunta con la respuesta que le enseñó quien administra. */
export interface Saber { id: string; pregunta: string; respuesta: string; activo: boolean }
/** Una pregunta que el agente no supo. Las que preguntan lo mismo van juntas. */
export interface Duda { id: string; pregunta: string; veces: number; ultima: Date; charlas: { contacto_id: string; nombre: string }[]; /** Lo que contestó el equipo después. */ sugerida: string }
interface Persona { nombre: string; telefono?: string | null; correo?: string | null }

/** Todo lo activo viaja en cada respuesta del agente: el límite cuida el gasto y que no se pierda entre tanto texto. */
export const LARGO_SABER = 12_000;
const MAX_FILAS = 300, LEJOS = "90 days";

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const emprolijar = (t: string) => t.replace(/[^\S\n]+/g, " ").replace(/ +(?=[,.;:?!)])/g, "").replace(/([¿¡(]) +/g, "$1").replace(/,(?=[,.;:?!])/g, "").replace(/^[\s,.;:]+/, "").trim();

/** Saca de un texto el nombre, el teléfono y el correo de esa persona. */
export function sinDatosDe(texto: string, k: Persona): string {
  const nombres = new Set((plano(k.nombre).match(/\p{L}{3,}/gu) ?? []).filter((x) => !/^(?:del|los|las|san|santa)$/.test(x)));
  let fin = -1;
  // Con mayúscula o después de "soy": "Luz" es una clienta, "luz pulsada" es un tratamiento.
  let t = texto.replace(/\p{L}+/gu, (x, en: number) => {
    if (!nombres.has(plano(x)) || !(/^\p{Lu}/u.test(x) || /(?:\bsoy|\bllamo|\bnombre es|\bhabla|\bparte de)\s+(?:la |el )?$/i.test(texto.slice(0, en)) || (fin >= 0 && !texto.slice(fin, en).trim()))) return x;
    fin = en + x.length;
    return "";
  });
  t = t.replace(/(?<!\p{L})(?:soy|me llamo|mi nombre es|te habla|les habla|de parte de)\s*(?=[,.;:?!\n]|$)/giu, "");
  if (k.correo) t = t.replaceAll(k.correo, "…");
  const suyo = k.telefono?.slice(-8);
  if (suyo) t = t.replace(/\+?\d(?:[ ().-]*\d){6,}/g, (x) => (x.replace(/\D/g, "").endsWith(suyo) ? "…" : x));
  return emprolijar(t);
}
/** La pregunta de un cliente, sin nada que diga de quién es. La IA ya la reescribió así; esto no depende de que haya hecho caso. */
export function limpiarPregunta(texto: string, k: Persona): string {
  const t = sinDatosDe(texto.replace(/\s+/g, " "), k)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)\S+|(?<![\w.])@[\w.]{3,}/g, "…")
    .replace(/(?<!\d)\+?\d(?:[ ().-]*\d){5,}/g, (x, en: number, todo: string) => (/(?:\$|usd|ars) ?$/i.test(todo.slice(0, en)) || /^ ?(?:pesos|d[oó]lares|\$)/i.test(todo.slice(en + x.length)) ? x : "…"));
  return limpiar(emprolijar(t.replace(/^(?:\s*(?:hola+|buen(?:os|as)? (?:d[ií]as?|tardes|noches)|buenas(?=[,.!]))[\s,.!:]*)+/i, "")).replace(/^([¿¡]?)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase()), 300);
}
/** De lo que escribió un cliente, la pregunta. Vacío si no se reconoce ninguna. */
export function preguntaDe(mensajes: string[]): string {
  const t = mensajes.join("\n"), q = [...t.matchAll(/[^.!?¿\n]*\?/g)].map((m) => m[0].trim()).filter((x) => x.length > 5);
  return q.at(-1) ?? "";
}

const VACIAS = new Set("a al con de del el ella en es esa ese eso esta este esto hay la las le les lo los me mi mis o para pero por porque que quien se si su sus te tu u un una unas uno unos y ya hola buenas buen dia tardes gracias consulta pregunta favor porfa queria quisiera querria saber tienen tenes tiene hacen haces hace hacer ofrecen ustedes puedo puede pueden podria podrian".split(" "));
/** Dos preguntas con la misma clave preguntan lo mismo: "¿Tienen estacionamiento?" y "Hola, hay estacionamiento?". */
export function clave(pregunta: string): string {
  const t = canonico(pregunta).replace(/\bcuanto (?:sale|salen|cuesta|cuestan|vale|valen|cobran|esta|es)\b|\b(?:precios?|valor|costo)\b/g, "precio");
  return [...new Set((t.match(/[a-z]+|\d[\d.,:]*/g) ?? []).filter((x) => !VACIAS.has(x)).map((x) => (x.length > 4 ? x.replace(/e?s?$/, "") : x)))].sort().join(" ") || t;
}

/** Lo que usa el agente, siempre en el mismo orden: lo nuevo va al final. */
export async function saberActivo(c: Ctx): Promise<Pick<Saber, "pregunta" | "respuesta">[]> {
  let largo = 0;
  return (await c.q<Pick<Saber, "pregunta" | "respuesta">>("select pregunta, respuesta from saber where activo order by creado_en, id limit $1", [MAX_FILAS])).filter((s) => (largo += s.pregunta.length + s.respuesta.length) <= LARGO_SABER);
}
export const saberes = (c: Ctx) => c.q<Saber>("select id, pregunta, respuesta, activo from saber order by creado_en desc, id limit $1", [MAX_FILAS]);

function exigir(c: Ctx) { if (!administra(c.rol)) throw new ErrorNegocio("sin_permiso", "Eso lo cambia quien administra el negocio."); }
async function hayLugar(c: Ctx, mas: number, menosId: string | null) {
  const [x] = await c.q<{ largo: number; filas: number }>("select coalesce(sum(char_length(pregunta) + char_length(respuesta)) filter (where activo), 0) as largo, count(*) as filas from saber where id is distinct from $1::uuid", [menosId]);
  if (x.largo + mas > LARGO_SABER || x.filas >= MAX_FILAS) throw new ErrorNegocio("saber_lleno", "No entra más: el agente ya aprendió todo lo que puede usar a la vez. Pausá o borrá algo que ya no haga falta.");
}

/** Enseña una respuesta nueva o cambia una. Con `dudaId`, resuelve esa pregunta y todas las que preguntan lo mismo. */
export async function guardarSaber(c: Ctx, d: { id?: string; dudaId?: string; pregunta: string; respuesta: string }): Promise<string> {
  exigir(c);
  const pregunta = limpiar(d.pregunta, 2000).replace(/\s+/g, " "), respuesta = limpiar(limpiar(d.respuesta, 5000).replace(/\r\n?/g, "\n"), 5000), k = clave(pregunta);
  if (!pregunta || !respuesta) throw new ErrorNegocio("dato_invalido", "Escribí la pregunta y la respuesta.");
  if (pregunta.length > 300) throw new ErrorNegocio("dato_invalido", "La pregunta es muy larga: entran hasta 300 letras.");
  if (respuesta.length > 1000) throw new ErrorNegocio("dato_invalido", "La respuesta es muy larga: entran hasta 1.000 letras.");
  if (temaDelicado(pregunta) || pidePersona(pregunta)) throw new ErrorNegocio("tema_delicado", "De salud, reclamos y temas legales contesta siempre una persona, así que enseñárselo no cambiaría nada.");
  const grupo = d.dudaId === undefined ? [] : await tomarGrupo(c, d.dudaId);
  // De a una: si no, dos personas enseñando lo mismo a la vez dejarían dos respuestas distintas.
  await c.q("select 1 from negocio where id = $1 for no key update", [c.negocioId]);
  const igual = (await saberes(c)).find((s) => s.id !== d.id && clave(s.pregunta) === k);
  if (igual) throw new ErrorNegocio("ya_lo_sabe", `Ya hay una respuesta para «${igual.pregunta}». Cambiala en «Lo que ya aprendió».`);
  if (d.id !== undefined) {
    const [a] = esUuid(d.id) ? await c.q<{ activo: boolean }>("select activo from saber where id = $1 for update", [d.id]) : [];
    if (!a) throw noEsta("Esa respuesta");
    if (a.activo) await hayLugar(c, pregunta.length + respuesta.length, d.id);
    await c.q("update saber set pregunta = $2, respuesta = $3, usuario_id = $4, actualizado_en = now() where id = $1", [d.id, pregunta, respuesta, c.usuarioId]);
    return d.id;
  }
  await hayLugar(c, pregunta.length + respuesta.length, null);
  const [{ id }] = await c.q<{ id: string }>("insert into saber (negocio_id, pregunta, respuesta, usuario_id) values ($1, $2, $3, $4) returning id", [c.negocioId, pregunta, respuesta, c.usuarioId]);
  if (grupo.length) await c.q("update duda set estado = 'respondida', saber_id = $2, resuelta_en = now() where id = any($1)", [grupo, id]);
  return id;
}
export async function activarSaber(c: Ctx, id: string, activo: boolean): Promise<void> {
  exigir(c);
  const [s] = esUuid(id) ? await c.q<Saber>("select id, pregunta, respuesta, activo from saber where id = $1 for update", [id]) : [];
  if (!s) throw noEsta("Esa respuesta");
  if (activo && !s.activo) await hayLugar(c, s.pregunta.length + s.respuesta.length, id);
  await c.q("update saber set activo = $2, actualizado_en = now() where id = $1", [id, activo]);
}
export async function borrarSaber(c: Ctx, id: string): Promise<void> {
  exigir(c);
  if (!esUuid(id) || !(await c.q("delete from saber where id = $1 returning id", [id])).length) throw noEsta("Esa respuesta");
}

/** Deja anotado lo que el agente no supo. No repite lo que ya está pendiente en esa charla ni lo que se descartó hace poco. */
export async function anotarDuda(c: Ctx, conversacionId: string, texto: string): Promise<void> {
  const [k] = await c.q<Persona & { id: string }>("select k.id, k.nombre, k.telefono, k.correo from conversacion v join contacto k on k.id = v.contacto_id where v.id = $1", [conversacionId]);
  if (!k) return;
  const pregunta = limpiarPregunta(texto, k), suya = clave(pregunta);
  if (!/\p{L}{3}/u.test(pregunta) || temaDelicado(pregunta) || pidePersona(pregunta)) return;
  const otras = await c.q<{ pregunta: string }>(`select pregunta from duda where (estado = 'pendiente' and conversacion_id = $1) or (estado = 'descartada' and resuelta_en > now() - interval '${LEJOS}') order by creada_en desc limit 500`, [conversacionId]);
  if (otras.some((o) => clave(o.pregunta) === suya)) return;
  await c.q("insert into duda (negocio_id, conversacion_id, contacto_id, pregunta) values ($1, $2, $3, $4)", [c.negocioId, conversacionId, k.id, pregunta]);
}

/** Las preguntas sin resolver, las que se repiten juntas y la última primero. */
export async function dudas(c: Ctx): Promise<Duda[]> {
  const filas = await c.q<Persona & { id: string; pregunta: string; creada_en: Date; contacto_id: string; despues: { autor: string; texto: string }[] }>(
    `select d.id, d.pregunta, d.creada_en, d.contacto_id, k.nombre, k.telefono, k.correo, coalesce(m.lista, '[]') as despues
     from duda d join contacto k on k.id = d.contacto_id
     left join lateral (select jsonb_agg(jsonb_build_object('autor', x.autor, 'texto', x.texto) order by x.creado_en, x.id) as lista from (
       select id, autor, texto, creado_en from mensaje where negocio_id = d.negocio_id and conversacion_id = d.conversacion_id and creado_en > d.creada_en and autor in ('persona', 'agente') and tipo = 'texto' and estado <> 'fallido'
         and creado_en < coalesce((select min(o.creada_en) from duda o where o.conversacion_id = d.conversacion_id and o.creada_en > d.creada_en), 'infinity') -- lo que sigue es la respuesta a otra pregunta
       order by creado_en, id limit 12) x) m on true
     where d.estado = 'pendiente' order by d.creada_en desc, d.id limit 300`);
  return [...Map.groupBy(filas, (f) => clave(f.pregunta)).values()].map((g) => ({
    id: g[0].id, pregunta: g[0].pregunta, veces: g.length, ultima: g[0].creada_en, charlas: [...new Map(g.map((f) => [f.contacto_id, { contacto_id: f.contacto_id, nombre: f.nombre }])).values()],
    sugerida: g.map((f) => sinDatosDe(contestado(f.despues), f)).find(Boolean)?.slice(0, 1000) ?? "",
  }));
}
/** Lo primero que escribió el equipo después del freno, hasta que siguió el agente. El aviso de que sigue una persona lo mandó el agente, y va antes. */
function contestado(ms: { autor: string; texto: string }[]): string {
  const desde = ms.findIndex((m) => m.autor === "persona"), sigue = ms.findIndex((m, i) => i > desde && m.autor !== "persona");
  return desde < 0 ? "" : ms.slice(desde, sigue < 0 ? undefined : sigue).slice(0, 3).map((m) => m.texto.trim()).filter(Boolean).join("\n");
}

async function tomarGrupo(c: Ctx, id: string): Promise<string[]> {
  const ds = await c.q<{ id: string; pregunta: string }>("select id, pregunta from duda where estado = 'pendiente' order by id for update"), d = ds.find((x) => x.id === id);
  if (!d) throw new ErrorNegocio("no_esta", "Esa pregunta ya no está pendiente: puede que la haya resuelto otra persona.");
  return ds.filter((x) => clave(x.pregunta) === clave(d.pregunta)).map((x) => x.id);
}
/** "No hace falta": la saca de la lista, y por un tiempo no vuelve a aparecer aunque la pregunten de nuevo. */
export async function descartarDuda(c: Ctx, id: string): Promise<void> {
  exigir(c);
  await c.q("update duda set estado = 'descartada', resuelta_en = now() where id = any($1)", [await tomarGrupo(c, id)]);
}
