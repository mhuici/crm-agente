import "server-only";
import type { Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import type { Autor } from "./contactos";

export interface Servicio { id: string; nombre: string; duracion_min: number; precio: number | null; detalle: string; activo: boolean; recursos: string[] }
export interface Recurso { id: string; nombre: string; activo: boolean }
export interface Horario { id: string; recurso_id: string; dia: number; desde: string; hasta: string }
export interface Hueco { inicio: Date; fin: Date; recurso_id: string; recurso: string }
export interface Turno {
  id: string; titulo: string; inicio: Date; fin: Date; estado: "reservado" | "cumplido" | "ausente" | "cancelado"; origen: Autor;
  recurso_id: string; recurso: string; contacto_id: string; contacto: string; servicio_id: string | null;
}
export interface Tarea { id: string; texto: string; vence_en: Date; hecha_en: Date | null; origen: Autor | "seguimiento"; contacto_id: string | null; contacto: string | null }

export const servicios = (c: Ctx, soloActivos = true) => c.q<Servicio>(
  `select s.id, s.nombre, s.duracion_min, s.precio, s.detalle, s.activo, coalesce(array_agg(r.recurso_id) filter (where r.recurso_id is not null), '{}') as recursos
   from servicio s left join servicio_recurso r on r.servicio_id = s.id where s.activo or not $1 group by s.id order by lower(s.nombre), s.id`, [soloActivos]);
export const recursos = (c: Ctx, soloActivos = true) => c.q<Recurso>("select id, nombre, activo from recurso where activo or not $1 order by lower(nombre), id", [soloActivos]);
export const horarios = (c: Ctx) => c.q<Horario>("select id, recurso_id, dia, desde::text, hasta::text from horario order by dia, desde");

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Horarios libres de un servicio entre dos días (inclusive), en la zona del negocio.
 * Descuenta turnos, bloqueos, lo que ya pasó y la anticipación mínima.
 */
export async function huecos(c: Ctx, f: { servicioId: string; desde: string; hasta: string; recursoId?: string; limite?: number; excepto?: string }): Promise<Hueco[]> {
  if (!DIA.test(f.desde) || !DIA.test(f.hasta)) throw new ErrorNegocio("dato_invalido", "Las fechas van como AAAA-MM-DD.");
  const [s] = await c.q("select 1 from servicio where id = $1 and activo", [f.servicioId]);
  if (!s) throw noEsta("El servicio");
  return c.q<Hueco>(
    `with n as (select zona, paso_turnos_min as paso, anticipacion_min as antes from negocio where id = app_negocio()),
          s as (select id, make_interval(mins => duracion_min) as dura from servicio where id = $1),
          dias as (select d::date as d from generate_series($2::date::timestamp, least($3::date, $2::date + 62)::timestamp, interval '1 day') d)
     select i.inicio, i.inicio + s.dura as fin, r.id as recurso_id, r.nombre as recurso
     from n cross join s cross join dias
     join horario h on h.dia = extract(dow from dias.d)
     join recurso r on r.id = h.recurso_id and r.activo
     cross join lateral generate_series((dias.d + h.desde) at time zone n.zona, ((dias.d + h.hasta) at time zone n.zona) - s.dura, make_interval(mins => n.paso)) as i(inicio)
     where ($4::uuid is null or r.id = $4)
       and (not exists (select 1 from servicio_recurso x where x.servicio_id = s.id) or exists (select 1 from servicio_recurso x where x.servicio_id = s.id and x.recurso_id = r.id))
       and i.inicio >= now() + make_interval(mins => n.antes)
       and not exists (select 1 from turno t where t.recurso_id = r.id and t.estado <> 'cancelado' and t.id is distinct from $6::uuid and tstzrange(t.inicio, t.fin) && tstzrange(i.inicio, i.inicio + s.dura))
       and not exists (select 1 from bloqueo b where (b.recurso_id is null or b.recurso_id = r.id) and tstzrange(b.inicio, b.fin) && tstzrange(i.inicio, i.inicio + s.dura))
     order by i.inicio, lower(r.nombre), r.id limit $5`,
    [f.servicioId, f.desde, f.hasta, f.recursoId ?? null, Math.min(f.limite ?? 500, 2000), f.excepto ?? null],
  );
}

const TURNO = `select t.id, t.titulo, t.inicio, t.fin, t.estado, t.origen, t.recurso_id, r.nombre as recurso, t.contacto_id, k.nombre as contacto, t.servicio_id
  from turno t join recurso r on r.id = t.recurso_id join contacto k on k.id = t.contacto_id`;
export async function verTurno(c: Ctx, id: string): Promise<Turno> {
  const [t] = await c.q<Turno>(`${TURNO} where t.id = $1`, [id]);
  if (!t) throw noEsta("El turno");
  return t;
}
/** Turnos que tocan el intervalo [desde, hasta). */
export const turnos = (c: Ctx, f: { desde: Date; hasta: Date; recursoId?: string; contactoId?: string }) => c.q<Turno>(
  `${TURNO} where t.inicio < $2 and t.fin > $1 and ($3::uuid is null or t.recurso_id = $3) and ($4::uuid is null or t.contacto_id = $4) order by t.inicio, t.id`, [f.desde, f.hasta, f.recursoId ?? null, f.contactoId ?? null]);
export const turnosDe = (c: Ctx, contactoId: string) => c.q<Turno>(`${TURNO} where t.contacto_id = $1 order by t.inicio desc limit 100`, [contactoId]);

/**
 * Reserva un horario. Sin `aunqueNoEsteLibre`, tiene que ser uno de los huecos que da la agenda.
 * Dos reservas del mismo horario al mismo tiempo: la base acepta una y a la otra le devuelve "turno_ocupado".
 */
export async function reservar(c: Ctx, d: { servicioId: string; contactoId: string; inicio: Date; recursoId?: string; origen: Autor; aunqueNoEsteLibre?: boolean }): Promise<Turno> {
  if (Number.isNaN(d.inicio.getTime())) throw new ErrorNegocio("dato_invalido", "La fecha del turno no es válida.");
  const s = (await servicios(c)).find((x) => x.id === d.servicioId);
  if (!s) throw noEsta("El servicio");
  let recursoId = d.recursoId;
  if (d.aunqueNoEsteLibre) {
    recursoId ??= s.recursos[0] ?? (await recursos(c))[0]?.id;
  } else {
    const [{ dia }] = await c.q<{ dia: string }>("select ($1::timestamptz at time zone zona)::date::text as dia from negocio where id = $2", [d.inicio, c.negocioId]);
    const libre = (await huecos(c, { servicioId: s.id, desde: dia, hasta: dia, recursoId })).find((h) => h.inicio.getTime() === d.inicio.getTime());
    if (!libre) throw new ErrorNegocio("turno_no_disponible", "Ese horario no está disponible.");
    recursoId = libre.recurso_id;
  }
  if (!recursoId) throw noEsta("La agenda");
  const [t] = await c.intentar(() => c.q<{ id: string }>(
    `insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin, origen) values ($1, $2, $3, $4, $5, $6, $6::timestamptz + make_interval(mins => $7), $8) returning id`,
    [c.negocioId, recursoId, d.contactoId, s.id, s.nombre, d.inicio, s.duracion_min, d.origen]));
  return verTurno(c, t.id);
}

export async function reprogramar(c: Ctx, id: string, inicio: Date, o: { recursoId?: string; aunqueNoEsteLibre?: boolean } = {}): Promise<Turno> {
  const t = await verTurno(c, id);
  if (t.estado !== "reservado") throw new ErrorNegocio("turno_cerrado", "Solo se reprograma un turno reservado.");
  let recursoId = o.recursoId ?? t.recurso_id;
  if (!o.aunqueNoEsteLibre) {
    if (!t.servicio_id) throw new ErrorNegocio("turno_no_disponible", "Ese turno no tiene servicio: reprogramalo desde la agenda.");
    const [{ dia }] = await c.q<{ dia: string }>("select ($1::timestamptz at time zone zona)::date::text as dia from negocio where id = $2", [inicio, c.negocioId]);
    const libres = (await huecos(c, { servicioId: t.servicio_id, desde: dia, hasta: dia, recursoId: o.recursoId, excepto: id })).filter((h) => h.inicio.getTime() === inicio.getTime());
    const h = libres.find((x) => x.recurso_id === t.recurso_id) ?? libres[0];
    if (!h) throw new ErrorNegocio("turno_no_disponible", "Ese horario no está disponible.");
    recursoId = h.recurso_id;
  }
  await c.intentar(() => c.q("update turno set fin = $2::timestamptz + (fin - inicio), inicio = $2, recurso_id = $3 where id = $1", [id, inicio, recursoId]));
  return verTurno(c, id);
}
export async function cambiarEstadoTurno(c: Ctx, id: string, estado: Turno["estado"]): Promise<Turno> {
  await verTurno(c, id);
  await c.intentar(() => c.q("update turno set estado = $2 where id = $1", [id, estado]));
  return verTurno(c, id);
}

export const tareas = (c: Ctx, f: { contactoId?: string; conHechas?: boolean } = {}) => c.q<Tarea>(
  `select t.id, t.texto, t.vence_en, t.hecha_en, t.origen, t.contacto_id, k.nombre as contacto from tarea t left join contacto k on k.id = t.contacto_id
   where ($1::uuid is null or t.contacto_id = $1) and ($2 or t.hecha_en is null) order by t.hecha_en nulls first, t.vence_en, t.id limit 500`, [f.contactoId ?? null, f.conHechas ?? false]);
export async function crearTarea(c: Ctx, d: { texto: string; vence: Date; contactoId?: string | null; origen: Tarea["origen"] }): Promise<string> {
  const t = d.texto.trim().slice(0, 1000);
  if (!t || Number.isNaN(d.vence.getTime())) throw new ErrorNegocio("dato_invalido", "La tarea necesita un texto y una fecha.");
  const [x] = await c.intentar(() => c.q<{ id: string }>("insert into tarea (negocio_id, contacto_id, texto, vence_en, origen) values ($1, $2, $3, $4, $5) returning id", [c.negocioId, d.contactoId ?? null, t, d.vence, d.origen]));
  return x.id;
}
export async function marcarTarea(c: Ctx, id: string, hecha: boolean): Promise<void> {
  if (!(await c.q("update tarea set hecha_en = case when $2 then now() end where id = $1 returning id", [id, hecha])).length) throw noEsta("La tarea");
}
