import "server-only";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import type { Autor } from "./contactos";
import { cierre, DIAS, revisarTramos, type Tramo } from "./tramos";

export interface Servicio { id: string; nombre: string; duracion_min: number; precio: number | null; /** Lo que se paga para confirmar el turno. */ sena?: number | null; detalle: string; activo: boolean; recursos: string[] }
export interface Recurso { id: string; nombre: string; activo: boolean }
export interface Horario { id: string; recurso_id: string; dia: number; desde: string; hasta: string }
export interface Bloqueo { id: string; recurso_id: string | null; recurso: string | null; inicio: Date; fin: Date; motivo: string }
export interface Hueco { inicio: Date; fin: Date; recurso_id: string; recurso: string }
export interface Turno {
  id: string; titulo: string; inicio: Date; fin: Date; estado: "retenido" | "reservado" | "cumplido" | "ausente" | "cancelado"; origen: Autor;
  recurso_id: string; recurso: string; contacto_id: string; contacto: string; servicio_id: string | null;
  /** Solo un retenido: hasta cuándo se le guarda el lugar esperando la seña. */
  vence_en?: Date | null; sena?: Sena | null;
}
/** Lo que se cobró, o se está por cobrar, para confirmar un turno. `revisar`: algo del pago que tiene que mirar una persona. */
export interface Sena { id: string; monto: number; estado: "pendiente" | "pagado" | "vencido" | "anulado" | "devuelto"; medio: "mercadopago" | "manual"; enlace: string | null; revisar: string }
export interface Tarea { id: string; texto: string; vence_en: Date; hecha_en: Date | null; origen: Autor | "seguimiento"; contacto_id: string | null; contacto: string | null }

export const servicios = (c: Ctx, soloActivos = true) => c.q<Servicio>(
  `select s.id, s.nombre, s.duracion_min, s.precio, s.sena, s.detalle, s.activo, coalesce(array_agg(r.recurso_id) filter (where r.recurso_id is not null), '{}') as recursos
   from servicio s left join servicio_recurso r on r.servicio_id = s.id where s.activo or not $1 group by s.id order by lower(s.nombre), s.id`, [soloActivos]);
export const recursos = (c: Ctx, soloActivos = true) => c.q<Recurso>("select id, nombre, activo from recurso where activo or not $1 order by lower(nombre), id", [soloActivos]);
export const horarios = (c: Ctx) => c.q<Horario>("select id, recurso_id, dia, desde::text, hasta::text from horario order by dia, desde");

const NADIE = "00000000-0000-0000-0000-000000000000";
const invalido = (mensaje: string) => new ErrorNegocio("dato_invalido", mensaje);
const esDia = (d: string) => /^2\d{3}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
/** Sin segundos: un turno a las 10:00:30 taparía el de las 11:00. Más de dos años para cualquier lado es un año mal escrito. */
function enPunto(d: Date): Date {
  const t = Math.floor(d.getTime() / 60_000) * 60_000;
  if (Number.isNaN(t) || Math.abs(t - Date.now()) > 2 * 366 * 864e5) throw invalido("La fecha del turno no es válida. Revisá el día y el año.");
  return new Date(t);
}

/** Condición de SQL sobre `turno t`: ocupa su lugar. Uno que esperaba la seña y venció, no. */
const OCUPA = "t.estado <> 'cancelado' and (t.vence_en is null or t.vence_en > now())";

/**
 * Horarios libres de un servicio entre dos días (inclusive, hasta 62 días), en la zona del negocio.
 * Descuenta turnos, bloqueos, lo que ya pasó y la anticipación mínima. `excepto` es un turno que se está por mover:
 * no se choca consigo mismo, ocupa lo que duraba cuando se sacó y se puede mover aunque el servicio esté en pausa.
 */
export const huecos = (c: Ctx, f: { servicioId: string; desde: string; hasta: string; recursoId?: string; limite?: number; excepto?: string }): Promise<Hueco[]> =>
  buscarHuecos(c, { ...f, recursos: f.recursoId === undefined ? undefined : [f.recursoId] });

