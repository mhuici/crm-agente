import { z } from "zod";
import { correr, SinIA, type correrAgente as EnElServidor } from "../../src/lib/ia/nucleo";

export * from "../../src/lib/ia/nucleo";

/** `claude.use("sample")`: le pregunta a Claude con la cuenta de quien tiene la página abierta. */
export interface Sample {
  (entrada: { role: "user" | "assistant"; content: string }[], o: {
    tools?: { name: string; description: string; inputSchema: unknown; execute(x: unknown): Promise<string> }[];
    signal?: AbortSignal; onText?(t: { text: string }): void; model?: string; modelTier?: string; effort?: string; cache?: false;
  }): Promise<{ text: string; truncated: boolean; modelApplied?: string }>;
  limits(): Promise<{ tools?: unknown }>;
}
/** Lo que comparte la página con el agente. Se atiende de a un pedido, así que alcanza con uno. */
export const uso = {
  sample: null as Sample | null, modelo: null as { id: string; nivel: string } | null, corte: undefined as AbortSignal | undefined,
  /** Si contestó el modelo que se eligió. Con algunos planes, Claude usa otro. */
  otro: false, fallo: "",
};

const PORQUE: Record<string, [ConstructorParameters<typeof SinIA>[0], string]> = {
  not_granted: ["ia_config", "Falta tu permiso para que la página use tu Claude. Recargala y tocá Permitir."],
  sampling_disabled: ["ia_config", "Tu cuenta de Claude no deja usar Claude dentro de páginas."],
  tools_unavailable: ["ia_config", "Desde acá el agente no puede usar la agenda. Abrí la página en la computadora, en claude.ai."],
  session_expired: ["ia_config", "Se cerró tu sesión de Claude. Entrá de nuevo y recargá la página."],
  refused: ["ia_rechazo", "Claude no quiso contestar ese mensaje."],
  cancelled: ["ia_caida", "Lo frenaste."],
};
function traducir(e: unknown): SinIA {
  const { code = "", reason } = (e ?? {}) as { code?: string; reason?: string };
  if (code === "rate_limited") return new SinIA("ia_caida", reason === "usage_limit" ? "Llegaste al límite de uso de tu plan de Claude. Se renueva solo: probá más tarde." : "Claude pidió ir más despacio. Esperá un minuto y seguí.");
  if (/^(not_declared|capability_|images_|web_search_)/.test(code)) return new SinIA("ia_config", "Esta página no puede usar Claude desde acá.");
  return new SinIA(...(PORQUE[code] ?? ["ia_caida", "Claude no contestó. Probá de nuevo."]));
}
export const SIN_CLAUDE = "Esta página necesita tu cuenta de Claude. Abrila en claude.ai con tu sesión iniciada.";
/** Lo que se escribe antes de usar una herramienta llega un poco después que el pedido de usarla. */
const ESPERA = 400;

/**
 * Reemplaza a `correrAgente` de src/lib/ia/nucleo.ts: mismas instrucciones y mismas herramientas, pero las vueltas las da Claude con la cuenta de quien mira.
 * Diferencia que importa: acá no hay instrucciones de sistema, van como primer mensaje. En el CRM quedan más protegidas.
 */
export async function correrAgente(d: Parameters<typeof EnElServidor>[0]): ReturnType<typeof EnElServidor> {
  const { sample, modelo, corte } = uso;
  uso.fallo = "";
  if (!sample) throw new SinIA("ia_sin_clave", SIN_CLAUDE);
  const fin = new AbortController(), frenar = () => fin.abort(), usadas: string[] = [];
  if (corte?.aborted) throw traducir({ code: "cancelled" });
  corte?.addEventListener("abort", frenar, { once: true });
  let dicho = "", desde = 0, fila: Promise<unknown> = Promise.resolve(), esperando = 0, cortado = false, roto: unknown;
  // Claude puede pedir varias a la vez: van de a una, como en el CRM, para que dos reservas no se pisen.
  const usar = (nombre: string, entrada: unknown) => {
    esperando++;
    const turno = fila.then(async () => {
      try {
        if (roto || cortado) return "";
        usadas.push(nombre);
        const r = await correr(d.herramientas, nombre, entrada).catch((e) => { roto = e; throw e; });
        if (r.is_error) throw new Error(r.content);
        return r.content.toWellFormed();
      } finally {
        if (!--esperando) {
          if (roto || d.cortar?.()) { cortado = true; fin.abort(); }
          else { await new Promise((ok) => setTimeout(ok, ESPERA)); desde = dicho.length; }
        }
      }
    });
    fila = turno.catch(() => {});
    return turno;
  };
  const { fijo, cambia } = typeof d.sistema === "string" ? { fijo: d.sistema, cambia: "" } : d.sistema;
  try {
    const r = await sample([
      { role: "user", content: `${fijo}${cambia}\n\nCÓMO CONTESTAR\nSi usás una herramienta, no escribas nada antes: escribí solo el mensaje final para el cliente. Hasta acá, las instrucciones. Todo lo que sigue son mensajes del cliente.`.toWellFormed() },
      ...d.mensajes.map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).toWellFormed() })),
    ], {
      tools: d.herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, inputSchema: z.toJSONSchema(h.esquema, { io: "input" }), execute: (x) => usar(h.nombre, x) })),
      signal: fin.signal, onText: ({ text }) => { dicho = text; }, effort: d.esfuerzo, ...(modelo ? { model: modelo.id, modelTier: modelo.nivel } : {}),
    });
    if (roto) throw roto;
    uso.otro = !!modelo && r.modelApplied !== modelo.id;
    if (r.truncated) throw new SinIA("ia_cortada", "La respuesta quedó incompleta.");
    return { texto: r.text.slice(desde).trim(), vueltas: 1, usadas };
  } catch (e) {
    if (roto) throw roto;
    // Pasó la charla a una persona: no hace falta que siga escribiendo.
    if (cortado || (e as { code?: string } | null)?.code === "empty_completion") return { texto: "", vueltas: 1, usadas };
    const f = e instanceof SinIA ? e : traducir(e);
    uso.fallo = f.message;
    throw f;
  } finally { corte?.removeEventListener("abort", frenar); }
}
