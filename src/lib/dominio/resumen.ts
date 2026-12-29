import "server-only";
import type { Ctx } from "../base";
import { deLocal, local, plata } from "../fechas";
import { administra } from "./acciones";

/** Turnos y cuánto valen. `plata` es null para el equipo. `sinPrecio`: los que no se pudieron sumar. */
export interface Turnos { n: number; plata: number | null; sinPrecio: number }
/** Una semana contada. Null: de eso no hay datos, que no es lo mismo que cero. */
export interface Conteo {
  nuevas: number | null;
  /** Null también si no hay horarios cargados: no se sabe cuándo está cerrado. */
  fuera: number | null;
  charlas: { solas: number; conAyuda: number } | null;
  reservas: (Turnos & { cancelados: number; esperanSena: number }) | null;
  agenda: { vinieron: Turnos; faltaron: Turnos; sinMarcar: number } | null;
  /** Null además para el equipo. */
  senas: { n: number; plata: number } | null;
}
export interface Resumen {
  /** La semana todavía no terminó: cuenta hasta ahora, y la anterior hasta la misma altura. */
  enCurso: boolean;
  /** Las que hoy esperan a una persona, sean de la semana que sean. */
  esperando: number;
  semana: Conteo; anterior: Conteo;
  /** Desde cuándo hay datos de cada cosa. Null: todavía no hay. */
  desde: Record<keyof Conteo, Date | null>;
  tiene: { whatsapp: boolean; horarios: boolean; servicios: boolean; agente: boolean; cobros: boolean };
}

const VACIO: Conteo = { nuevas: null, fuera: null, charlas: null, reservas: null, agenda: null, senas: null };
const salio = "m.estado in ('enviado', 'entregado', 'leido')";

/** Lo que pasó entre dos momentos, sin decidir si había datos. */
async function contar(c: Ctx, desde: Date, hasta: Date): Promise<Required<{ [K in keyof Conteo]: NonNullable<Conteo[K]> }>> {
  const [m] = await c.q<{ nuevas: number; fuera: number; solas: number; con_ayuda: number }>(
    `with respuesta as (
       select m.conversacion_id, v.contacto_id, m.creado_en as en, m.creado_en at time zone n.zona as hora
       from mensaje m join conversacion v on v.id = m.conversacion_id join negocio n on n.id = m.negocio_id
       where m.autor = 'agente' and ${salio} and m.creado_en >= greatest($1::timestamptz, historia_desde()) and m.creado_en < $2),
     cerrado as (
       select en - lag(en) over (partition by conversacion_id order by en) as pausa from respuesta p
       -- "Te contesta una persona" sale en el mismo momento en que frena: eso no es contestar la consulta.
       where not exists (select 1 from evento e where e.tipo = 'freno' and e.contacto_id = p.contacto_id and e.en between p.en - interval '30 seconds' and p.en)
         and not exists (select 1 from horario h join recurso r on r.id = h.recurso_id and r.activo
           where h.dia = extract(dow from p.hora) and p.hora::time >= h.desde and p.hora::time < h.hasta
             and not exists (select 1 from bloqueo b where (b.recurso_id is null or b.recurso_id = r.id) and b.inicio <= p.en and b.fin > p.en))),
     charla as (
       select exists (select 1 from evento e where e.tipo = 'freno' and e.contacto_id = p.contacto_id and e.en >= $1 and e.en < $2)
           or exists (select 1 from mensaje x where x.conversacion_id = p.conversacion_id and x.autor = 'persona' and x.creado_en >= $1 and x.creado_en < $2) as ayuda
       from (select distinct conversacion_id, contacto_id from respuesta) p)
     select (select count(*) from (select min(m.creado_en) as primero from mensaje m where m.autor = 'cliente' and m.tipo <> 'reaccion' group by m.conversacion_id) x where primero >= $1 and primero < $2) as nuevas,
       (select count(*) from cerrado where pausa is null or pausa > interval '8 hours') as fuera,
       (select count(*) from charla where not ayuda) as solas, (select count(*) from charla where ayuda) as con_ayuda`, [desde, hasta]);
  const suma = (nombre: string, si: string) => `count(*) filter (where ${si})::int as ${nombre}, coalesce(sum(precio) filter (where ${si}), 0) as ${nombre}_plata, count(*) filter (where ${si} and precio is null)::int as ${nombre}_sin`;
  const [t] = await c.q<Record<string, number>>(
    `select ${suma("reservas", "agente and estado in ('reservado', 'cumplido', 'ausente')")}, ${suma("vinieron", "suyo and estado = 'cumplido'")}, ${suma("faltaron", "suyo and estado = 'ausente'")},
       count(*) filter (where agente and estado = 'cancelado') as cancelados, count(*) filter (where agente and estado = 'retenido') as esperan, count(*) filter (where suyo and estado = 'reservado' and fin < now()) as sin_marcar
     from (select t.estado, t.fin, coalesce(t.precio, s.precio) as precio, t.origen = 'atencion' and t.creado_en >= $1 and t.creado_en < $2 as agente, t.inicio >= $1 and t.inicio < $2 as suyo
           from turno t left join servicio s on s.id = t.servicio_id where (t.inicio >= $1 and t.inicio < $2) or (t.creado_en >= $1 and t.creado_en < $2)) x`, [desde, hasta]);
  const [s] = await c.q<{ n: number; plata: number }>("select count(*) as n, coalesce(sum(monto), 0) as plata from cobro where estado = 'pagado' and pagado_en >= $1 and pagado_en < $2", [desde, hasta]);
  const conPlata = administra(c.rol), turnos = (k: string): Turnos => ({ n: t[k], plata: conPlata ? t[`${k}_plata`] : null, sinPrecio: conPlata ? t[`${k}_sin`] : 0 });
  return {
    nuevas: m.nuevas, fuera: m.fuera, charlas: { solas: m.solas, conAyuda: m.con_ayuda },
    reservas: { ...turnos("reservas"), cancelados: t.cancelados, esperanSena: t.esperan },
    agenda: { vinieron: turnos("vinieron"), faltaron: turnos("faltaron"), sinMarcar: t.sin_marcar },
    senas: s,
  };
}

