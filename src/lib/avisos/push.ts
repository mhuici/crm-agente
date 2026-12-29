import "server-only";
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign, type KeyObject } from "node:crypto";

/** Web Push estándar, sin librerías: el cifrado es el RFC 8291 (aes128gcm, RFC 8188) y la firma del servidor, el RFC 8292. */
export interface Suscripcion { direccion: string; clave: string; secreto: string }

const b64 = (x: string) => Buffer.from(x, "base64url"), hmac = (k: Buffer, x: Buffer) => createHmac("sha256", k).update(x).digest();
/** HKDF para salidas de hasta 32 bytes: alcanza con un solo bloque. */
const derivar = (sal: Buffer, material: Buffer, info: string | Buffer, largo: number) => hmac(hmac(sal, material), Buffer.concat([Buffer.from(info), Buffer.of(1)])).subarray(0, largo);
const REGISTRO = 4096, MAXIMO = REGISTRO - 16 - 1 - 86; // Apple no acepta más de 4 KB en total

/** `fijo` es solo para comprobarlo contra el ejemplo del RFC: en uso real la clave y la sal son nuevas en cada aviso. */
export function cifrarAviso(texto: string, s: Pick<Suscripcion, "clave" | "secreto">, fijo?: { privada: Buffer; sal: Buffer }): Buffer {
  const cuerpo = Buffer.from(texto), aparato = b64(s.clave), sal = fijo?.sal ?? randomBytes(16), par = createECDH("prime256v1");
  if (cuerpo.length > MAXIMO) throw new Error("El aviso es demasiado largo");
  if (fijo) par.setPrivateKey(fijo.privada); else par.generateKeys();
  const mia = par.getPublicKey();
  const material = derivar(b64(s.secreto), par.computeSecret(aparato), Buffer.concat([Buffer.from("WebPush: info\0"), aparato, mia]), 32);
  const x = createCipheriv("aes-128-gcm", derivar(sal, material, "Content-Encoding: aes128gcm\0", 16), derivar(sal, material, "Content-Encoding: nonce\0", 12));
  const tamanio = Buffer.alloc(4);
  tamanio.writeUInt32BE(REGISTRO);
  return Buffer.concat([sal, tamanio, Buffer.of(mia.length), mia, x.update(Buffer.concat([cuerpo, Buffer.of(2)])), x.final(), x.getAuthTag()]);
}

interface Claves { publica: string; privada: KeyObject }
let leidas: { de: string; claves: Claves | null } | undefined;
/** Sale de AVISOS_CLAVE. Null: no está configurada, y entonces no se manda ningún aviso. */
export function claves(): Claves | null {
  const de = process.env.AVISOS_CLAVE?.trim() ?? "";
  if (leidas?.de === de) return leidas.claves;
  let r: Claves | null = null;
  if (de) try {
    if (b64(de).length !== 32) throw new Error();
    const c = createECDH("prime256v1");
    c.setPrivateKey(b64(de));
    const p = c.getPublicKey();
    r = { publica: p.toString("base64url"), privada: createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: de, x: p.subarray(1, 33).toString("base64url"), y: p.subarray(33).toString("base64url") } }) };
  } catch { console.error("AVISOS_CLAVE no sirve. Generá otra con: npm run clave:avisos"); }
  leidas = { de, claves: r };
  return r;
}

const HORA = 3600, firmas = new Map<string, { vence: number; valor: string }>();
/** Con esto el servicio sabe quién manda. Se reusa por horas: Apple pide no renovarla más de una vez por hora, y vale hasta 24. */
export function firma(direccion: string, c: Claves, ahora = Math.floor(Date.now() / 1000)): string {
  const aud = new URL(direccion).origin, cual = `${c.publica} ${aud}`, vieja = firmas.get(cual);
  if (vieja && vieja.vence - ahora > 6 * HORA && vieja.vence - ahora <= 12 * HORA) return vieja.valor;
  const sitio = process.env.BETTER_AUTH_URL ?? "", vence = ahora + 12 * HORA, parte = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const datos = `${parte({ typ: "JWT", alg: "ES256" })}.${parte({ aud, exp: vence, sub: sitio.startsWith("https://") ? sitio : "mailto:avisos@ejemplo.test" })}`;
  const valor = `vapid t=${datos}.${sign("sha256", Buffer.from(datos), { key: c.privada, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${c.publica}`;
  firmas.set(cual, { vence, valor });
  return valor;
}

// Los servicios de avisos de Chrome (y los que se basan en él), Firefox, Edge en Windows y Apple.
const SERVICIOS = ["fcm.googleapis.com", "android.googleapis.com", "jmt17.google.com", ".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];
/** La dirección la trae el navegador, o cualquiera que arme el pedido: si no es de un servicio conocido, el servidor no la llama. */
export function direccionValida(x: unknown): x is string {
  if (typeof x !== "string" || x.length > 2000 || !URL.canParse(x)) return false;
  const u = new URL(x), prueba = process.env.AVISOS_PRUEBA_URL;
  if (prueba && u.origin === prueba && ["127.0.0.1", "localhost"].includes(u.hostname)) return true;
  return u.protocol === "https:" && !u.port && !u.username && !u.password && SERVICIOS.some((s) => (s.startsWith(".") ? u.hostname.endsWith(s) : u.hostname === s));
}
export function suscripcionValida(x: unknown): x is Suscripcion {
  const s = x as Suscripcion | null, mide = (t: unknown, n: number) => typeof t === "string" && /^[\w-]+$/.test(t) && b64(t).length === n;
  if (!s || !direccionValida(s.direccion) || !mide(s.clave, 65) || !mide(s.secreto, 16)) return false;
  // Que sea de verdad un punto de la curva: con otra cosa no se puede cifrar.
  try { const c = createECDH("prime256v1"); c.generateKeys(); c.computeSecret(b64(s.clave)); return true; } catch { return false; }
}

export type Entrega = "salio" | "ya_no_esta" | "fallo";
/** `tema`: si el aparato está apagado y se juntan varios del mismo tema, recibe solo el último. */
export async function mandarAviso(s: Suscripcion, cuerpo: object, o: { tema?: string; dura?: number } = {}): Promise<Entrega> {
  const c = claves();
  if (!c || !direccionValida(s.direccion)) return "fallo";
  for (let i = 0; ; i++) {
    let estado = 0;
    try {
      const r = await fetch(s.direccion, {
        method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000), body: new Uint8Array(cifrarAviso(JSON.stringify(cuerpo), s)),
        headers: { Authorization: firma(s.direccion, c), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(o.dura ?? 4 * HORA), Urgency: "high", ...(o.tema && { Topic: o.tema }) },
      });
      await r.body?.cancel();
      if (r.ok) return "salio";
      estado = r.status;
    } catch { /* sin conexión, o tardó demasiado */ }
    if (estado === 404 || estado === 410) return "ya_no_esta";
    if (i < 1 && (!estado || estado === 429 || estado >= 500)) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    // La dirección es secreta: se anota solo de qué servicio es.
    console.error("No salió un aviso:", new URL(s.direccion).hostname, estado || "sin respuesta");
    return "fallo";
  }
}
