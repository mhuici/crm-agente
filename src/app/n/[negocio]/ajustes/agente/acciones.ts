"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { exigirAdmin, hacer, personaActual, sinSesion, type Resultado } from "@/lib/acceso";
import { conNegocio, type Ctx } from "@/lib/base";
import { activarSaber, borrarSaber, descartarDuda, guardarSaber } from "@/lib/dominio/saber";
import { ErrorNegocio } from "@/lib/errores";
import { probar, type TurnoDePrueba } from "@/lib/ia/atencion-prueba";
import { empezar, rendir, reparos, verExamen } from "@/lib/ia/examen";

async function guardar(id: string, fn: (c: Ctx) => Promise<void>): Promise<Resultado<void>> {
  const r = await hacer(id, async (c) => { exigirAdmin(c); await fn(c); });
  if (r.ok) revalidatePath(`/n/${id}/ajustes/agente`);
  return r;
}

export async function prender(id: string, si: boolean, d: FormData): Promise<Resultado<void>> {
  return guardar(id, async (c) => {
    if (si === true && !process.env.ANTHROPIC_API_KEY) throw new ErrorNegocio("ia_sin_clave", "Todavía no se puede prender: falta conectar la IA.");
    if (si === true && d.get("entiendo") !== "si") {
      const [falta] = reparos(await verExamen(c));
      if (falta) throw new ErrorNegocio("falta_examen", `${falta} Si querés prenderlo igual, marcá la casilla.`);
    }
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

const texto = (d: FormData, k: string) => { const v = d.get(k); return typeof v === "string" ? v : ""; };
/** `de`: la duda que resuelve o la respuesta que cambia. Sin eso, agrega una. */
export async function ensenar(id: string, de: { dudaId?: string; id?: string }, d: FormData): Promise<Resultado<void>> {
  return guardar(id, async (c) => { await guardarSaber(c, { id: de?.id, dudaId: de?.dudaId, pregunta: texto(d, "pregunta"), respuesta: texto(d, "respuesta") }); });
}
export async function noHaceFalta(id: string, dudaId: string): Promise<Resultado<void>> { return guardar(id, (c) => descartarDuda(c, dudaId)); }
export async function usarSaber(id: string, saberId: string, si: boolean): Promise<Resultado<void>> { return guardar(id, (c) => activarSaber(c, saberId, si === true)); }
export async function olvidar(id: string, saberId: string): Promise<Resultado<void>> { return guardar(id, (c) => borrarSaber(c, saberId)); }

const comoAdmin = (personaId: string, id: string) => <T>(fn: (c: Ctx) => Promise<T>) => conNegocio(personaId, id, (c) => { exigirAdmin(c); return fn(c); });

/** Lo deja en marcha y vuelve enseguida: las charlas siguen después de responder, y la pantalla va mirando cómo viene. */
export async function tomarExamen(id: string): Promise<Resultado<void>> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "Todavía no se puede: falta conectar la IA." };
  const p = await personaActual();
  if (!p) return sinSesion;
  const r = await hacer(id, empezar);
  if (!r.ok) return r;
  after(() => rendir(comoAdmin(p.id, id), r.valor).catch((e) => console.error("El examen no terminó:", e)));
  revalidatePath(`/n/${id}/ajustes/agente`);
  return { ok: true, valor: undefined };
}

const Prueba = z.object({
  mensajes: z.array(z.object({ de: z.enum(["cliente", "negocio"]), texto: z.string().trim().min(1).max(5000) })).min(1).max(30).refine((m) => m.at(-1)?.de === "cliente"),
  turnos: z.array(z.object({ servicioId: z.string().max(40), recursoId: z.string().max(40), inicio: z.string().max(40), cancelado: z.boolean() })).max(20),
});
export type RespuestaDePrueba = { texto: string; motivo?: string; hizo: string[]; turnos: TurnoDePrueba[] };

/** No usa `hacer`: mientras la IA piensa no puede haber una transacción abierta. */
export async function probarAgente(id: string, crudo: z.input<typeof Prueba>): Promise<Resultado<RespuestaDePrueba>> {
  const p = await personaActual(), d = Prueba.safeParse(crudo);
  if (!p) return sinSesion;
  if (!d.success) return { ok: false, error: "No se entendió el mensaje. Empezá la prueba de nuevo." };
  try {
    const r = await probar(comoAdmin(p.id, id), d.data);
    return { ok: true, valor: { texto: r.decision.texto ?? "", motivo: r.decision.tipo === "persona" ? r.decision.motivo : undefined, hizo: r.hizo, turnos: r.turnos } };
  } catch (e) {
    if (e instanceof ErrorNegocio) return { ok: false, error: e.message };
    throw e;
  }
}
