"use server";
import { revalidatePath } from "next/cache";
import { hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import { moverContacto } from "@/lib/dominio/contactos";

export async function moverA(negocio: string, contacto: string, etapa: string): Promise<Resultado<void>> {
  const r = await hacer(negocio, async (c) => { await moverContacto(c, contacto, String(etapa)); });
  if (seVuelveAMostrar(r)) revalidatePath("/n/[negocio]", "layout");
  return r;
}
