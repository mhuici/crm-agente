import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function clave() {
  const k = Buffer.from(process.env.CLAVE_CIFRADO ?? "", "base64");
  if (k.length !== 32) throw new Error("CLAVE_CIFRADO tiene que ser de 32 bytes en base64");
  return k;
}
/** `atado` (por ejemplo el id del negocio) queda firmado: un cifrado copiado a otra fila no abre. */
export function cifrar(texto: string, atado: string): string {
  const iv = randomBytes(12);
  const x = createCipheriv("aes-256-gcm", clave(), iv).setAAD(Buffer.from(atado));
  const cuerpo = Buffer.concat([x.update(texto, "utf8"), x.final()]);
  return ["v1", iv, x.getAuthTag(), cuerpo].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}
export function descifrar(s: string, atado: string): string {
  const [v, iv, sello, cuerpo] = s.split(".");
  if (v !== "v1") throw new Error("Cifrado desconocido");
  const x = createDecipheriv("aes-256-gcm", clave(), Buffer.from(iv, "base64url"), { authTagLength: 16 }).setAAD(Buffer.from(atado));
  x.setAuthTag(Buffer.from(sello, "base64url"));
  return Buffer.concat([x.update(Buffer.from(cuerpo, "base64url")), x.final()]).toString("utf8");
}
