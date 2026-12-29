// Hace de servicio de avisos (Google, Apple, Mozilla) y de los aparatos que los reciben: guarda lo que llega y lo descifra como lo haría un navegador.
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const hmac = (/** @type {Buffer} */ k, /** @type {Buffer} */ x) => createHmac("sha256", k).update(x).digest();
const hkdf = (/** @type {Buffer} */ sal, /** @type {Buffer} */ m, /** @type {Buffer | string} */ info, /** @type {number} */ n) => hmac(hmac(sal, m), Buffer.concat([Buffer.from(info), Buffer.of(1)])).subarray(0, n);
/** El lado del navegador, RFC 8291: escrito aparte del que cifra para que uno controle al otro. */
export function descifrarAviso(/** @type {Buffer} */ cuerpo, /** @type {{ privada: Buffer, secreto: Buffer }} */ k) {
  const yo = createECDH("prime256v1"); yo.setPrivateKey(k.privada);
  const sal = cuerpo.subarray(0, 16), largo = cuerpo[20], suya = cuerpo.subarray(21, 21 + largo), resto = cuerpo.subarray(21 + largo);
  const ikm = hkdf(k.secreto, yo.computeSecret(suya), Buffer.concat([Buffer.from("WebPush: info\0"), yo.getPublicKey(), suya]), 32);
  const x = createDecipheriv("aes-128-gcm", hkdf(sal, ikm, "Content-Encoding: aes128gcm\0", 16), hkdf(sal, ikm, "Content-Encoding: nonce\0", 12));
  x.setAuthTag(resto.subarray(-16));
  const claro = Buffer.concat([x.update(resto.subarray(0, -16)), x.final()]);
  if (claro.at(-1) !== 2) throw new Error("falta la marca de final");
  return claro.subarray(0, -1).toString();
}

export async function avisosFalsos(puerto = 0) {
  const s = {
    url: "",
    /** @type {{ ruta: string, cabeza: import("node:http").IncomingHttpHeaders, cuerpo: Buffer }[]} */ recibidos: [],
    /** Qué contesta cada dirección. Por defecto, 201. @type {Record<string, number>} */ estados: {},
    /** @type {Map<string, { privada: Buffer, secreto: Buffer }>} */ aparatos: new Map(),
    /** Un aparato con los avisos prendidos: lo que el navegador le daría al CRM. */
    aparato() {
      const c = createECDH("prime256v1"); c.generateKeys();
      const secreto = randomBytes(16), ruta = `/${randomBytes(12).toString("hex")}`;
      this.aparatos.set(ruta, { privada: c.getPrivateKey(), secreto });
      return { ruta, direccion: this.url + ruta, clave: c.getPublicKey().toString("base64url"), secreto: secreto.toString("base64url") };
    },
    /** Lo que vio cada aparato, ya descifrado. */
    vistos(/** @type {string | undefined} */ ruta = undefined) { return this.recibidos.filter((r) => !ruta || r.ruta === ruta).map((r) => JSON.parse(descifrarAviso(r.cuerpo, /** @type {any} */ (this.aparatos.get(r.ruta))))); },
    limpiar() { this.recibidos = []; this.estados = {}; },
    cerrar: () => new Promise((r) => { servidor.close(r); servidor.closeAllConnections(); }),
  };
  const servidor = createServer(async (r, x) => {
    const partes = []; for await (const p of r) partes.push(p);
    s.recibidos.push({ ruta: r.url ?? "", cabeza: r.headers, cuerpo: Buffer.concat(partes) });
    const e = s.estados[r.url ?? ""] ?? 201;
    if (e === 0) return void r.socket.destroy();
    x.writeHead(e).end();
  });
  await new Promise((r) => servidor.listen(puerto, "127.0.0.1", () => r(null)));
  s.url = `http://127.0.0.1:${/** @type {any} */ (servidor.address()).port}`;
  return s;
}
