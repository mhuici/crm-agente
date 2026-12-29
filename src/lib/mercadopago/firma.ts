import "server-only";
import { createHmac } from "node:crypto";
import { igual } from "../whatsapp/firma";

/** Lo que Mercado Pago firma: el número que viene en la dirección (`data.id`), el del pedido y la hora. El cuerpo no está firmado: por eso no se le cree. */
export const firmar = (d: { dataId: string | null; pedido: string | null; ts: string }, clave: string) =>
  createHmac("sha256", clave).update(`${d.dataId ? `id:${d.dataId.toLowerCase()};` : ""}${d.pedido ? `request-id:${d.pedido};` : ""}ts:${d.ts};`).digest("hex");

/** Controla el encabezado `x-signature: ts=…,v1=…`. No mira cuánto hace de `ts`: Mercado Pago reintenta por días, y un aviso repetido no cambia nada. */
export function avisoValido(encabezados: Headers, dataId: string | null, clave: string): boolean {
  const partes = new Map((encabezados.get("x-signature") ?? "").slice(0, 500).split(",").map((x): [string, string] => { const i = x.indexOf("="); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
  const ts = partes.get("ts") ?? "", v1 = partes.get("v1");
  return /^\d{1,20}$/.test(ts) && igual(v1, firmar({ dataId, pedido: encabezados.get("x-request-id"), ts }, clave));
}
