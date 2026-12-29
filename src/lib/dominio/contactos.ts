import "server-only";
import { randomUUID } from "node:crypto";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { fechaLarga, plata } from "../fechas";
import { mostrarTelefono, normalizarTelefono } from "../telefono";
import { crearTarea } from "./agenda";

export interface Etapa { id: string; nombre: string; orden: number; tipo: "abierta" | "ganada" | "perdida" }
export interface Campo { id: string; nombre: string; orden: number }
export interface Contacto {
  id: string; nombre: string; telefono: string | null; correo: string | null; valor: number | null; etapa_id: string; etapa_desde: Date;
  /** Datos propios del negocio, por id de campo. */
  datos: Record<string, string>; acepta_mensajes: boolean; creado_en: Date; actualizado_en: Date;
}
export interface Nota { id: string; texto: string; autor: "persona" | "interno" | "atencion"; creada_en: Date }
export type Autor = Nota["autor"];

const COLS = "id, nombre, telefono, correo, valor, etapa_id, etapa_desde, datos, acepta_mensajes, creado_en, actualizado_en";

export const etapas = (c: Ctx) => c.q<Etapa>("select id, nombre, orden, tipo from etapa order by orden, id");
export const campos = (c: Ctx) => c.q<Campo>("select id, nombre, orden from campo order by orden, id");

/** Con `paraCambiar`, nadie más lo cambia ni le agrega nada hasta que termine la transacción. */
export async function verContacto(c: Ctx, id: string, paraCambiar = false): Promise<Contacto> {
  const [k] = esUuid(id) ? await c.q<Contacto>(`select ${COLS} from contacto where id = $1${paraCambiar ? " for update" : ""}`, [id]) : [];
  if (!k) throw noEsta("El contacto");
  return k;
}
export const notas = (c: Ctx, contactoId: string) => c.q<Nota>("select id, texto, autor, creada_en from nota where contacto_id = $1 order by creada_en desc, id", [contactoId]);

// Buscar "gomez" tiene que encontrar a "Gómez". $1: texto ya aplanado; $2: teléfono, si lo escrito puede ser uno.
export const BUSCA = `($1 = '' or strpos(lower(translate(nombre, 'áàâäãéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ', 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')), $1) > 0
  or strpos(lower(coalesce(correo, '')), $1) > 0 or (length($2) >= 4 and strpos(coalesce(telefono, ''), $2) > 0))`;
const aplanar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function buscado(texto: string | undefined): [string, string] {
  const t = limpiar(texto ?? "", 100);
  return [aplanar(t), /[^\d\s()+.-]/.test(t) ? "" : normalizarTelefono(t) ?? t.replace(/\D/g, "").replace(/^0+/, "")];
}

/** Busca por nombre (sin importar mayúsculas ni acentos), teléfono o correo. */
export function buscarContactos(c: Ctx, f: { texto?: string; etapaId?: string; limite?: number } = {}): Promise<Contacto[]> {
  return c.q<Contacto>(
    `select ${COLS} from contacto where ${BUSCA} and ($3::uuid is null or etapa_id = $3) order by actualizado_en desc, id limit $4`,
    [...buscado(f.texto), f.etapaId ?? null, Math.min(f.limite ?? 200, 1000)],
  );
}

export const POR_PAGINA = 50;
/** Una página de la lista, por orden alfabético. */
export async function paginaContactos(c: Ctx, f: { texto?: string; pagina?: number } = {}): Promise<{ filas: Contacto[]; total: number; pagina: number; paginas: number }> {
  const b = buscado(f.texto);
  const [{ total }] = await c.q<{ total: number }>(`select count(*) as total from contacto where ${BUSCA}`, b);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pagina = Math.min(paginas, Math.max(1, Math.trunc(f.pagina || 1)));
  const filas = await c.q<Contacto>(`select ${COLS} from contacto where ${BUSCA} order by nombre collate "es-x-icu", id limit $3 offset $4`, [...b, POR_PAGINA, (pagina - 1) * POR_PAGINA]);
  return { filas, total, pagina, paginas };
}
/** Todos los que coinciden, para exportar. */
export const contactosParaExportar = (c: Ctx, texto?: string) => c.q<Contacto>(`select ${COLS} from contacto where ${BUSCA} order by nombre collate "es-x-icu", id`, buscado(texto));

