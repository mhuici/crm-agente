"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import type { Ctx } from "@/lib/base";
import { crearTarea, marcarTarea } from "@/lib/dominio/agenda";
import { anotar, borrarContacto, cambiarContacto, crearContacto, importarContactos, leerMonto, verContacto, type DatosContacto, type FilaImportada, type Revision } from "@/lib/dominio/contactos";
import { verNegocio } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { deLocal } from "@/lib/fechas";

async function cambiar<T>(negocio: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const r = await hacer(negocio, fn);
  if (seVuelveAMostrar(r)) revalidatePath("/n/[negocio]", "layout");
  return r;
}

/** Solo lo que vino en el formulario: lo que falta no se cambia. */
function leer(d: FormData): Partial<DatosContacto> {
  const r: Partial<DatosContacto> = {}, datos: Record<string, string> = {};
  for (const [k, x] of d) {
    const v = String(x);
    if (k === "nombre") r.nombre = v;
    else if (k === "telefono") r.telefono = v;
    else if (k === "correo") r.correo = v;
    else if (k === "etapa") r.etapaId = v;
    else if (k === "acepta") r.acepta_mensajes = v !== "no";
    else if (k.startsWith("dato:")) datos[k.slice(5)] = v;
    else if (k === "valor") {
      r.valor = leerMonto(v);
      if (Number.isNaN(r.valor)) throw new ErrorNegocio("dato_invalido", "El valor no se entiende. Escribilo solo con números, por ejemplo 38.000.");
    }
  }
  return Object.keys(datos).length ? { ...r, datos } : r;
}

export async function crear(negocio: string, d: FormData): Promise<Resultado<string>> {
  return cambiar(negocio, async (c) => (await crearContacto(c, { nombre: "", ...leer(d) })).id);
}
export async function guardar(negocio: string, contacto: string, d: FormData): Promise<Resultado<void>> {
  return cambiar(negocio, async (c) => { await cambiarContacto(c, contacto, leer(d)); });
}
export async function agregarNota(negocio: string, contacto: string, d: FormData): Promise<Resultado<void>> {
  return cambiar(negocio, async (c) => { await anotar(c, contacto, String(d.get("texto") ?? ""), "persona"); });
}
export async function agregarTarea(negocio: string, contacto: string, d: FormData): Promise<Resultado<void>> {
  return cambiar(negocio, async (c) => {
    const { zona } = await verNegocio(c), k = await verContacto(c, contacto);
    await crearTarea(c, { texto: String(d.get("texto") ?? ""), vence: deLocal(String(d.get("vence") ?? ""), zona), contactoId: k.id, origen: "persona" });
  });
}
export async function tildarTarea(negocio: string, tarea: string, hecha: boolean): Promise<Resultado<void>> {
  return cambiar(negocio, (c) => marcarTarea(c, tarea, hecha === true));
}
export async function borrar(negocio: string, contacto: string): Promise<Resultado<void>> {
  const r = await cambiar(negocio, (c) => borrarContacto(c, contacto));
  if (r.ok) redirect(`/n/${negocio}/contactos`);
  return r;
}

const texto = z.string().optional();
const Filas = z.array(z.object({ fila: z.number().int(), nombre: texto, telefono: texto, correo: texto, valor: texto, etapa: texto, nota: texto, acepta: texto, datos: z.record(z.string(), z.string()).optional() }));
/** Sin `guardarlas`, solo revisa. */
export async function importar(negocio: string, filas: FilaImportada[], etapaId: string, guardarlas: boolean): Promise<Resultado<Revision>> {
  const f = Filas.safeParse(filas);
  if (!f.success) return { ok: false, error: "No se pudo leer lo que mandaste. Volvé a elegir el archivo." };
  const hacerlo = (c: Ctx) => importarContactos(c, f.data, { etapaId: String(etapaId), guardar: guardarlas === true });
  return guardarlas === true ? cambiar(negocio, hacerlo) : hacer(negocio, hacerlo);
}
