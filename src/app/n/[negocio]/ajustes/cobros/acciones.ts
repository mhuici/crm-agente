"use server";
import { revalidatePath } from "next/cache";
import { hacer, personaActual, sinSesion, type Resultado } from "@/lib/acceso";
import { conNegocio, type Ctx } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { conectar, desconectar, guardarEspera } from "@/lib/mercadopago/cuenta";

/** Conectar y desconectar hablan con Mercado Pago en el medio: abren el negocio más de una vez, y nunca mientras esperan la respuesta. */
async function cambiar(negocio: string, fn: (abrir: <T>(f: (c: Ctx) => Promise<T>) => Promise<T>) => Promise<unknown>): Promise<Resultado<void>> {
  const p = await personaActual();
  if (!p) return sinSesion;
  try { await fn((f) => conNegocio(p.id, negocio, f)); }
  catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
  revalidatePath(`/n/${negocio}`, "layout");
  return { ok: true, valor: undefined };
}
const texto = (d: FormData, k: string) => { const x = d.get(k); return typeof x === "string" ? x : ""; };

export const conectarCuenta = async (negocio: string, d: FormData) => cambiar(negocio, (abrir) => conectar(abrir, { token: texto(d, "token"), firma: texto(d, "firma") }));
export const desconectarCuenta = async (negocio: string) => cambiar(negocio, desconectar);
export async function cambiarEspera(negocio: string, d: FormData): Promise<Resultado<void>> {
  const r = await hacer(negocio, (c) => guardarEspera(c, Number(texto(d, "minutos") || NaN)));
  if (r.ok) revalidatePath(`/n/${negocio}/ajustes/cobros`);
  return r;
}
