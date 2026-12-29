"use server";
import { exigirPersona, personaActual, sinSesion, type Resultado } from "@/lib/acceso";
import { elegirAvisos, misAvisos, probarAviso } from "@/lib/avisos/avisar";
import type { Suscripcion } from "@/lib/avisos/push";
import { ErrorNegocio } from "@/lib/errores";

async function intentar(fn: (usuarioId: string) => Promise<void>): Promise<Resultado<void>> {
  const p = await personaActual();
  if (!p) return sinSesion;
  try { await fn(p.id); return { ok: true, valor: undefined }; } catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
}
/** De qué negocios avisa este aparato a quien está usando el CRM. */
export async function verAvisos(direccion: string): Promise<string[]> {
  const p = await exigirPersona();
  return (await misAvisos(p.id, String(direccion).slice(0, 2000))).map((x) => x.negocio_id);
}
// De los negocios que lleguen se guardan solo aquellos en los que está: lo controla la base.
export const guardarAvisos = async (s: Suscripcion, negocios: string[]): Promise<Resultado<void>> => intentar((id) => elegirAvisos(id, s, Array.isArray(negocios) ? negocios.slice(0, 1000) : []));
export const probar = async (direccion: string): Promise<Resultado<void>> => intentar((id) => probarAviso(id, String(direccion).slice(0, 2000)));
