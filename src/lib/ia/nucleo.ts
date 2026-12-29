import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { conSistema } from "../base";
import { ErrorNegocio } from "../errores";

type Beta = typeof Anthropic.Beta.Messages.prototype;
export type Mensaje = Anthropic.Beta.Messages.BetaMessageParam;
export type Respuesta = Anthropic.Beta.Messages.BetaMessage;
export type Pedido = Parameters<Beta["create"]>[0] & { stream?: false };
/** Quien contesta. En las pruebas se reemplaza por uno simulado. */
export type Llamar = (p: Pedido, o?: { signal?: AbortSignal }) => Promise<Respuesta>;

export interface Herramienta<E extends z.ZodObject = z.ZodObject> {
  nombre: string;
  descripcion: string;
  esquema: E;
  /** Lo que devuelve lo lee el modelo. Un ErrorNegocio también, como error. */
  ejecutar(entrada: z.infer<E>): Promise<string>;
}
export const herramienta = <E extends z.ZodObject>(h: Herramienta<E>) => h as unknown as Herramienta;

export class SinIA extends ErrorNegocio {
  /** Lo que se le puede decir al cliente si no hay caso. */
  paraElCliente?: string;
  /** `ia_caida` se arregla esperando; `ia_config`, no: es la clave, el pago o el modelo. */
  constructor(codigo: "ia_sin_clave" | "ia_config" | "ia_caida" | "ia_rechazo" | "ia_cortada" | "ia_tope", mensaje: string) { super(codigo, mensaje); }
}

let cliente: Anthropic | undefined;
export const llamarClaude: Llamar = async (p, o) => {
  if (!process.env.ANTHROPIC_API_KEY) throw new SinIA("ia_sin_clave", "Falta conectar la IA: cargá la clave de Claude.");
  cliente ??= new Anthropic({ timeout: 60_000, maxRetries: 2 });
  try {
    return (await cliente.beta.messages.create(p, o)) as Respuesta;
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      console.error("Claude no contestó:", e.status, e.message);
      throw porque(e);
    }
    throw e;
  }
};
function porque(e: InstanceType<typeof Anthropic.APIError>): SinIA {
  const limite = (e.error as { error?: { details?: { error_code?: string } } } | undefined)?.error?.details?.error_code === "enforced_spend_limit_reached";
  if (e.status === 401 || e.status === 403) return new SinIA("ia_config", "La clave de la IA no funciona. La tiene que revisar quien instaló el CRM.");
  if (e.status === 402 || limite) return new SinIA("ia_config", "La cuenta de la IA llegó a su límite de gasto o tiene un pago pendiente. La tiene que revisar quien instaló el CRM.");
  if (e.status === 400 || e.status === 404) return new SinIA("ia_config", "La IA no aceptó el pedido. Si vuelve a pasar, avisale a quien instaló el CRM.");
  return new SinIA("ia_caida", "La IA no está contestando. Probá de nuevo en un rato.");
}

export const modelos = { interno: () => process.env.MODELO_INTERNO || "claude-opus-5-6", atencion: () => process.env.MODELO_ATENCION || "claude-opus-5-6" };

/**
 * Vuelta completa de un agente: pregunta, corre las herramientas que pide y sigue hasta que termina.
 * No abre transacciones: cada herramienta abre la suya, para no tener la base tomada mientras la IA piensa.
 */