export interface Tarjeta { id: string; nombre: string; valor: number | null; etapa_id: string; dias: number; proximo_tipo: "turno" | "tarea" | null; proximo_texto: string | null; proximo_en: Date | null }
/** `cantidad` y `suma` son de lo que coincide con la búsqueda; las `_total`, de toda la etapa. */
export interface Columna extends Etapa { cantidad: number; suma: number; cantidad_total: number; suma_total: number; tarjetas: Tarjeta[] }
export const POR_COLUMNA = 50, TOPE_COLUMNA = 500;

/** El embudo: los totales de cada etapa y sus primeros contactos, los tocados hace menos primero. `ver` pide más de una etapa. */
export async function tablero(c: Ctx, f: { texto?: string; ver?: Record<string, number> } = {}): Promise<Columna[]> {
  const b = buscado(f.texto);
  const limites = Object.fromEntries(Object.entries(f.ver ?? {}).filter(([k, n]) => esUuid(k) && Number.isInteger(n)).map(([k, n]) => [k, Math.min(Math.max(n, POR_COLUMNA), TOPE_COLUMNA)]));
  const cols = await c.q<Omit<Columna, "tarjetas">>(
    `select e.id, e.nombre, e.orden, e.tipo, t.* from etapa e cross join lateral (
       select count(*) as cantidad_total, coalesce(sum(valor), 0) as suma_total, count(*) filter (where ${BUSCA}) as cantidad, coalesce(sum(valor) filter (where ${BUSCA}), 0) as suma
       from contacto where negocio_id = e.negocio_id and etapa_id = e.id) t
     order by e.orden, e.id`, b);
  const tarjetas = await c.q<Tarjeta>(
    `select k.id, k.nombre, k.valor, k.etapa_id, (now() at time zone n.zona)::date - (k.etapa_desde at time zone n.zona)::date as dias, p.tipo as proximo_tipo, p.texto as proximo_texto, p.cuando as proximo_en
     from negocio n join etapa e on e.negocio_id = n.id
     cross join lateral (select * from contacto where negocio_id = e.negocio_id and etapa_id = e.id and ${BUSCA} order by actualizado_en desc, id limit coalesce(($3::jsonb ->> e.id::text)::int, $4)) k
     left join lateral (
       select * from (
         select 'turno' as tipo, titulo as texto, inicio as cuando from turno where negocio_id = k.negocio_id and contacto_id = k.id and estado in ('reservado', 'retenido') and fin > now()
         union all select 'tarea', texto, vence_en from tarea where negocio_id = k.negocio_id and contacto_id = k.id and hecha_en is null) x
       order by cuando limit 1) p on true
     order by k.actualizado_en desc, k.id`, [...b, JSON.stringify(limites), POR_COLUMNA]);
  return cols.map((e) => ({ ...e, tarjetas: tarjetas.filter((t) => t.etapa_id === e.id) }));
}

export interface DatosContacto { nombre: string; telefono?: string | null; correo?: string | null; valor?: number | null; etapaId?: string; datos?: Record<string, string>; acepta_mensajes?: boolean }

async function validarDatos(c: Ctx, d: Record<string, string> | undefined) {
  if (!d) return null;
  const validos = new Set((await campos(c)).map((x) => x.id));
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(d)) {
    if (!validos.has(k)) throw noEsta("Ese dato");
    r[k] = limpiar(v, 500);
  }
  return r;
}
/** Sin espacios de más, hasta `max` letras y sin caracteres que la base no guarda. */
export const limpiar = (t: unknown, max: number) => (typeof t === "string" ? t : t == null ? "" : String(t)).replaceAll("\0", "").trim().slice(0, max).toWellFormed();

/** Lee un monto como se escribe acá: "$ 38.000", "38.000,50" o "38000". Vacío es null; si no se entiende, NaN. */
export function leerMonto(t: string): number | null {
  const s = t.replace(/^\s*(ars|\$)/i, "").replace(/\s/g, "").replace(/[.,]-+$/, "");
  if (!s) return null;
  // Tres cifras después del último separador son miles; una o dos, centavos.
  const m = /^(\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*|\d+)(?:([.,])(\d{1,2}))?$/.exec(s);
  if (!m || (m[2] && m[2] === m[3])) return NaN;
  const n = Number(`${m[1].replace(/\D/g, "")}.${m[4] ?? 0}`);
  return n < 1e12 ? n : NaN;
}
const telefonoOError = (t: string | null | undefined) => {
  if (!t?.trim()) return null;
  const n = normalizarTelefono(t);
  if (!n) throw new ErrorNegocio("telefono_invalido", "El teléfono no parece válido. Escribilo con código de área, por ejemplo 11 5555-1234.");
  return n;
};
const nombreOError = (n: string) => {
  const x = limpiar(n, 120);
  if (!x) throw new ErrorNegocio("dato_invalido", "Falta el nombre.");
  return x;
};