async function buscarHuecos(c: Ctx, f: { servicioId: string; desde: string; hasta: string; recursos?: string[]; limite?: number; excepto?: string; inicio?: Date }): Promise<Hueco[]> {
  if (!esDia(f.desde) || !esDia(f.hasta)) throw invalido("Las fechas van como AAAA-MM-DD.");
  if (f.recursos?.some((r) => !esUuid(r))) throw noEsta("La agenda");
  const [s] = esUuid(f.servicioId) ? await c.q("select 1 from servicio where id = $1 and (activo or exists (select 1 from turno where id = $2 and servicio_id = $1))", [f.servicioId, f.excepto ?? null]) : [];
  if (!s) throw noEsta("El servicio");
  // Los tramos seguidos se juntan, también los de un día con los del siguiente: un turno puede empezar en uno y terminar en el otro.
  return c.q<Hueco>(
    `with n as (select zona, paso_turnos_min as paso, anticipacion_min as antes from negocio where id = app_negocio()),
          s as (select v.id, coalesce((select t.fin - t.inicio from turno t where t.id = $6 and t.servicio_id = v.id), make_interval(mins => v.duracion_min)) as dura from servicio v where v.id = $1),
          tramo as (
            select h.recurso_id, d::date as d, (d::date + h.desde) at time zone n.zona as abre, (d::date + h.hasta) at time zone n.zona as cierra
            from n cross join generate_series($2::date::timestamp, (least($3::date, $2::date + 62) + 1)::timestamp, interval '1 day') d
            join horario h on h.dia = extract(dow from d)
            where $4::uuid[] is null or h.recurso_id = any($4)),
          abierto as (select recurso_id, range_agg(tstzrange(abre, cierra)) as cuando from tramo where cierra > abre group by recurso_id),
          -- Juntos y de una vez: mirarlos por cada horario repasa toda la historia, y tarda más cuanto más vieja es la agenda. Un turno dura hasta un día.
          ocupado as materialized (
            select t.recurso_id, range_agg(tstzrange(t.inicio, t.fin)) as cuando from turno t
            where ${OCUPA} and t.id is distinct from $6::uuid and t.inicio > ($2::date - 3)::timestamptz and t.inicio < (least($3::date, $2::date + 62) + 4)::timestamptz group by t.recurso_id)
     select i.inicio, i.inicio + s.dura as fin, r.id as recurso_id, r.nombre as recurso
     from n cross join s cross join tramo t
     join abierto a on a.recurso_id = t.recurso_id
     join recurso r on r.id = t.recurso_id and r.activo
     left join ocupado o on o.recurso_id = r.id
     cross join lateral generate_series(t.abre, t.cierra, make_interval(mins => n.paso)) as i(inicio)
     where t.d <= $3::date and t.d <= $2::date + 62 and i.inicio < t.cierra and a.cuando @> tstzrange(i.inicio, i.inicio + s.dura)
       and ($7::timestamptz is null or i.inicio = $7)
       and (not exists (select 1 from servicio_recurso x where x.servicio_id = s.id) or exists (select 1 from servicio_recurso x where x.servicio_id = s.id and x.recurso_id = r.id))
       and i.inicio >= now() + make_interval(mins => n.antes)
       and (o.cuando is null or not o.cuando && tstzrange(i.inicio, i.inicio + s.dura))
       and not exists (select 1 from bloqueo b where (b.recurso_id is null or b.recurso_id = r.id) and tstzrange(b.inicio, b.fin) && tstzrange(i.inicio, i.inicio + s.dura))
     group by i.inicio, s.dura, r.id, r.nombre
     order by i.inicio, lower(r.nombre), r.id limit $5`,
    [f.servicioId, f.desde, f.hasta, f.recursos ?? null, Math.min(Math.max(Math.trunc(f.limite ?? 500) || 0, 0), 2000), f.excepto ?? null, f.inicio ?? null],
  );
}
const huecosA = async (c: Ctx, inicio: Date, f: { servicioId: string; recursos: string[]; excepto?: string }) => {
  const [{ dia }] = await c.q<{ dia: string }>("select ($1::timestamptz at time zone zona)::date::text as dia from negocio where id = $2", [inicio, c.negocioId]);
  return buscarHuecos(c, { ...f, inicio, desde: dia, hasta: dia });
};

/**
 * Quiénes pueden atender el servicio (o el que se pidió, si puede). Quedan tomados hasta el final de la transacción, siempre en el mismo orden:
 * las reservas de una agenda pasan de a una, y la segunda ya ve lo que hizo la primera en vez de trabarse las dos.
 * `sale` es la agenda que deja un turno al moverse: también se toma, porque dos turnos que se cruzan se esperarían uno al otro.
 */
