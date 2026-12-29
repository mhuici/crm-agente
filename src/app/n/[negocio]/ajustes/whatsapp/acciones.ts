"use server";
import { revalidatePath } from "next/cache";
import { hacer, personaActual, seVuelveAMostrar, sinSesion, type Resultado } from "@/lib/acceso";
import { conNegocio } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { conectar, desconectar } from "@/lib/whatsapp/canal";

export async function conectarNumero(negocio: string, d: FormData): Promise<Resultado<void>> {
  const p = await personaActual(), t = (k: string) => String(d.get(k) ?? "");
  if (!p) return sinSesion;
  try { await conectar((fn) => conNegocio(p.id, negocio, fn), { numeroId: t("numero_id"), cuentaId: t("cuenta_id"), clave: t("clave"), pin: t("pin") }); }
  catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
  revalidatePath(`/n/${negocio}`, "layout");
  return { ok: true, valor: undefined };
}
export async function desconectarNumero(negocio: string): Promise<Resultado<void>> {
  const r = await hacer(negocio, desconectar);
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${negocio}`, "layout");
  return r;
}