export async function crearContacto(c: Ctx, d: DatosContacto): Promise<Contacto> {
  const etapa = d.etapaId ?? (await etapas(c))[0]?.id;
  if (!etapa) throw noEsta("La etapa");
  const valores = [c.negocioId, nombreOError(d.nombre), telefonoOError(d.telefono), limpiar(d.correo, 201) || null, d.valor ?? null, etapa, JSON.stringify((await validarDatos(c, d.datos)) ?? {}), d.acepta_mensajes ?? true];
  const [k] = await c.intentar(() => c.q<Contacto>(`insert into contacto (negocio_id, nombre, telefono, correo, valor, etapa_id, datos, acepta_mensajes) values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${COLS}`, valores));
  return k;
}

/** Cambia solo lo que viene. `datos` se suma a lo que había; un dato vacío lo borra. Dos cambios a la vez se hacen uno después del otro. */
export async function cambiarContacto(c: Ctx, id: string, d: Partial<DatosContacto>): Promise<Contacto> {
  const a = await verContacto(c, id, true);
  if (d.etapaId && d.etapaId !== a.etapa_id && !(await etapas(c)).some((e) => e.id === d.etapaId)) throw noEsta("La etapa");
  const datos = { ...a.datos, ...((await validarDatos(c, d.datos)) ?? {}) };
  for (const k of Object.keys(datos)) if (!datos[k]) delete datos[k];
  const valores = [
    id, d.nombre === undefined ? a.nombre : nombreOError(d.nombre), d.telefono === undefined ? a.telefono : telefonoOError(d.telefono),
    d.correo === undefined ? a.correo : limpiar(d.correo, 201) || null, d.valor === undefined ? a.valor : d.valor, d.etapaId ?? a.etapa_id, JSON.stringify(datos), d.acepta_mensajes ?? a.acepta_mensajes,
  ];
  const [k] = await c.intentar(() => c.q<Contacto>(
    `update contacto set nombre = $2, telefono = $3, correo = $4, valor = $5, etapa_desde = case when etapa_id = $6 then etapa_desde else now() end, etapa_id = $6, datos = $7, acepta_mensajes = $8, actualizado_en = now()
     where id = $1 returning ${COLS}`, valores));
  return k;
}
/** Una fila de un archivo, tal como la escribió la persona. `fila` es su número en la planilla. */
export interface FilaImportada { fila: number; nombre?: string; telefono?: string; correo?: string; valor?: string; etapa?: string; nota?: string; acepta?: string; datos?: Record<string, string> }
export interface Revision {
  entran: number;
  sinTelefono: number;
  muestra: { nombre: string; telefono: string; correo: string; valor: number | null; etapa: string }[];
  repetidos: { fila: number; nombre: string; motivo: string }[];
  problemas: { fila: number; nombre: string; motivo: string }[];
}
export const TOPE_IMPORTAR = 2000;

/**
 * Revisa las filas y, con `guardar`, carga las que sirven. Entran todas las que se dijo que entran o ninguna.
 * Es la misma cuenta en los dos casos: lo que se ve en la revisión es lo que se guarda.
 */