async function tomarAgendas(c: Ctx, servicioId: string | null, recursoId?: string, sale?: string): Promise<string[]> {
  const tomadas = await c.q<{ id: string; nombre: string; activo: boolean; lo_hace: boolean }>(
    `select r.id, r.nombre, r.activo, x.lo_hace from recurso r
     cross join lateral (select not exists (select 1 from servicio_recurso where servicio_id = $1) or exists (select 1 from servicio_recurso where servicio_id = $1 and recurso_id = r.id) as lo_hace) x
     where r.id = $2 or r.id = $3 or ($2::uuid is null and r.activo and x.lo_hace) order by r.id for no key update of r`, [servicioId, recursoId === undefined ? null : esUuid(recursoId) ? recursoId : NADIE, sale ?? null]);
  const rs = tomadas.filter((r) => (recursoId === undefined ? r.activo && r.lo_hace : r.id === recursoId));
  if (recursoId !== undefined) {
    if (!rs[0]) throw noEsta("La agenda");
    if (!rs[0].activo) throw new ErrorNegocio("turno_no_disponible", `${rs[0].nombre} está en pausa y no toma turnos. Elegí otra agenda.`);
    if (!rs[0].lo_hace) throw new ErrorNegocio("turno_no_disponible", `${rs[0].nombre} no hace ese servicio. Elegí otra agenda.`);
  }
  return rs.map((r) => r.id);
}
/**
 * Suelta los lugares que esperaban una seña y vencieron, si tapan ese rato. Al que otro tiene tomado no se lo espera: se trabarían entre sí.
 * El cobro sigue pendiente a propósito: la tarea programada le pregunta a Mercado Pago si se pagó antes de cerrarlo.
 */
const soltarVencidos = (c: Ctx, recursoId: string, inicio: Date, fin: Date) => c.q(
  `update turno set estado = 'cancelado', vence_en = null where id in (
     select id from turno where recurso_id = $1 and estado = 'retenido' and vence_en <= now() and tstzrange(inicio, fin) && tstzrange($2, $3) for update skip locked)`, [recursoId, inicio, fin]);
const TURNO = `select t.id, t.titulo, t.inicio, t.fin, t.estado, t.origen, t.recurso_id, r.nombre as recurso, t.contacto_id, k.nombre as contacto, t.servicio_id, t.vence_en,
    (select json_build_object('id', b.id, 'monto', b.monto, 'estado', b.estado, 'medio', b.medio, 'enlace', b.enlace, 'revisar', b.revisar) from cobro b where b.turno_id = t.id order by b.creado_en desc limit 1) as sena
  from turno t join recurso r on r.id = t.recurso_id join contacto k on k.id = t.contacto_id`;
export async function verTurno(c: Ctx, id: string): Promise<Turno> {
  const [t] = esUuid(id) ? await c.q<Turno>(`${TURNO} where t.id = $1`, [id]) : [];
  if (!t) throw noEsta("El turno");
  return t;
}
/** Lee el turno y lo deja tomado: si dos personas lo cambian a la vez, la segunda ve lo que hizo la primera. */
async function tomarTurno(c: Ctx, id: string): Promise<Turno> {
  if (esUuid(id)) await c.q("select 1 from turno where id = $1 for no key update", [id]);
  return verTurno(c, id);
}
/** Turnos que tocan el intervalo [desde, hasta). */
export const turnos = (c: Ctx, f: { desde: Date; hasta: Date; recursoId?: string; contactoId?: string }) => c.q<Turno>(
  `${TURNO} where t.inicio < $2 and t.fin > $1 and ($3::uuid is null or t.recurso_id = $3) and ($4::uuid is null or t.contacto_id = $4) order by t.inicio, t.id`, [f.desde, f.hasta, f.recursoId ?? null, f.contactoId ?? null]);
export const turnosDe = (c: Ctx, contactoId: string) => c.q<Turno>(`${TURNO} where t.contacto_id = $1 order by t.inicio desc limit 100`, [contactoId]);
/** Bloqueos y feriados que tocan el intervalo [desde, hasta). Sin `hasta`, todos los que siguen. */
export const bloqueos = (c: Ctx, f: { desde: Date; hasta?: Date }) => c.q<Bloqueo>(
  `select b.id, b.recurso_id, r.nombre as recurso, b.inicio, b.fin, b.motivo from bloqueo b left join recurso r on r.id = b.recurso_id
   where b.fin > $1 and ($2::timestamptz is null or b.inicio < $2) order by b.inicio, b.id limit 500`, [f.desde, f.hasta ?? null]);