export async function correrAgente(d: {
  agente: "interno" | "atencion"; negocioId: string; /** `fijo` es lo que se repite igual entre pedidos: la IA lo guarda unos minutos y cobra mucho menos por releerlo. */ sistema: string | { fijo: string; cambia: string }; mensajes: Mensaje[]; herramientas: Herramienta[];
  esfuerzo?: "low" | "medium" | "high"; maxVueltas?: number; llamar?: Llamar;
  /** Corta antes de volver a llamar a la IA, por ejemplo si ya se pasó la charla a una persona. */
  cortar?: () => boolean;
}): Promise<{ texto: string; vueltas: number; usadas: string[] }> {
  const modelo = modelos[d.agente]();
  const llamar = d.llamar ?? llamarClaude;
  // Un texto recortado en la mitad de un emoji hace que la API rechace el pedido entero: `toWellFormed` cambia esa mitad por un signo.
  const mensajes = d.mensajes.map((m) => (typeof m.content === "string" ? { ...m, content: m.content.toWellFormed() } : m));
  const system: Pedido["system"] = typeof d.sistema === "string" ? d.sistema.toWellFormed() : [{ type: "text", text: d.sistema.fijo.toWellFormed(), cache_control: { type: "ephemeral" } }, { type: "text", text: d.sistema.cambia.toWellFormed() }];
  const usadas: string[] = [];
  const tools = d.herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, input_schema: z.toJSONSchema(h.esquema, { io: "input" }) as Anthropic.Beta.Messages.BetaTool.InputSchema }));
  for (let vuelta = 1; vuelta <= (d.maxVueltas ?? 8); vuelta++) {
    const r = await llamar({
      model: modelo, max_tokens: 8000, system, messages: mensajes, tools,
      cache_control: { type: "ephemeral" }, output_config: { effort: d.esfuerzo ?? "medium" },
      // Si el modelo se niega por una falsa alarma, Anthropic reintenta con otro en la misma llamada. Haiku no lo admite.
      ...(modelo.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    });
    await anotarUso(d.negocioId, d.agente, modelo, r.usage);
    const texto = r.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (r.stop_reason === "end_turn" || r.stop_reason === "stop_sequence") return { texto, vueltas: vuelta, usadas };
    if (r.stop_reason === "refusal") throw new SinIA("ia_rechazo", "La IA no quiso responder ese pedido.");
    // Cualquier otro corte puede dejar una herramienta a medio pedir: no se ejecuta nada.
    if (r.stop_reason !== "tool_use") throw new SinIA("ia_cortada", "La respuesta de la IA quedó incompleta.");
    mensajes.push({ role: "assistant", content: r.content });
    const resultados: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const b of r.content) {
      if (b.type !== "tool_use") continue;
      usadas.push(b.name);
      resultados.push({ type: "tool_result", tool_use_id: b.id, ...sano(await correr(d.herramientas, b.name, b.input)) });
    }
    mensajes.push({ role: "user", content: resultados });
    if (d.cortar?.()) return { texto, vueltas: vuelta, usadas };
  }
  throw new SinIA("ia_cortada", "El pedido era demasiado largo. Probá dividirlo en partes.");
}

const sano = <T extends { content: string }>(r: T): T => ({ ...r, content: r.content.toWellFormed() });
export async function correr(hs: Herramienta[], nombre: string, entrada: unknown): Promise<{ content: string; is_error?: true }> {
  const h = hs.find((x) => x.nombre === nombre);
  if (!h) return { content: "Esa herramienta no existe.", is_error: true };
  const p = h.esquema.safeParse(entrada);
  if (!p.success) return { content: `Datos inválidos: ${z.prettifyError(p.error)}`, is_error: true };
  try { return { content: (await h.ejecutar(p.data)) || "Listo." }; }
  catch (e) { if (e instanceof ErrorNegocio) return { content: e.message, is_error: true }; throw e; }
}

async function anotarUso(negocioId: string, agente: string, modelo: string, u: Respuesta["usage"]) {
  await conSistema(negocioId, (c) => c.q(
    `insert into uso_ia (negocio_id, dia, agente, modelo, pedidos, entrada, salida, cache_lectura, cache_escritura) values ($1, (now() at time zone 'America/Argentina/Buenos_Aires')::date, $2, $3, 1, $4, $5, $6, $7)
     on conflict (negocio_id, dia, agente, modelo) do update set pedidos = uso_ia.pedidos + 1, entrada = uso_ia.entrada + excluded.entrada, salida = uso_ia.salida + excluded.salida,
       cache_lectura = uso_ia.cache_lectura + excluded.cache_lectura, cache_escritura = uso_ia.cache_escritura + excluded.cache_escritura`,
    [negocioId, agente, modelo, u.input_tokens, u.output_tokens, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0]));
}
