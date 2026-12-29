import "server-only";
import type { Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { normalizarTelefono } from "../telefono";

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

export async function verContacto(c: Ctx, id: string): Promise<Contacto> {
  const [k] = await c.q<Contacto>(`select ${COLS} from contacto where id = $1`, [id]);
  if (!k) throw noEsta("El contacto");
  return k;
}
export const notas = (c: Ctx, contactoId: string) => c.q<Nota>("select id, texto, autor, creada_en from nota where contacto_id = $1 order by creada_en desc, id", [contactoId]);

/** Busca por nombre (sin importar mayúsculas), teléfono o correo. */
export function buscarContactos(c: Ctx, f: { texto?: string; etapaId?: string; limite?: number } = {}): Promise<Contacto[]> {
  const t = f.texto?.trim() ?? "";
  const digitos = t.replace(/\D/g, "");
  return c.q<Contacto>(
    `select ${COLS} from contacto
     where ($1 = '' or strpos(lower(nombre), lower($1)) > 0 or strpos(lower(coalesce(correo, '')), lower($1)) > 0 or (length($2) >= 4 and strpos(coalesce(telefono, ''), $2) > 0))
       and ($3::uuid is null or etapa_id = $3)
     order by actualizado_en desc, id limit $4`,
    [t, digitos, f.etapaId ?? null, Math.min(f.limite ?? 200, 1000)],
  );
}

export interface DatosContacto { nombre: string; telefono?: string | null; correo?: string | null; valor?: number | null; etapaId?: string; datos?: Record<string, string>; acepta_mensajes?: boolean }

async function validarDatos(c: Ctx, d: Record<string, string> | undefined) {
  if (!d) return null;
  const validos = new Set((await campos(c)).map((x) => x.id));
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(d)) {
    if (!validos.has(k)) throw noEsta("Ese dato");
    r[k] = String(v).trim().slice(0, 500);
  }
  return r;
}
const telefonoOError = (t: string | null | undefined) => {
  if (!t?.trim()) return null;
  const n = normalizarTelefono(t);
  if (!n) throw new ErrorNegocio("telefono_invalido", "El teléfono no parece válido. Escribilo con código de área, por ejemplo 11 5555-1234.");
  return n;
};
const nombreOError = (n: string) => {
  const x = n.trim().slice(0, 120);
  if (!x) throw new ErrorNegocio("dato_invalido", "Falta el nombre.");
  return x;
};

export async function crearContacto(c: Ctx, d: DatosContacto): Promise<Contacto> {
  const etapa = d.etapaId ?? (await etapas(c))[0]?.id;
  if (!etapa) throw noEsta("La etapa");
  const valores = [c.negocioId, nombreOError(d.nombre), telefonoOError(d.telefono), d.correo?.trim() || null, d.valor ?? null, etapa, JSON.stringify((await validarDatos(c, d.datos)) ?? {}), d.acepta_mensajes ?? true];
  const [k] = await c.intentar(() => c.q<Contacto>(`insert into contacto (negocio_id, nombre, telefono, correo, valor, etapa_id, datos, acepta_mensajes) values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${COLS}`, valores));
  return k;
}

/** Cambia solo lo que viene. `datos` se suma a lo que había; un dato vacío lo borra. */
export async function cambiarContacto(c: Ctx, id: string, d: Partial<DatosContacto>): Promise<Contacto> {
  const a = await verContacto(c, id);
  const datos = { ...a.datos, ...((await validarDatos(c, d.datos)) ?? {}) };
  for (const k of Object.keys(datos)) if (!datos[k]) delete datos[k];
  const valores = [
    id, d.nombre === undefined ? a.nombre : nombreOError(d.nombre), d.telefono === undefined ? a.telefono : telefonoOError(d.telefono),
    d.correo === undefined ? a.correo : d.correo?.trim() || null, d.valor === undefined ? a.valor : d.valor, d.etapaId ?? a.etapa_id, JSON.stringify(datos), d.acepta_mensajes ?? a.acepta_mensajes,
  ];
  const [k] = await c.intentar(() => c.q<Contacto>(
    `update contacto set nombre = $2, telefono = $3, correo = $4, valor = $5, etapa_desde = case when etapa_id = $6 then etapa_desde else now() end, etapa_id = $6, datos = $7, acepta_mensajes = $8, actualizado_en = now()
     where id = $1 returning ${COLS}`, valores));
  return k;
}
export const moverContacto = (c: Ctx, id: string, etapaId: string) => cambiarContacto(c, id, { etapaId });