const existeContacto = async (c: Ctx, id: string) => { if (!esUuid(id) || !(await c.q("select 1 from contacto where id = $1", [id])).length) throw noEsta("El contacto"); };

/**
 * Reserva un horario. Sin `aunqueNoEsteLibre`, tiene que ser uno de los huecos que da la agenda. Con eso, una persona puede salirse del horario,
 * la anticipación y los bloqueos, pero nunca encimar dos turnos ni usar una agenda en pausa o que no hace ese servicio.
 * Dos reservas del mismo horario al mismo tiempo: una entra y la otra recibe "turno_no_disponible" o "turno_ocupado".
 * `esperaMin`: el turno queda retenido esos minutos, y nunca más allá de cuando empieza (ver cobros.ts).
 */
export async function reservar(c: Ctx, d: { servicioId: string; contactoId: string; inicio: Date; recursoId?: string; origen: Autor; aunqueNoEsteLibre?: boolean; esperaMin?: number }): Promise<Turno> {
  const inicio = enPunto(d.inicio);
  if (d.esperaMin && inicio.getTime() <= Date.now()) throw invalido("Ese horario ya pasó: no se puede esperar la seña.");
  const s = (await servicios(c)).find((x) => x.id === d.servicioId);
  if (!s) throw noEsta("El servicio");
  await existeContacto(c, d.contactoId);
  const pueden = await tomarAgendas(c, s.id, d.recursoId);
  let recursoId: string | undefined;
  if (d.aunqueNoEsteLibre) {
    // Entre varias agendas, primero una que no tenga nada a esa hora.
    recursoId = (await c.q<{ id: string }>(
      `select r.id from recurso r cross join (select tstzrange($2, $2::timestamptz + make_interval(mins => $3)) as rato) x where r.id = any($1)
       order by exists (select 1 from turno t where t.recurso_id = r.id and ${OCUPA} and tstzrange(t.inicio, t.fin) && x.rato),
                exists (select 1 from bloqueo b where (b.recurso_id is null or b.recurso_id = r.id) and tstzrange(b.inicio, b.fin) && x.rato), lower(r.nombre), r.id limit 1`, [pueden, inicio, s.duracion_min]))[0]?.id;
    if (!recursoId) throw noEsta("La agenda");
  } else {
    recursoId = (await huecosA(c, inicio, { servicioId: s.id, recursos: pueden }))[0]?.recurso_id;
    if (!recursoId) throw new ErrorNegocio("turno_no_disponible", "Ese horario no está disponible. Elegí otro.");
  }
  await soltarVencidos(c, recursoId, inicio, new Date(inicio.getTime() + s.duracion_min * 60_000));
  const [t] = await c.intentar(() => c.q<{ id: string }>(
    `insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin, origen, estado, vence_en)
     values ($1, $2, $3, $4, $5, $6, $6::timestamptz + make_interval(mins => $7), $8, case when $9::int is null then 'reservado' else 'retenido' end, case when $9::int is not null then least(now() + make_interval(mins => $9::int), $6::timestamptz) end) returning id`,
    [c.negocioId, recursoId, d.contactoId, s.id, s.nombre, inicio, s.duracion_min, d.origen, d.esperaMin ?? null]));
  return verTurno(c, t.id);
}

