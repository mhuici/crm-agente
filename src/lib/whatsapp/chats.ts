import "server-only";
import type { Ctx } from "../base";
import { BUSCA, buscado } from "../dominio/contactos";
import { noEsta } from "../errores";
import { ABIERTA, pasarAPersona } from "./enviar";
import type { Adjunto } from "./tipos";

export interface Charla {
  contacto_id: string; nombre: string; atiende: "agente" | "persona"; motivo_persona: string | null; sin_leer: number; ultimo_en: Date;
  texto: string | null; autor: Mensaje["autor"] | null;
}
export interface Mensaje {
  id: string; autor: "cliente" | "agente" | "persona" | "sistema"; usuario_id: string | null; tipo: string; texto: string;
  estado: "recibido" | "pendiente" | "enviado" | "entregado" | "leido" | "fallido"; error: string | null; creado_en: Date; adjunto: Adjunto | null;
}
export interface CharlaAbierta {
  id: string | null; contacto_id: string; nombre: string; telefono: string | null; acepta_mensajes: boolean; atiende: "agente" | "persona"; motivo_persona: string | null;
  sin_leer: number; abierta: boolean; contestando: boolean; mensajes: Mensaje[];
}
export const LISTA = 200, HILO = 200;

/** Primero las que esperan a una persona; después, por el último mensaje. Con `texto`, solo las de quien se llame así o tenga ese teléfono. */
export const charlas = (c: Ctx, texto?: string) => c.q<Charla>(
  `select v.contacto_id, k.nombre, v.atiende, v.motivo_persona, v.sin_leer, v.ultimo_en, left(m.texto, 120) as texto, m.autor
   from conversacion v join contacto k on k.id = v.contacto_id
   left join lateral (select texto, autor from mensaje where conversacion_id = v.id order by creado_en desc, id limit 1) m on true
   where ${BUSCA} order by (v.atiende = 'persona' and v.motivo_persona is not null) desc, v.ultimo_en desc, v.id limit $3`, [...buscado(texto), LISTA]);

/** La charla de un contacto, aunque todavía no haya mensajes. Null si el contacto no está. */
export async function verCharla(c: Ctx, contactoId: string): Promise<CharlaAbierta | null> {
  const [v] = await c.q<Omit<CharlaAbierta, "mensajes">>(
    `select v.id, k.id as contacto_id, k.nombre, k.telefono, k.acepta_mensajes, coalesce(v.atiende, 'agente') as atiende, v.motivo_persona, coalesce(v.sin_leer, 0) as sin_leer,
       coalesce(${ABIERTA}, false) as abierta, v.responder_desde is not null as contestando
     from contacto k left join conversacion v on v.contacto_id = k.id where k.id = $1`, [contactoId]);
  if (!v) return null;
  const mensajes = v.id ? await c.q<Mensaje>("select id, autor, usuario_id, tipo, texto, estado, error, creado_en, adjunto from mensaje where conversacion_id = $1 order by creado_en desc, id desc limit $2", [v.id, HILO]) : [];
  return { ...v, mensajes: mensajes.reverse() };
}

export const marcarLeida = (c: Ctx, contactoId: string) => c.q("update conversacion set sin_leer = 0 where contacto_id = $1 and sin_leer > 0", [contactoId]);

async function trabar(c: Ctx, contactoId: string): Promise<string> {
  const [v] = await c.q<{ id: string }>("select id from conversacion where contacto_id = $1 for update", [contactoId]);
  if (!v) throw noEsta("La charla");
  return v.id;
}
export async function atenderYo(c: Ctx, contactoId: string): Promise<void> { await pasarAPersona(c, await trabar(c, contactoId), null); }

/** Vuelve a contestar el agente. Si el último mensaje es del cliente, lo contesta ahora: `contestar` dice si hay que lanzarlo. */
export async function devolver(c: Ctx, contactoId: string): Promise<{ conversacionId: string; contestar: boolean }> {
  const id = await trabar(c, contactoId);
  const [r] = await c.q<{ contestar: boolean }>(
    `update conversacion v set atiende = 'agente', motivo_persona = null, intentos = 0, tomada_hasta = null,
       responder_desde = case when ${ABIERTA} and (select agente_activo from negocio) and
         (select autor from mensaje where conversacion_id = v.id and tipo <> 'reaccion' and autor <> 'sistema' order by creado_en desc, id limit 1) = 'cliente' then now() end
     where id = $1 returning responder_desde is not null as contestar`, [id]);
  return { conversacionId: id, contestar: r.contestar };
}
