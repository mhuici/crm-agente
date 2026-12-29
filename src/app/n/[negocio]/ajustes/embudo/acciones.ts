"use server";
import { revalidatePath } from "next/cache";
import { exigirAdmin, hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import type { Ctx } from "@/lib/base";
import { borrarCampo, borrarEtapa, cambiarCampo, cambiarEtapa, correrEtapa, crearCampo, crearEtapa, type Etapa } from "@/lib/dominio/contactos";
import { borrarSeguimiento, guardarSeguimiento } from "@/lib/dominio/seguimientos";
import { ErrorNegocio } from "@/lib/errores";

async function administrar<T>(negocio: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const r = await hacer(negocio, (c) => { exigirAdmin(c); return fn(c); });
  if (seVuelveAMostrar(r)) revalidatePath("/n/[negocio]", "layout");
  return r;
}
const texto = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
function datosEtapa(d: FormData) {
  const nombre = texto(d, "nombre"), tipo = texto(d, "tipo");
  if (!nombre) throw new ErrorNegocio("dato_invalido", "Falta el nombre de la etapa.");
  if (!["abierta", "ganada", "perdida"].includes(tipo)) throw new ErrorNegocio("dato_invalido", "Elegí qué tipo de etapa es.");
  return { nombre, tipo: tipo as Etapa["tipo"] };
}

export async function agregarEtapa(negocio: string, d: FormData): Promise<Resultado<void>> {
  return administrar(negocio, async (c) => { const { nombre, tipo } = datosEtapa(d); await crearEtapa(c, nombre, { tipo, despuesDe: texto(d, "despues") || undefined }); });
}
export async function guardarEtapa(negocio: string, id: string, d: FormData): Promise<Resultado<void>> {
  return administrar(negocio, async (c) => { await cambiarEtapa(c, id, datosEtapa(d)); });
}
export async function correr(negocio: string, id: string, hacia: number): Promise<Resultado<void>> {
  return administrar(negocio, (c) => correrEtapa(c, id, hacia < 0 ? -1 : 1));
}
export async function quitarEtapa(negocio: string, id: string, d: FormData): Promise<Resultado<void>> {
  return administrar(negocio, (c) => borrarEtapa(c, id, texto(d, "pasarA") || undefined));
}

export async function agregarCampo(negocio: string, d: FormData): Promise<Resultado<void>> {
  return administrar(negocio, async (c) => { await crearCampo(c, texto(d, "nombre")); });
}
export async function guardarCampo(negocio: string, id: string, d: FormData): Promise<Resultado<void>> {
  return administrar(negocio, async (c) => { await cambiarCampo(c, id, texto(d, "nombre")); });
}
export async function quitarCampo(negocio: string, id: string): Promise<Resultado<void>> {
  return administrar(negocio, (c) => borrarCampo(c, id));
}

/** Devuelve cuántos contactos quedaron afuera por llevar ya más días que los de la regla. */
export async function guardarRegla(negocio: string, id: string | null, d: FormData): Promise<Resultado<number>> {
  return administrar(negocio, (c) => guardarSeguimiento(c, {
    etapaId: texto(d, "etapa"), dias: Number(texto(d, "dias")), accion: texto(d, "accion") as "tarea" | "mensaje", texto: texto(d, "texto"), plantilla: texto(d, "plantilla"), activo: d.get("activo") === "si",
  }, { id: id ?? undefined, conAtrasados: d.get("atrasados") === "si" }));
}
export async function quitarRegla(negocio: string, id: string): Promise<Resultado<void>> {
  return administrar(negocio, (c) => borrarSeguimiento(c, id));
}