/** Mueve un turno conservando lo que dura y su seña, paga o por pagar. Sin `recursoId` se queda en su agenda si puede; si no, pasa a otra que esté libre. */
export async function reprogramar(c: Ctx, id: string, inicio: Date, o: { recursoId?: string; aunqueNoEsteLibre?: boolean } = {}): Promise<Turno> {
  const nuevo = enPunto(inicio);
  const t = await tomarTurno(c, id);
  if (t.estado === "retenido" && t.vence_en! <= new Date()) throw new ErrorNegocio("turno_cerrado", "Se terminó el tiempo para pagar la seña: ese lugar ya no está guardado.");
  if (t.estado !== "reservado" && t.estado !== "retenido") throw new ErrorNegocio("turno_cerrado", "Ese turno ya no está reservado: puede que alguien lo haya cambiado recién. Cerrá la ventana y fijate en la agenda.");
  let recursoId = o.recursoId ?? t.recurso_id;
  if (o.aunqueNoEsteLibre) {
    await tomarAgendas(c, t.servicio_id, recursoId, t.recurso_id);
  } else {
    if (!t.servicio_id) throw new ErrorNegocio("turno_no_disponible", "Ese turno no tiene servicio: reprogramalo desde la agenda.");
    const libres = await huecosA(c, nuevo, { servicioId: t.servicio_id, recursos: await tomarAgendas(c, t.servicio_id, o.recursoId, t.recurso_id), excepto: id });
    const h = libres.find((x) => x.recurso_id === t.recurso_id) ?? libres[0];
    if (!h) throw new ErrorNegocio("turno_no_disponible", "Ese horario no está disponible. Elegí otro.");
    recursoId = h.recurso_id;
  }
  await soltarVencidos(c, recursoId, nuevo, new Date(nuevo.getTime() + t.fin.getTime() - t.inicio.getTime()));
  await c.intentar(() => c.q("update turno set fin = $2::timestamptz + (fin - inicio), inicio = $2, recurso_id = $3, vence_en = case when estado = 'retenido' then least(vence_en, $2) end where id = $1", [id, nuevo, recursoId]));
  return verTurno(c, id);
}
/** Cómo estaba el turno para quien decidió cambiarlo. */
export interface Visto { estado: Turno["estado"]; sena?: { estado: string } | null }
/**
 * Si había una seña sin pagar, queda anulada: el que pasa un retenido a otro estado decide no esperarla. La que ya se pagó no se toca.
 * Con `visto`, si cambió desde que lo miró no se toca: soltar un lugar que justo se pagó deja sin turno a alguien al que se le dijo que lo tenía.
 */
export async function cambiarEstadoTurno(c: Ctx, id: string, estado: Turno["estado"], visto?: Visto): Promise<Turno> {
  if (!["reservado", "cumplido", "ausente", "cancelado"].includes(estado)) throw invalido("Ese estado no se pone a mano.");
  const t = await tomarTurno(c, id);
  if (t.estado === estado) return t;
  if (visto && (visto.estado !== t.estado || visto.sena?.estado !== t.sena?.estado))
    throw new ErrorNegocio("cambio_recien", t.sena?.estado === "pagado" && visto.sena?.estado !== "pagado" ? "No se cambió: recién entró la seña de ese turno. Miralo de nuevo." : "No se cambió: ese turno cambió hace un momento. Miralo de nuevo.");
  // Un cancelado que vuelve a ocupar su lugar compite con las reservas de esa agenda.
  if (t.estado === "cancelado") {
    await c.q("select 1 from recurso where id = $1 for no key update", [t.recurso_id]);
    await soltarVencidos(c, t.recurso_id, t.inicio, t.fin);
  }
  await c.intentar(() => c.q("update turno set estado = $2, vence_en = null where id = $1", [id, estado]));
  await c.q("update cobro set estado = 'anulado' where turno_id = $1 and estado = 'pendiente'", [id]);
  return verTurno(c, id);
}

/** Primero lo pendiente, por fecha; después lo hecho, de lo último a lo más viejo. */
export const tareas = (c: Ctx, f: { contactoId?: string; conHechas?: boolean } = {}) => c.q<Tarea>(
  `select t.id, t.texto, t.vence_en, t.hecha_en, t.origen, t.contacto_id, k.nombre as contacto from tarea t left join contacto k on k.id = t.contacto_id
   where ($1::uuid is null or t.contacto_id = $1) and ($2 or t.hecha_en is null) order by t.hecha_en desc nulls first, t.vence_en, t.id limit 500`, [f.contactoId ?? null, f.conHechas ?? false]);
export async function crearTarea(c: Ctx, d: { texto: string; vence: Date; contactoId?: string | null; origen: Tarea["origen"] }): Promise<string> {
  const t = d.texto.trim().slice(0, 1000);
  if (!t || Number.isNaN(d.vence.getTime())) throw invalido("La tarea necesita un texto y una fecha.");
  if (d.contactoId) await existeContacto(c, d.contactoId);
  const [x] = await c.intentar(() => c.q<{ id: string }>("insert into tarea (negocio_id, contacto_id, texto, vence_en, origen) values ($1, $2, $3, $4, $5) returning id", [c.negocioId, d.contactoId || null, t, d.vence, d.origen]));
  return x.id;
}
export async function marcarTarea(c: Ctx, id: string, hecha: boolean): Promise<void> {
  if (!esUuid(id) || !(await c.q("update tarea set hecha_en = case when $2 then coalesce(hecha_en, now()) end where id = $1 returning id", [id, hecha])).length) throw noEsta("La tarea");
}

