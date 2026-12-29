"use server";
import { revalidatePath } from "next/cache";
import { exigirAdmin, hacer, type Resultado } from "@/lib/acceso";
import type { Ctx } from "@/lib/base";
import { crearBloqueo, guardarHorarios, guardarRecurso, guardarRitmo, guardarServicio, pausar, quitarBloqueo } from "@/lib/dominio/agenda";
import { verNegocio } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { deLocal } from "@/lib/fechas";
import { leerPrecio } from "./precio";

const texto = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
const porVenir = (n: number) => (n === 1 ? "Queda 1 turno reservado" : `Quedan ${n} turnos reservados`);

async function cambiar<T>(id: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const r = await hacer(id, async (c) => { exigirAdmin(c); return fn(c); });
  if (r.ok) revalidatePath(`/n/${id}/ajustes/agenda`);
  return r;
}

export async function guardarServicioAccion(id: string, servicioId: string | undefined, d: FormData): Promise<Resultado<string>> {
  return cambiar(id, (c) => {
    const precio = leerPrecio(texto(d, "precio"));
    if (Number.isNaN(precio)) throw new ErrorNegocio("dato_invalido", "No se entiende el precio. Escribilo así: 38.000 o 38.000,50.");
    const sena = leerPrecio(texto(d, "sena"));
    if (Number.isNaN(sena)) throw new ErrorNegocio("dato_invalido", "No se entiende la seña. Escribila así: 10.000.");
    return guardarServicio(c, { id: servicioId, nombre: texto(d, "nombre"), duracionMin: Number(texto(d, "duracion")), precio, sena, detalle: texto(d, "detalle"), recursos: d.getAll("recursos").map(String) });
  });
}

export async function guardarRecursoAccion(id: string, recursoId: string | undefined, d: FormData): Promise<Resultado<string>> {
  return cambiar(id, (c) => guardarRecurso(c, { id: recursoId, nombre: texto(d, "nombre") }));
}

/** Devuelve un aviso si quedaron turnos por atender. */
export async function pausarAccion(id: string, que: "servicio" | "recurso", cual: string, activo: boolean): Promise<Resultado<string>> {
  return cambiar(id, async (c) => {
    const n = await pausar(c, que === "servicio" ? "servicio" : "recurso", cual, activo === true);
    return !activo && n ? `${porVenir(n)}: siguen en la agenda. Si no se van a atender, reprogramalos o cancelalos.` : "";
  });
}

export async function guardarSemana(id: string, recursoId: string, semana: { dia: number; desde: string; hasta: string }[]): Promise<Resultado<void>> {
  return cambiar(id, async (c) => {
    if (!Array.isArray(semana) || semana.length > 70) throw new ErrorNegocio("dato_invalido", "Son demasiados tramos. Dejá hasta 10 por día.");
    await guardarHorarios(c, recursoId, semana.map((t) => ({ dia: Number(t?.dia), desde: String(t?.desde), hasta: String(t?.hasta) })));
  });
}

export async function bloquear(id: string, d: FormData): Promise<Resultado<string>> {
  return cambiar(id, async (c) => {
    const { zona } = await verNegocio(c);
    const desde = texto(d, "desde"), hasta = texto(d, "hasta") || desde, entero = d.get("entero") === "si";
    const siguiente = (dia: string) => { const x = new Date(`${dia}T12:00:00Z`); return Number.isNaN(x.getTime()) ? "" : new Date(x.getTime() + 864e5).toISOString().slice(0, 10); };
    const { turnos } = await crearBloqueo(c, {
      recursoId: texto(d, "recurso") || null, motivo: texto(d, "motivo"),
      inicio: deLocal(`${desde}T${entero ? "00:00" : texto(d, "desdeHora")}`, zona),
      fin: entero ? deLocal(`${siguiente(hasta)}T00:00`, zona) : deLocal(`${hasta}T${texto(d, "hastaHora")}`, zona),
    });
    return turnos ? `${porVenir(turnos)} en ese rato: el bloqueo no los cancela. Reprogramalos desde la agenda.` : "";
  });
}
export async function desbloquear(id: string, bloqueoId: string): Promise<Resultado<void>> {
  return cambiar(id, (c) => quitarBloqueo(c, bloqueoId));
}

export async function guardarRitmoAccion(id: string, d: FormData): Promise<Resultado<void>> {
  return cambiar(id, (c) => guardarRitmo(c, { paso: Number(texto(d, "paso")), anticipacion: Number(texto(d, "anticipacion")) }));
}
