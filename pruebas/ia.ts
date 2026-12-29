import type { Llamar, Pedido, Respuesta } from "@/lib/ia/nucleo";

type Paso = string | { usa: [nombre: string, entrada: unknown][]; texto?: string } | { corte: Respuesta["stop_reason"] };
/** Un modelo de mentira que sigue un guion. `pedidos` guarda lo que se le mandó. Un paso puede ser una función del pedido. */
export function guion(...pasos: (Paso | ((p: Pedido) => Paso))[]): Llamar & { pedidos: Pedido[] } {
  const pedidos: Pedido[] = [];
  const llamar = async (p: Pedido) => {
    // Las instrucciones pueden ir en partes; para mirarlas alcanza con el texto.
    pedidos.push(structuredClone({ ...p, system: typeof p.system === "string" ? p.system : p.system?.map((b) => b.text).join("") }));
    const x = pasos[pedidos.length - 1];
    if (x === undefined) throw new Error("El guion se quedó sin pasos");
    const s = typeof x === "function" ? x(p) : x;
    const content = typeof s === "string" ? [{ type: "text", text: s }] : "corte" in s ? [] : [...(s.texto ? [{ type: "text", text: s.texto }] : []), ...s.usa.map(([name, input], i) => ({ type: "tool_use", id: `t${pedidos.length}_${i}`, name, input }))];
    return { content, stop_reason: typeof s === "string" ? "end_turn" : "corte" in s ? s.corte : "tool_use", usage: { input_tokens: 100, output_tokens: 10 } } as unknown as Respuesta;
  };
  return Object.assign(llamar, { pedidos });
}
/** Los resultados de herramientas que recibió el modelo en su último pedido. */
export const resultados = (p: Pedido) => (p.messages.at(-1)!.content as { type: string; content: string; is_error?: boolean }[]).filter((b) => b.type === "tool_result");
