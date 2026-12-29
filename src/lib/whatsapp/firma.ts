import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const resumen = (x: string | Uint8Array) => createHash("sha256").update(x).digest();
/** Compara dos secretos tardando siempre lo mismo. Sin secreto configurado, nunca coincide. */
export const igual = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && timingSafeEqual(resumen(a), resumen(b));

/** `cuerpo` tiene que ser lo que llegó, byte por byte: volver a armar el JSON cambia la firma. */
export const firmaValida = (cuerpo: Uint8Array, firma: string | null, secreto: string | undefined) =>
  !!secreto && igual(firma, `sha256=${createHmac("sha256", secreto).update(cuerpo).digest("hex")}`);

/** Lee el cuerpo sin pasar de `max` bytes. Devuelve null si se pasa. */
export async function leerCuerpo(r: Request, max: number): Promise<Uint8Array | null> {
  if (Number(r.headers.get("content-length") ?? 0) > max) return null;
  const partes: Uint8Array[] = [];
  let total = 0;
  const lector = r.body?.getReader();
  for (let p; lector && !(p = await lector.read()).done;) {
    if ((total += p.value.length) > max) { await lector.cancel(); return null; }
    partes.push(p.value);
  }
  return Buffer.concat(partes);
}