export async function importarContactos(c: Ctx, filas: FilaImportada[], o: { etapaId?: string; guardar?: boolean } = {}): Promise<Revision> {
  if (filas.length > TOPE_IMPORTAR) throw new ErrorNegocio("dato_invalido", "Se pueden importar hasta 2.000 contactos por vez. Partí el archivo en dos.");
  const es = await etapas(c), validos = new Set((await campos(c)).map((x) => x.id));
  const inicial = o.etapaId ? es.find((e) => e.id === o.etapaId) : es[0];
  if (!inicial) throw noEsta("La etapa");
  const porNombre = new Map(es.map((e) => [aplanar(e.nombre), e]));
  const r: Revision = { entran: 0, sinTelefono: 0, muestra: [], repetidos: [], problemas: [] };

  const listas = filas.map((f) => {
    // "-", "s/d" y parecidos son maneras de dejar la celda vacía.
    const v = (x: unknown, max: number) => { const t = limpiar(x, max); return /^[-–—.\s]*$|^(s\/d|n\/a)$/i.test(t) ? "" : t; };
    const nombre = v(f.nombre, 120), crudo = v(f.telefono, 60), correo = v(f.correo, 201), etapa = v(f.etapa, 200), monto = v(f.valor, 60);
    const telefono = normalizarTelefono(crudo), valor = leerMonto(monto), destino = etapa ? porNombre.get(aplanar(etapa)) : inicial;
    const datos = Object.fromEntries(Object.entries(f.datos ?? {}).filter(([k]) => validos.has(k)).map(([k, x]) => [k, limpiar(x, 500)]).filter(([, x]) => x));
    const problema = !nombre ? "Le falta el nombre."
      : /^\d+([.,]\d+)?e\+?\d+$/i.test(crudo) ? `La planilla cortó el teléfono (${crudo}). Poné esa columna como texto y volvé a guardar el archivo.`
      : crudo && !telefono ? `El teléfono «${crudo}» no parece válido. Tiene que llevar código de área.`
      : correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 200 ? `El correo «${correo.slice(0, 60)}» no parece válido.`
      : Number.isNaN(valor) ? `El valor «${monto}» no es un monto.`
      : !destino ? `No hay una etapa «${etapa}».` : "";
    return { fila: Number(f.fila) || 0, id: randomUUID(), nombre, telefono, correo, valor, destino: destino ?? inicial, nota: limpiar(f.nota, 4000), acepta: !/^(no|n|false|falso|0)$/i.test(limpiar(f.acepta, 10)), datos, problema };
  });

  const telefonos = listas.flatMap((f) => f.telefono ?? []);
  const vistos = new Map((await c.q<{ telefono: string; nombre: string }>("select telefono, nombre from contacto where telefono = any($1)", [telefonos])).map((k) => [k.telefono, `Mismo teléfono que ${k.nombre}, que ya está cargado.`]));
  let entran = listas.filter((f) => {
    if (f.problema) { r.problemas.push({ fila: f.fila, nombre: f.nombre, motivo: f.problema }); return false; }
    const repetido = f.telefono && vistos.get(f.telefono);
    if (repetido) { r.repetidos.push({ fila: f.fila, nombre: f.nombre, motivo: repetido }); return false; }
    if (f.telefono) vistos.set(f.telefono, `Mismo teléfono que la fila ${f.fila}.`);
    return true;
  });
  if (o.guardar && entran.length) {
    const fila = (f: (typeof entran)[number], n: number) => ({ id: f.id, n, nombre: f.nombre, telefono: f.telefono, correo: f.correo || null, valor: f.valor, etapa_id: f.destino.id, datos: f.datos, acepta_mensajes: f.acepta });
    const guardados = new Set((await c.intentar(() => c.q<{ id: string }>(
      // En el embudo quedan en el orden del archivo.
      `insert into contacto (id, negocio_id, nombre, telefono, correo, valor, etapa_id, datos, acepta_mensajes, actualizado_en)
       select x.id, $1, x.nombre, x.telefono, x.correo, x.valor, x.etapa_id, x.datos, x.acepta_mensajes, now() - x.n * interval '1 millisecond'
       from jsonb_to_recordset($2) as x(id uuid, n int, nombre text, telefono text, correo text, valor numeric, etapa_id uuid, datos jsonb, acepta_mensajes boolean) order by x.telefono
       on conflict (negocio_id, telefono) do nothing returning id`, [c.negocioId, JSON.stringify(entran.map(fila))]))).map((k) => k.id));
    // Alguien cargó ese teléfono mientras tanto.
    for (const f of entran) if (!guardados.has(f.id)) r.repetidos.push({ fila: f.fila, nombre: f.nombre, motivo: "Ese teléfono se acaba de cargar." });
    entran = entran.filter((f) => guardados.has(f.id));
    await c.q(
      `insert into nota (negocio_id, contacto_id, texto, autor, usuario_id) select $1, x.id, x.nota, 'persona', $3 from jsonb_to_recordset($2) as x(id uuid, nota text)`,
      [c.negocioId, JSON.stringify(entran.filter((f) => f.nota).map((f) => ({ id: f.id, nota: f.nota }))), c.usuarioId]);
  }
  r.entran = entran.length;
  r.sinTelefono = entran.filter((f) => !f.telefono).length;
  r.muestra = entran.slice(0, 5).map((f) => ({ nombre: f.nombre, telefono: f.telefono ? mostrarTelefono(f.telefono) : "", correo: f.correo, valor: f.valor, etapa: f.destino.nombre }));
  return r;
}

