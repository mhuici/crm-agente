"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import { avisarPendientes } from "@/lib/avisos/avisar";
import { esUuid, type Ctx } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { abrirCanal, canalActual } from "@/lib/whatsapp/canal";
import { atenderYo, devolver, marcarLeida } from "@/lib/whatsapp/chats";
import { despachar, escribir, escribirPlantilla } from "@/lib/whatsapp/enviar";
import { plantillas, type Plantilla } from "@/lib/whatsapp/meta";
import { procesar } from "@/lib/whatsapp/procesar";
import { borrarRespuesta, guardarRespuesta } from "@/lib/whatsapp/respuestas";

// Lo que llega del navegador puede ser cualquier cosa, aunque los tipos digan otra.
async function conCharla<T>(negocio: string, contactoId: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const r = await hacer(negocio, async (c) => { if (!esUuid(contactoId)) throw new ErrorNegocio("no_esta", "Esa charla no existe o ya no está."); return fn(c); });
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${negocio}/chats`);
  return r;
}
const idValido = (id: string) => { if (!esUuid(id)) throw new ErrorNegocio("dato_invalido", "No se pudo mandar. Recargá la página y probá de nuevo."); return id; };

/** El mensaje queda guardado y aparece enseguida; sale después de contestarle a la pantalla. */
export async function mandar(negocio: string, contactoId: string, id: string, texto: string): Promise<Resultado<void>> {
  const r = await conCharla(negocio, contactoId, (c) => escribir(c, { contactoId, id: idValido(id), texto: String(texto) }));
  if (!r.ok) return r;
  const mensajeId = r.valor;
  if (mensajeId) after(() => despachar(negocio, mensajeId));
  return { ok: true, valor: undefined };
}

async function usables(negocio: string): Promise<Resultado<Plantilla[]>> {
  const r = await hacer(negocio, async (c) => { const g = await canalActual(c); if (!g) throw new ErrorNegocio("whatsapp", "No hay un número de WhatsApp conectado."); return abrirCanal(g); });
  if (!r.ok) return r;
  try { return { ok: true, valor: (await plantillas(r.valor)).filter((p) => p.usable) }; }
  catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.codigo === "whatsapp" && e.message.includes("no confirmó") ? "WhatsApp no contestó. Probá de nuevo en un rato." : e.message }; throw e; }
}
export async function verPlantillas(negocio: string): Promise<Resultado<{ nombre: string; idioma: string; texto: string }[]>> {
  const r = await usables(negocio);
  return r.ok ? { ok: true, valor: r.valor.map(({ nombre, idioma, texto }) => ({ nombre, idioma, texto })) } : r;
}
export async function mandarPlantilla(negocio: string, contactoId: string, id: string, elegida: { nombre: string; idioma: string }): Promise<Resultado<void>> {
  const ps = await usables(negocio);
  if (!ps.ok) return ps;
  const r = await conCharla(negocio, contactoId, async (c) => {
    const plantilla = ps.valor.find((p) => p.nombre === elegida?.nombre && p.idioma === elegida?.idioma);
    if (!plantilla) throw new ErrorNegocio("no_esta", "Esa plantilla ya no está aprobada. Elegí otra.");
    return { plantilla, ...(await escribirPlantilla(c, { contactoId, id: idValido(id), plantilla })) };
  });
  if (!r.ok) return r;
  const { mensajeId, plantilla, nombre } = r.valor;
  if (mensajeId) after(() => despachar(negocio, mensajeId, { plantilla, nombre }));
  return { ok: true, valor: undefined };
}

export const atender = async (negocio: string, contactoId: string): Promise<Resultado<void>> => conCharla(negocio, contactoId, (c) => atenderYo(c, contactoId));
export async function devolverAlAgente(negocio: string, contactoId: string): Promise<Resultado<void>> {
  const r = await conCharla(negocio, contactoId, (c) => devolver(c, contactoId));
  if (!r.ok) return r;
  const { conversacionId, contestar } = r.valor;
  if (contestar) after(() => procesar(negocio, conversacionId).finally(avisarPendientes));
  return { ok: true, valor: undefined };
}
/** La llama la pantalla al abrir la charla y cuando entra algo nuevo con la charla a la vista. */
export async function leida(negocio: string, contactoId: string): Promise<void> { await conCharla(negocio, contactoId, async (c) => { await marcarLeida(c, contactoId); }); }

export async function guardarRapida(negocio: string, id: string | null, d: FormData): Promise<Resultado<void>> {
  const r = await hacer(negocio, (c) => guardarRespuesta(c, { id, titulo: d.get("titulo"), texto: d.get("texto") }));
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${negocio}/chats`);
  return r;
}
export async function borrarRapida(negocio: string, id: string): Promise<Resultado<void>> {
  const r = await hacer(negocio, (c) => borrarRespuesta(c, id));
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${negocio}/chats`);
  return r;
}