/** `lunes` es "AAAA-MM-DD" en la zona del negocio. */
export async function resumen(c: Ctx, lunes: string, zona: string, ahora = new Date()): Promise<Resumen> {
  const corrido = (d: string, dias: number) => deLocal(`${new Date(Date.parse(`${d.slice(0, 10)}T12:00:00Z`) + dias * 864e5).toISOString().slice(0, 10)}T${d.slice(11) || "00:00"}`, zona);
  const inicio = corrido(lunes, 0), fin = corrido(lunes, 7), enCurso = ahora < fin, hasta = enCurso ? ahora : fin;
  const antes = { desde: corrido(lunes, -7), hasta: enCurso ? corrido(local(ahora, zona), -7) : inicio };
  const [e] = await c.q<{ mensajes: Date | null; agente: Date | null; historia: Date; agenda: Date | null; senas: Date | null; whatsapp: boolean; horarios: boolean; servicios: boolean; activo: boolean; cobros: boolean; esperando: number }>(
    `select (select min(creado_en) from mensaje where autor = 'cliente') as mensajes, (select min(m.creado_en) from mensaje m where m.autor = 'agente' and ${salio}) as agente, historia_desde() as historia,
       (select min(least(creado_en, inicio)) from turno) as agenda, (select min(creado_en) from (select creado_en from cuenta_cobro union all select creado_en from cobro) x) as senas,
       exists (select 1 from canal where activo) as whatsapp, exists (select 1 from horario h join recurso r on r.id = h.recurso_id where r.activo) as horarios, exists (select 1 from servicio where activo) as servicios,
       exists (select 1 from cuenta_cobro) as cobros, n.agente_activo as activo, (select count(*) from conversacion v where espera_persona(v, n.agente_activo)) as esperando
     from negocio n where n.id = $1`, [c.negocioId]);
  // Quién hizo qué se empezó a anotar después que los mensajes: antes de eso no se sabe cuándo frenó el agente.
  const conHistoria = e.agente && new Date(Math.max(+e.agente, +e.historia));
  const desde = { nuevas: e.mensajes, fuera: e.horarios ? conHistoria : null, charlas: conHistoria, reservas: e.agente, agenda: e.agenda, senas: administra(c.rol) ? e.senas : null };
  const soloLoQueConsta = (x: Conteo, vale: (d: Date) => boolean): Conteo =>
    ({ ...VACIO, ...Object.fromEntries(Object.entries(x).filter(([k]) => { const d = desde[k as keyof Conteo]; return d && vale(d); })) });
  return {
    enCurso, esperando: e.esperando, desde,
    semana: soloLoQueConsta(await contar(c, inicio, hasta), (d) => d < hasta),
    // Una semana contada a medias no sirve para comparar.
    anterior: soloLoQueConsta(await contar(c, antes.desde, antes.hasta), (d) => d <= antes.desde),
    tiene: { whatsapp: e.whatsapp, horarios: e.horarios, servicios: e.servicios, agente: e.activo, cobros: e.cobros },
  };
}

const num = (n: number) => new Intl.NumberFormat("es-AR").format(n);
/** "1 turno", "1.200 turnos". */
export const cuantos = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

/** Texto corto para pegar en WhatsApp, con lo más importante primero. Lo que dio cero o no se sabe no se nombra. Null si no hay nada para contar. */
export function paraMandar(r: Resumen, negocio: string, semana: string): string | null {
  const { nuevas, fuera, charlas, reservas, agenda, senas } = r.semana;
  const valen = (t: Turnos) => (t.plata ? `, por ${plata(t.plata)}${t.sinPrecio ? ` (${num(t.sinPrecio)} sin precio cargado)` : ""}` : "");
  const lineas = [
    reservas?.n && `El agente reservó ${cuantos(reservas.n, "turno", "turnos")}${valen(reservas)}.`,
    senas?.n && `Se ${senas.n === 1 ? "cobró" : "cobraron"} ${cuantos(senas.n, "seña", "señas")}: ${plata(senas.plata)}.`,
    fuera && `Con el negocio cerrado, el agente contestó ${cuantos(fuera, "consulta", "consultas")}.`,
    nuevas && `${nuevas === 1 ? "Escribió 1 persona nueva" : `Escribieron ${num(nuevas)} personas nuevas`}.`,
    charlas?.solas && `El agente llevó ${cuantos(charlas.solas, "charla", "charlas")} sin que hiciera falta una persona.`,
    agenda?.vinieron.n && `Vinieron a ${cuantos(agenda.vinieron.n, "turno", "turnos")}${valen(agenda.vinieron)}.`,
    agenda?.faltaron.n && `Faltaron a ${cuantos(agenda.faltaron.n, "turno", "turnos")}${valen(agenda.faltaron)}.`,
  ].filter(Boolean);
  if (!lineas.length) return null;
  if (r.enCurso && r.esperando) lineas.push(`Ahora ${r.esperando === 1 ? "hay 1 charla esperando" : `hay ${num(r.esperando)} charlas esperando`} que alguien la${r.esperando === 1 ? "" : "s"} conteste.`);
  return `*${negocio}*, semana del ${semana}${r.enCurso ? " (hasta hoy)" : ""}\n\n${lineas.join("\n")}`;
}
