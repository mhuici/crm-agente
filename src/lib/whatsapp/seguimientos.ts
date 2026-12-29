import "server-only";
import { conSistema, type Ctx } from "../base";
import { crearTarea } from "../dominio/agenda";
import { ErrorNegocio } from "../errores";
import { abrirCanal, canalActual } from "./canal";
import { ABIERTA, charlaDe, despachar, guardarSaliente, primerNombre } from "./enviar";
import { completar, elegir, ErrorMeta, plantillas, type Plantilla } from "./meta";

const TOPE = 50; // por negocio y por corrida: activar un seguimiento en una etapa llena no manda todo junto
interface Candidato { seguimiento_id: string; contacto_id: string; etapa_id: string; etapa_desde: string; accion: "tarea" | "mensaje"; texto: string; plantilla: string | null }

/**
 * Los "si pasan N días en tal etapa". Cada uno se hace una sola vez por paso por la etapa. Los mensajes salen de 9 a 20, y no en medio
 * de una charla. El que no se puede mandar queda como tarea, con el porqué.
 */
export async function seguir(negocioId: string, hasta = Infinity): Promise<number> {
  const { candidatos, canal } = await conSistema(negocioId, async (c) => ({
    canal: await canalActual(c),
    candidatos: await c.q<Candidato>(
      `select s.id as seguimiento_id, s.accion, s.texto, s.plantilla, k.id as contacto_id, k.etapa_id, k.etapa_desde::text
       from seguimiento s join negocio n on n.id = s.negocio_id join contacto k on k.etapa_id = s.etapa_id left join conversacion v on v.contacto_id = k.id
       where s.activo and k.etapa_desde <= now() - make_interval(days => s.dias)
         and not exists (select 1 from seguimiento_hecho h where h.seguimiento_id = s.id and h.contacto_id = k.id and h.etapa_desde = k.etapa_desde)
         and (s.accion = 'tarea' or (extract(hour from now() at time zone n.zona) between 9 and 19 and (v.id is null or (v.responder_desde is null and coalesce(v.ultimo_en, '-infinity') < now() - interval '3 hours'))))
       order by k.etapa_desde, s.dias, s.id limit $1`, [TOPE]),
  }));
  let disponibles: Plantilla[] = [], sinPlantillas = "";
  if (canal && candidatos.some((x) => x.accion === "mensaje" && x.plantilla)) {
    try { disponibles = await plantillas(abrirCanal(canal)); } catch (e) {
      if (!(e instanceof ErrorNegocio)) throw e;
      // Meta caída: se prueba en la próxima. Con la clave vencida no: queda la tarea.
      if (e instanceof ErrorMeta && (!e.seguro || e.reintentable)) return hacerTodos(negocioId, candidatos.filter((x) => x.accion === "tarea" || !x.plantilla), hasta, [], "");
      sinPlantillas = e.message;
    }
  }
  return hacerTodos(negocioId, candidatos, hasta, disponibles, sinPlantillas);
}

async function hacerTodos(negocioId: string, xs: Candidato[], hasta: number, ps: Plantilla[], sinPlantillas: string): Promise<number> {
  let hechos = 0;
  for (const x of xs) {
    if (Date.now() > hasta) break;
    const r = await conSistema(negocioId, (c) => hacerUno(c, x, ps, sinPlantillas));
    if (!r) continue;
    hechos++;
    if (r.mensajeId) {
      const s = await despachar(negocioId, r.mensajeId, r.plantilla && { plantilla: r.plantilla, nombre: r.nombre });
      if (s.estado !== "enviado") await conSistema(negocioId, (c) => enTarea(c, x.contacto_id, r.texto, s.error));
    }
  }
  return hechos;
}

const enTarea = (c: Ctx, contactoId: string, texto: string, porque?: string) => crearTarea(c, { contactoId, origen: "seguimiento", vence: new Date(), texto: porque ? `Escribirle: "${texto.slice(0, 700)}". No salió solo: ${porque}` : texto });

interface Hecho { texto: string; nombre: string; mensajeId?: string | null; plantilla?: Plantilla }
async function hacerUno(c: Ctx, x: Candidato, ps: Plantilla[], sinPlantillas: string): Promise<Hecho | null> {
  // Pudo moverse de etapa, o hacerlo otra corrida, mientras tanto.
  const [k] = await c.q<{ nombre: string; acepta_mensajes: boolean; alcanzable: boolean; frenada: boolean; abierta: boolean }>(
    `select k.nombre, k.acepta_mensajes, coalesce(k.telefono, v.wa_numero, v.wa_usuario) is not null as alcanzable, coalesce(v.atiende = 'persona' and v.motivo_persona is not null, false) as frenada, coalesce(${ABIERTA}, false) as abierta
     from contacto k left join conversacion v on v.contacto_id = k.id where k.id = $1 and k.etapa_id = $2 and k.etapa_desde = $3::timestamptz for update of k`, [x.contacto_id, x.etapa_id, x.etapa_desde]);
  if (!k || !(await c.q("insert into seguimiento_hecho (negocio_id, seguimiento_id, contacto_id, etapa_desde) values ($1, $2, $3, $4::timestamptz) on conflict do nothing returning 1", [c.negocioId, x.seguimiento_id, x.contacto_id, x.etapa_desde])).length) return null;
  const nombre = primerNombre(k.nombre), texto = x.texto.replaceAll("{nombre}", () => nombre);
  const tarea = async (porque?: string) => { await enTarea(c, x.contacto_id, texto, porque); return { texto, nombre }; };
  if (x.accion === "tarea") return tarea();
  if (!k.acepta_mensajes) return tarea("pidió no recibir mensajes automáticos.");
  if (!(await canalActual(c))) return tarea("no hay un número de WhatsApp conectado.");
  if (k.frenada) return tarea("la charla está esperando a una persona.");
  if (!k.alcanzable) return tarea("no tiene teléfono cargado.");
  const guardar = async (tipo: string, t: string) => guardarSaliente(c, { conversacionId: (await charlaDe(c, x.contacto_id)).id, autor: "sistema", tipo, texto: t });
  if (k.abierta) return { texto, nombre, mensajeId: await guardar("texto", texto) };
  const p = x.plantilla ? elegir(ps, x.plantilla) : undefined;
  if (!p?.usable) return tarea(!x.plantilla ? "pasaron más de 24 horas de su último mensaje y este seguimiento no tiene una plantilla." : sinPlantillas || (p ? "la plantilla necesita datos que el CRM no sabe completar." : `la plantilla "${x.plantilla}" no está aprobada.`));
  return { texto, nombre, plantilla: p, mensajeId: await guardar("plantilla", completar(p, nombre)) };
}
