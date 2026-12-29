// Genera la clave con la que el servidor firma los avisos al celular. Se usa una sola vez: npm run clave:avisos
import { createECDH } from "node:crypto";

export function claveAvisos() {
  const c = createECDH("prime256v1");
  c.generateKeys();
  return Buffer.from(c.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file://").href) console.log(`AVISOS_CLAVE=${claveAvisos()}`);
