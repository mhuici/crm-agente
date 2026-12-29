"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirAdmin, exigirPersona, hacer, type Resultado } from "@/lib/acceso";
import { conNegocio, type Ctx } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { probar, type TurnoDePrueba } from "@/lib/ia/atencion-prueba";

async function guardar(id: string, fn: (c: Ctx) => Promise<void>): Promise<Resultado<void>> {
  const r = await hacer(id, async (c) => { exigirAdmin(c); await fn(c); });
  if (r.ok) revalidatePath(`/n/${id}/ajustes/agente`);
  return r;
}

export async function prender(id: string, si: boolean): Promise<Resultado<void>> {
  return guardar(id, async (c) => {
    if (si === true && !process.env.ANTHROPIC_API_KEY) throw new ErrorNegocio("ia_sin_clave", "Todavía no se puede prender: falta conectar la IA.");
    await c.q("update negocio set agente_activo = $2 where id = $1", [c.negocioId, si === true]);
  });
}

export async function guardarInfo(id: string, d: FormData): Promise<Resultado<void>> {
  // Un formulario manda los saltos de línea como dos caracteres, y el límite de la pantalla cuenta uno.
  const info = String(d.get("info") ?? "").replace(/\r\n?/g, "\n").trim();
  return guardar(id, async (c) => {
    if (info.length > 8000) throw new ErrorNegocio("dato_invalido", "Es demasiado largo: entran hasta 8.000 letras. Dejá lo que los clientes preguntan.");
    await c.q("update negocio set info = $2 where id = $1", [c.negocioId, info]);
  });
}

export async function guardarTope(id: string, d: FormData): Promise<Resultado<void>> {
  const tope = String(d.get("tope") ?? "").trim();
  return guardar(id, async (c) => {
    if (!/^\d{1,6}$/.test(tope)) throw new ErrorNegocio("dato_invalido", "Poné un número entre 0 y 999999, sin puntos.");
    await c.q("update negocio set tope_respuestas = $2 where id = $1", [c.negocioId, Number(tope)]);
  });
}

const Prueba = z.object({
  mensajes: z.array(z.object({ de: z.enum(["cliente", "negocio"]), texto: z.string().trim().min(1).max(5000) })).min(1).max(30).refine((m) => m.at(-1)?.de === "cliente"),
  turnos: z.array(z.object({ servicioId: z.string().max(40), recursoId: z.string().max(40), inicio: z.string().max(40), cancelado: z.boolean() })).max(20),
});
export type RespuestaDePrueba = { texto: string; motivo?: string; hizo: string[]; turnos: TurnoDePrueba[] };

/** No usa `hacer`: mientras la IA piensa no puede haber una transacción abierta. */
export async function probarAgente(id: string, crudo: z.input<typeof Prueba>): Promise<Resultado<RespuestaDePrueba>> {
  const p = await exigirPersona(), d = Prueba.safeParse(crudo);
  if (!d.success) return { ok: false, error: "No se entendió el mensaje. Empezá la prueba de nuevo." };
  try {
    const r = await probar((fn) => conNegocio(p.id, id, (c) => { exigirAdmin(c); return fn(c); }), d.data);
    return { ok: true, valor: { texto: r.decision.texto ?? "", motivo: r.decision.tipo === "persona" ? r.decision.motivo : undefined, hizo: r.hizo, turnos: r.turnos } };
  } catch (e) {
    if (e instanceof ErrorNegocio) return { ok: false, error: e.message };
    throw e;
  }
}
