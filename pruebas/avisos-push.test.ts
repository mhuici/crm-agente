import { createPublicKey, verify } from "node:crypto";
import { expect, it } from "vitest";
import { cifrarAviso, claves, direccionValida, firma, suscripcionValida } from "@/lib/avisos/push";
import { claveAvisos } from "../base/clave-avisos.mjs";
import { descifrarAviso } from "./avisos-falso.mjs";

const b = (x: string) => Buffer.from(x, "base64url");
// El ejemplo del RFC 8291, sección 5.
const RFC = {
  texto: "When I grow up, I want to be a watermelon", secreto: "BTBZMqHH6r4Tts7J_aSIgg", sal: "DGv6ra1nlYgDCS1FRnbzlw",
  aparato: { privada: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", publica: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4" },
  servidor: { privada: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" },
  cuerpo: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

it("cifra igual que el ejemplo del RFC 8291", () => {
  const x = cifrarAviso(RFC.texto, { clave: RFC.aparato.publica, secreto: RFC.secreto }, { privada: b(RFC.servidor.privada), sal: b(RFC.sal) });
  expect(x.toString("base64url")).toBe(RFC.cuerpo);
  expect(descifrarAviso(b(RFC.cuerpo), { privada: b(RFC.aparato.privada), secreto: b(RFC.secreto) })).toBe(RFC.texto);
});

it("en uso real cada aviso sale distinto, y solo lo abre ese aparato", () => {
  const s = { clave: RFC.aparato.publica, secreto: RFC.secreto }, k = { privada: b(RFC.aparato.privada), secreto: b(RFC.secreto) };
  const [x, y] = [cifrarAviso("Ñandú 👍", s), cifrarAviso("Ñandú 👍", s)];
  expect(x.equals(y)).toBe(false);
  expect([descifrarAviso(x, k), descifrarAviso(y, k)]).toEqual(["Ñandú 👍", "Ñandú 👍"]);
  expect(() => descifrarAviso(x, { ...k, secreto: Buffer.alloc(16) })).toThrow();
  const roto = Buffer.from(x); roto[roto.length - 1] ^= 1;
  expect(() => descifrarAviso(roto, k)).toThrow();
  expect(cifrarAviso("a".repeat(3993), s).length).toBe(4096);
  expect(() => cifrarAviso("a".repeat(3994), s)).toThrow("largo");
});

/** Comprueba una credencial como lo haría el servicio de avisos (RFC 8292). */
function comprobar(credencial: string) {
  const [, t, k] = /^vapid t=([\w.-]+), ?k=([\w-]+)$/.exec(credencial)!, [cabeza, cuerpo, sello] = t.split("."), p = b(k);
  const publica = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: p.subarray(1, 33).toString("base64url"), y: p.subarray(33).toString("base64url") } });
  return { bien: p.length === 65 && verify("sha256", Buffer.from(`${cabeza}.${cuerpo}`), { key: publica, dsaEncoding: "ieee-p1363" }, b(sello)), cabeza: JSON.parse(b(cabeza).toString()), cuerpo: JSON.parse(b(cuerpo).toString()), k };
}

it("firma como pide el RFC 8292", () => {
  // Primero, que quien comprueba acepte el ejemplo del RFC.
  const ejemplo = comprobar("vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs");
  expect(ejemplo).toMatchObject({ bien: true, cuerpo: { aud: "https://push.example.net", exp: 1453523768 } });

  process.env.AVISOS_CLAVE = claveAvisos(); process.env.BETTER_AUTH_URL = "https://crm.ejemplo.test";
  const c = claves()!, ahora = 1_800_000_000, mia = firma("https://web.push.apple.com/abc", c, ahora), r = comprobar(mia);
  expect(r).toMatchObject({ bien: true, cabeza: { typ: "JWT", alg: "ES256" }, cuerpo: { aud: "https://web.push.apple.com", exp: ahora + 12 * 3600, sub: "https://crm.ejemplo.test" }, k: c.publica });
  // Se reusa un rato, no para otro servicio, y nunca una que vence pronto.
  expect(firma("https://web.push.apple.com/otra", c, ahora + 3600)).toBe(mia);
  expect(comprobar(firma("https://fcm.googleapis.com/x", c, ahora)).cuerpo.aud).toBe("https://fcm.googleapis.com");
  expect(comprobar(firma("https://web.push.apple.com/abc", c, ahora + 7 * 3600)).cuerpo.exp).toBe(ahora + 19 * 3600);
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  expect(comprobar(firma("https://updates.push.services.mozilla.com/x", c)).cuerpo.sub).toMatch(/^mailto:/);
});

it("sin clave, o con una que no sirve, no hay avisos pero tampoco un error", () => {
  for (const x of ["", "   ", "hola", "A".repeat(43), b(claveAvisos()).subarray(0, 20).toString("base64url")]) { process.env.AVISOS_CLAVE = x; expect(claves(), x).toBeNull(); }
  delete process.env.AVISOS_CLAVE;
  expect(claves()).toBeNull();
  for (let i = 0; i < 300; i++) { process.env.AVISOS_CLAVE = claveAvisos(); expect(claves()!.publica).toHaveLength(87); }
});

it("solo acepta direcciones de los servicios conocidos", () => {
  for (const x of ["https://fcm.googleapis.com/fcm/send/abc:123", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-by3p.notify.windows.com/w/?token=x", "https://web.push.apple.com/Qx"]) expect(direccionValida(x), x).toBe(true);
  for (const x of [
    "http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com.malo.test/x", "https://malo.test/fcm.googleapis.com", "https://yo:clave@fcm.googleapis.com/x", "https://push.apple.com.malo.test", "https://malopush.apple.com/x",
    "https://notify.windows.com@malo.test/", "http://127.0.0.1:5432/", "http://localhost:3000/", "https://169.254.169.254/latest/meta-data", "https://[::1]/", "https://10.0.0.1/", "file:///etc/passwd", "javascript:alert(1)", "", "x", null, 5, {}, `https://fcm.googleapis.com/${"a".repeat(2000)}`,
  ]) expect(direccionValida(x), String(x)).toBe(false);
  // El desvío para probar sirve solo contra esta máquina, aunque alguien lo configure mal.
  process.env.AVISOS_PRUEBA_URL = "http://127.0.0.1:9999";
  expect([direccionValida("http://127.0.0.1:9999/x"), direccionValida("http://127.0.0.1:9998/x")]).toEqual([true, false]);
  process.env.AVISOS_PRUEBA_URL = "http://10.0.0.1:80";
  expect(direccionValida("http://10.0.0.1:80/x")).toBe(false);
  delete process.env.AVISOS_PRUEBA_URL;
});

it("rechaza claves que no son de un navegador", () => {
  const bien = { direccion: "https://fcm.googleapis.com/x", clave: RFC.aparato.publica, secreto: RFC.secreto };
  expect(suscripcionValida(bien)).toBe(true);
  const fuera = Buffer.alloc(65, 7); fuera[0] = 4; // mide lo que tiene que medir, pero no es un punto de la curva
  for (const x of [null, undefined, "x", {}, { ...bien, clave: "" }, { ...bien, clave: "abc" }, { ...bien, clave: fuera.toString("base64url") }, { ...bien, secreto: "abc" }, { ...bien, clave: `${bien.clave}=` }, { ...bien, clave: { length: 87 } }, { ...bien, direccion: "https://malo.test" }]) expect(suscripcionValida(x), JSON.stringify(x)).toBe(false);
});