export async function anotar(c: Ctx, contactoId: string, texto: string, autor: Autor): Promise<Nota> {
  const t = texto.trim().slice(0, 4000);
  if (!t) throw new ErrorNegocio("dato_invalido", "La nota está vacía.");
  await verContacto(c, contactoId);
  const [n] = await c.q<Nota>("insert into nota (negocio_id, contacto_id, texto, autor, usuario_id) values ($1, $2, $3, $4, $5) returning id, texto, autor, creada_en", [c.negocioId, contactoId, t, autor, c.usuarioId]);
  await c.q("update contacto set actualizado_en = now() where id = $1", [contactoId]);
  return n;
}

/** Borra a la persona y todo lo suyo. Solo desde la pantalla: ningún agente llama a esto. */
export async function borrarContacto(c: Ctx, id: string): Promise<void> {
  await verContacto(c, id);
  await c.q("delete from mensaje where conversacion_id in (select id from conversacion where contacto_id = $1)", [id]);
  for (const t of ["conversacion", "seguimiento_hecho", "nota", "turno", "tarea"]) await c.q(`delete from ${t} where contacto_id = $1`, [id]);
  await c.q("delete from contacto where id = $1", [id]);
}

export async function crearEtapa(c: Ctx, nombre: string, d: { tipo?: Etapa["tipo"]; despuesDe?: string } = {}): Promise<Etapa> {
  const n = nombre.trim().slice(0, 40);
  if (!n) throw new ErrorNegocio("dato_invalido", "Falta el nombre de la etapa.");
  const todas = await etapas(c);
  const i = d.despuesDe ? todas.findIndex((e) => e.id === d.despuesDe) : todas.length - 1;
  if (d.despuesDe && i < 0) throw noEsta("La etapa");
  const antes = todas[i]?.orden ?? 0, sigue = todas[i + 1]?.orden ?? antes + 2;
  const [e] = await c.intentar(() => c.q<Etapa>("insert into etapa (negocio_id, nombre, orden, tipo) values ($1, $2, $3, $4) returning id, nombre, orden, tipo", [c.negocioId, n, (antes + sigue) / 2, d.tipo ?? "abierta"]));
  return e;
}
export async function cambiarEtapa(c: Ctx, id: string, d: { nombre?: string; tipo?: Etapa["tipo"]; orden?: number }): Promise<Etapa> {
  const [e] = await c.intentar(() => c.q<Etapa>("update etapa set nombre = coalesce($2, nombre), tipo = coalesce($3, tipo), orden = coalesce($4, orden) where id = $1 returning id, nombre, orden, tipo", [id, d.nombre?.trim().slice(0, 40) || null, d.tipo ?? null, d.orden ?? null]));
  if (!e) throw noEsta("La etapa");
  return e;
}
/** Una etapa con contactos no se borra: primero hay que moverlos. */
export async function borrarEtapa(c: Ctx, id: string): Promise<void> {
  if ((await c.q("select 1 from contacto where etapa_id = $1 limit 1", [id])).length) throw new ErrorNegocio("en_uso", "Esa etapa tiene contactos. Movelos a otra antes de borrarla.");
  if ((await etapas(c)).length <= 1) throw new ErrorNegocio("en_uso", "Tiene que quedar al menos una etapa.");
  await c.q("delete from seguimiento where etapa_id = $1", [id]);
  await c.q("delete from etapa where id = $1", [id]);
}
export async function crearCampo(c: Ctx, nombre: string): Promise<Campo> {
  const n = nombre.trim().slice(0, 40);
  if (!n) throw new ErrorNegocio("dato_invalido", "Falta el nombre del dato.");
  const [x] = await c.intentar(() => c.q<Campo>("insert into campo (negocio_id, nombre, orden) values ($1, $2, (select coalesce(max(orden), 0) + 1 from campo)) returning id, nombre, orden", [c.negocioId, n]));
  return x;
}