export const moverContacto = (c: Ctx, id: string, etapaId: string) => cambiarContacto(c, id, { etapaId });

export async function anotar(c: Ctx, contactoId: string, texto: string, autor: Autor): Promise<Nota> {
  const t = limpiar(texto, 4000);
  if (!t) throw new ErrorNegocio("dato_invalido", "La nota está vacía.");
  await verContacto(c, contactoId);
  const [n] = await c.q<Nota>("insert into nota (negocio_id, contacto_id, texto, autor, usuario_id) values ($1, $2, $3, $4, $5) returning id, texto, autor, creada_en", [c.negocioId, contactoId, t, autor, c.usuarioId]);
  await c.q("update contacto set actualizado_en = now() where id = $1", [contactoId]);
  return n;
}

/** Borra a la persona y todo lo suyo, también lo que quedó en el registro para deshacer. Solo desde la pantalla y quien administra: ningún agente llama a esto. */
export async function borrarContacto(c: Ctx, id: string): Promise<void> {
  // Tomarlos antes evita que entre un mensaje a mitad del borrado.
  const k = await verContacto(c, id, true);
  if (c.rol === "equipo") throw new ErrorNegocio("sin_permiso", "Borrar a una persona lo hace quien administra el negocio.");
  await c.q("select 1 from conversacion where contacto_id = $1 for update", [id]);
  await c.q("select 1 from turno where contacto_id = $1 order by id for update", [id]);
  // Pagó por un turno que se borra: puede haber pagado recién, y quien borra no verlo.
  const pagas = await c.q<{ monto: number; titulo: string; inicio: Date; zona: string; pago_id: string | null }>(
    "select b.monto, b.pago_id, t.titulo, t.inicio, n.zona from cobro b join turno t on t.id = b.turno_id join negocio n on n.id = b.negocio_id where t.contacto_id = $1 and t.estado = 'reservado' and t.inicio > now() and b.estado = 'pagado'", [id]);
  // Lo cobrado queda para las cuentas, sin decir de quién era.
  await c.q("update cobro set contacto_id = null, turno_id = null, enlace = null, estado = case when estado = 'pendiente' then 'anulado' else estado end where contacto_id = $1 or turno_id in (select id from turno where contacto_id = $1)", [id]);
  await c.q("delete from mensaje where conversacion_id in (select id from conversacion where contacto_id = $1)", [id]);
  for (const t of ["duda", "conversacion", "seguimiento_hecho", "nota", "turno", "tarea"]) await c.q(`delete from ${t} where contacto_id = $1`, [id]);
  await c.q("delete from contacto where id = $1", [id]);
  await c.q("select olvidar_contacto($1, $2, $3, $4)", [id, k.nombre, k.telefono, k.correo]);
  for (const p of pagas) await crearTarea(c, { texto: `Se borró a una persona con la seña paga: ${plata(p.monto)} (${p.titulo}, ${fechaLarga(p.inicio, p.zona)}). Si corresponde, devolvésela${p.pago_id ? ` desde Mercado Pago: operación ${p.pago_id}` : ""}.`, vence: new Date(), origen: "persona" });
}