// Ajustes de la agenda. El equipo usa la agenda pero no la configura, tampoco pidiéndoselo al agente.
function soloQuienAdministra(c: Ctx) {
  if (c.rol === "equipo") throw new ErrorNegocio("sin_permiso", "Eso lo cambia quien administra el negocio.");
}
const unNombre = (n: string) => { const x = n.trim().slice(0, 80); if (!x) throw invalido("Falta el nombre."); return x; };
/** Dos con el mismo nombre no se distinguen ni en la pantalla ni para el agente. */
async function sinRepetir(c: Ctx, tabla: "servicio" | "recurso", nombre: string, id?: string) {
  if ((await c.q(`select 1 from ${tabla} where lower(nombre) = lower($1) and id is distinct from $2`, [nombre, id ?? null])).length)
    throw new ErrorNegocio("nombre_repetido", `Ya ${tabla === "servicio" ? "hay un servicio" : "atiende alguien"} con ese nombre. Si está en pausa, tocá Reactivar.`);
}

/** Crea un servicio, o cambia el de `id`. Los turnos ya sacados siguen como estaban. Sin `recursos` lo hace cualquiera; sin `sena`, la seña queda como estaba. */
export async function guardarServicio(c: Ctx, d: { id?: string; nombre: string; duracionMin: number; precio: number | null; sena?: number | null; detalle: string; recursos: string[] }): Promise<string> {
  soloQuienAdministra(c);
  const nombre = unNombre(d.nombre), detalle = d.detalle.trim().slice(0, 1000);
  if (!Number.isInteger(d.duracionMin) || d.duracionMin < 5 || d.duracionMin > 1440) throw invalido("La duración va en minutos, de 5 a 1440.");
  if (d.precio !== null && !(d.precio >= 0 && d.precio < 1e12)) throw invalido("El precio no parece válido.");
  if (d.id !== undefined && !esUuid(d.id)) throw noEsta("El servicio");
  const sena = d.sena !== undefined ? d.sena : d.id ? (await c.q<{ sena: number | null }>("select sena from servicio where id = $1", [d.id]))[0]?.sena ?? null : null;
  if (sena !== null && !(sena > 0 && sena < 1e9)) throw invalido("La seña no parece válida.");
  if (sena !== null && d.precio !== null && sena > d.precio) throw invalido("La seña no puede ser más que el precio.");
  const quienes = [...new Set(d.recursos)];
  if (quienes.some((r) => !esUuid(r)) || (await c.q("select 1 from recurso where id = any($1)", [quienes])).length !== quienes.length) throw noEsta("Quien atiende");
  await sinRepetir(c, "servicio", nombre, d.id);
  const [s] = d.id
    ? await c.q<{ id: string }>("update servicio set nombre = $2, duracion_min = $3, precio = $4, detalle = $5, sena = $6 where id = $1 returning id", [d.id, nombre, d.duracionMin, d.precio, detalle, sena])
    : await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min, precio, detalle, sena) values ($1, $2, $3, $4, $5, $6) returning id", [c.negocioId, nombre, d.duracionMin, d.precio, detalle, sena]);
  if (!s) throw noEsta("El servicio");
  await c.q("delete from servicio_recurso where servicio_id = $1", [s.id]);
  await c.q("insert into servicio_recurso (negocio_id, servicio_id, recurso_id) select $1, $2, unnest($3::uuid[])", [c.negocioId, s.id, quienes]);
  return s.id;
}
export async function guardarRecurso(c: Ctx, d: { id?: string; nombre: string }): Promise<string> {
  soloQuienAdministra(c);
  const nombre = unNombre(d.nombre);
  if (d.id !== undefined && !esUuid(d.id)) throw noEsta("Quien atiende");
  await sinRepetir(c, "recurso", nombre, d.id);
  const [r] = d.id
    ? await c.q<{ id: string }>("update recurso set nombre = $2 where id = $1 returning id", [d.id, nombre])
    : await c.q<{ id: string }>("insert into recurso (negocio_id, nombre) values ($1, $2) returning id", [c.negocioId, nombre]);
  if (!r) throw noEsta("Quien atiende");
  return r.id;
}
/** Pausar no toca los turnos que ya están: devuelve cuántos reservados quedan por venir. */
export async function pausar(c: Ctx, que: "servicio" | "recurso", id: string, activo: boolean): Promise<number> {
  soloQuienAdministra(c);
  if (!esUuid(id) || !(await c.q(`update ${que} set activo = $2 where id = $1 returning id`, [id, activo])).length) throw noEsta(que === "servicio" ? "El servicio" : "Quien atiende");
  return (await c.q<{ n: number }>(`select count(*) as n from turno where ${que}_id = $1 and estado in ('reservado', 'retenido') and inicio > now()`, [id]))[0].n;
}
/** Reemplaza toda la semana de una agenda. */
export async function guardarHorarios(c: Ctx, recursoId: string, semana: (Tramo & { dia: number })[]): Promise<void> {
  soloQuienAdministra(c);
  if (semana.some((t) => !Number.isInteger(t.dia) || t.dia < 0 || t.dia > 6)) throw invalido("Ese día de la semana no existe.");
  for (const [dia, nombre] of DIAS.entries()) {
    const mal = revisarTramos(semana.filter((t) => t.dia === dia));
    if (mal) throw invalido(`${nombre}: ${mal}`);
  }
  if (!esUuid(recursoId) || !(await c.q("select 1 from recurso where id = $1 for no key update", [recursoId])).length) throw noEsta("Quien atiende");
  await c.q("delete from horario where recurso_id = $1", [recursoId]);
  await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, $2, * from unnest($3::smallint[], $4::time[], $5::time[])",
    [c.negocioId, recursoId, semana.map((t) => t.dia), semana.map((t) => t.desde), semana.map((t) => cierre(t.hasta))]);
}
/** Un bloqueo no cancela los turnos que ya estaban: devuelve cuántos quedaron adentro. */
export async function crearBloqueo(c: Ctx, d: { recursoId?: string | null; inicio: Date; fin: Date; motivo: string }): Promise<{ id: string; turnos: number }> {
  soloQuienAdministra(c);
  const largo = d.fin.getTime() - d.inicio.getTime();
  if (Number.isNaN(largo)) throw invalido("Completá las fechas.");
  if (largo <= 0) throw invalido("Tiene que terminar después de empezar.");
  if (largo > 366 * 864e5) throw invalido("Un bloqueo puede durar hasta un año. Si es para siempre, pausá la agenda.");
  if (d.recursoId && (!esUuid(d.recursoId) || !(await c.q("select 1 from recurso where id = $1", [d.recursoId])).length)) throw noEsta("Quien atiende");
  const [b] = await c.intentar(() => c.q<{ id: string }>("insert into bloqueo (negocio_id, recurso_id, inicio, fin, motivo) values ($1, $2, $3, $4, $5) returning id", [c.negocioId, d.recursoId || null, d.inicio, d.fin, d.motivo.trim().slice(0, 120)]));
  const [{ n }] = await c.q<{ n: number }>("select count(*) as n from turno where estado in ('reservado', 'retenido') and inicio < $2 and fin > $1 and ($3::uuid is null or recurso_id = $3)", [d.inicio, d.fin, d.recursoId || null]);
  return { id: b.id, turnos: n };
}
export async function quitarBloqueo(c: Ctx, id: string): Promise<void> {
  soloQuienAdministra(c);
  if (!esUuid(id) || !(await c.q("delete from bloqueo where id = $1 returning id", [id])).length) throw noEsta("El bloqueo");
}
/** Cada cuántos minutos se ofrece un turno y con cuánta anticipación mínima. */
export async function guardarRitmo(c: Ctx, d: { paso: number; anticipacion: number }): Promise<void> {
  soloQuienAdministra(c);
  if (!Number.isInteger(d.paso) || d.paso < 5 || d.paso > 240) throw invalido("Los turnos se ofrecen cada 5 a 240 minutos.");
  if (!Number.isInteger(d.anticipacion) || d.anticipacion < 0 || d.anticipacion > 43200) throw invalido("La anticipación puede ser de hasta 30 días.");
  await c.q("update negocio set paso_turnos_min = $2, anticipacion_min = $3 where id = $1", [c.negocioId, d.paso, d.anticipacion]);
}