export async function crearEtapa(c: Ctx, nombre: string, d: { tipo?: Etapa["tipo"]; despuesDe?: string } = {}): Promise<Etapa> {
  const n = limpiar(nombre, 40);
  if (!n) throw new ErrorNegocio("dato_invalido", "Falta el nombre de la etapa.");
  const todas = await etapas(c);
  const i = d.despuesDe ? todas.findIndex((e) => e.id === d.despuesDe) : todas.length - 1;
  if (d.despuesDe && i < 0) throw noEsta("La etapa");
  const antes = todas[i]?.orden ?? 0, sigue = todas[i + 1]?.orden ?? antes + 2;
  const [e] = await c.intentar(() => c.q<Etapa>("insert into etapa (negocio_id, nombre, orden, tipo) values ($1, $2, $3, $4) returning id, nombre, orden, tipo", [c.negocioId, n, (antes + sigue) / 2, d.tipo ?? "abierta"]));
  return e;
}
export async function cambiarEtapa(c: Ctx, id: string, d: { nombre?: string; tipo?: Etapa["tipo"]; orden?: number }): Promise<Etapa> {
  const [e] = !esUuid(id) ? [] : await c.intentar(() => c.q<Etapa>("update etapa set nombre = coalesce($2, nombre), tipo = coalesce($3, tipo), orden = coalesce($4, orden) where id = $1 returning id, nombre, orden, tipo", [id, limpiar(d.nombre, 40) || null, d.tipo ?? null, d.orden ?? null]));
  if (!e) throw noEsta("La etapa");
  return e;
}
/** La sube (-1) o la baja (1) un lugar. En la punta no hace nada. */
export async function correrEtapa(c: Ctx, id: string, hacia: -1 | 1): Promise<void> {
  // Se toman siempre en el mismo orden, el del id: si no, dos personas moviendo etapas a la vez se traban entre ellas.
  const ids = (await c.q<{ id: string; orden: number }>("select id, orden from etapa order by id for update")).sort((a, b) => a.orden - b.orden || (a.id < b.id ? -1 : 1)).map((e) => e.id);
  const i = ids.indexOf(id), j = i + (hacia < 0 ? -1 : 1);
  if (i < 0) throw noEsta("La etapa");
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await c.q("update etapa e set orden = x.n from unnest($1::uuid[]) with ordinality as x(id, n) where e.id = x.id and e.orden <> x.n", [ids]);
}
/** Una etapa con contactos no se borra, salvo que se diga a cuál pasarlos. Se lleva sus seguimientos. */
export async function borrarEtapa(c: Ctx, id: string, pasarA?: string): Promise<void> {
  const todas = await c.q<{ id: string }>("select id from etapa order by id for update");
  if (!todas.some((e) => e.id === id)) throw noEsta("La etapa");
  if (todas.length <= 1) throw new ErrorNegocio("en_uso", "Tiene que quedar al menos una etapa.");
  if (pasarA) {
    if (pasarA === id || !todas.some((e) => e.id === pasarA)) throw noEsta("La etapa a la que pasan los contactos");
    await c.q("update contacto set etapa_id = $2, etapa_desde = now(), actualizado_en = now() where etapa_id = $1", [id, pasarA]);
  } else if ((await c.q("select 1 from contacto where etapa_id = $1 limit 1", [id])).length) throw new ErrorNegocio("en_uso", "Esa etapa tiene contactos. Movelos a otra antes de borrarla.");
  await c.q("delete from seguimiento where etapa_id = $1", [id]);
  await c.q("delete from etapa where id = $1", [id]);
}
export async function crearCampo(c: Ctx, nombre: string): Promise<Campo> {
  const n = limpiar(nombre, 40);
  if (!n) throw new ErrorNegocio("dato_invalido", "Falta el nombre del dato.");
  const [x] = await c.intentar(() => c.q<Campo>("insert into campo (negocio_id, nombre, orden) values ($1, $2, (select coalesce(max(orden), 0) + 1 from campo)) returning id, nombre, orden", [c.negocioId, n]));
  return x;
}
export async function cambiarCampo(c: Ctx, id: string, nombre: string): Promise<Campo> {
  const n = limpiar(nombre, 40);
  if (!n) throw new ErrorNegocio("dato_invalido", "Falta el nombre del dato.");
  const [x] = esUuid(id) ? await c.intentar(() => c.q<Campo>("update campo set nombre = $2 where id = $1 returning id, nombre, orden", [id, n])) : [];
  if (!x) throw noEsta("Ese dato");
  return x;
}
/** Borra el dato y lo que cada contacto tenía cargado ahí. */
export async function borrarCampo(c: Ctx, id: string): Promise<void> {
  if (!esUuid(id) || !(await c.q("delete from campo where id = $1 returning id", [id])).length) throw noEsta("Ese dato");
  await c.q("update contacto set datos = datos - $1::text where datos ? $1::text", [id]);
}
