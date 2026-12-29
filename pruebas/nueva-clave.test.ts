import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { acceso } from "@/lib/acceso";
import { pool } from "@/lib/base";
import { admin } from "./base";

const SITIO = "https://crm.ejemplo.test";
beforeAll(() => { process.env.BETTER_AUTH_URL = SITIO; process.env.BETTER_AUTH_SECRET = "s".repeat(40); });
afterAll(() => pool("DATABASE_URL_AUTH").end());
let n = 0;
const pedir = (ruta: string, cuerpo: object) => acceso().handler(new Request(`${SITIO}/api/acceso${ruta}`, { method: "POST", body: JSON.stringify(cuerpo), headers: { "content-type": "application/json", origin: SITIO, "x-forwarded-for": `10.1.0.${++n}` } }));
const correr = async (correo: string) => execFileSync("node", ["base/nueva-clave.mjs", correo], { encoding: "utf8", env: { ...process.env, DATABASE_URL_ADMIN: `${inject("servidor")}/${(await admin.query("select current_database() as b")).rows[0].b}` } });
const enlace = (salida: string) => new RegExp(`${SITIO}/clave#(\\S+)`).exec(salida)![1];
const entra = async (email: string, password: string) => (await pedir("/sign-in/email", { email, password })).status;
const cambiar = async (token: string, newPassword: string) => (await pedir("/reset-password", { token, newPassword })).status;

it("quien se olvidó la contraseña elige otra con un enlace que sirve una sola vez", async () => {
  const [ana, beto] = ["ana@ejemplo.test", "beto@ejemplo.test"];
  for (const email of [ana, beto]) await pedir("/sign-up/email", { name: "Persona", email, password: "la-que-se-olvido" });
  const viejo = enlace(await correr("ANA@ejemplo.test")), t = enlace(await correr(ana));
  expect(await cambiar(viejo, "una-clave-nueva")).toBe(400); // el segundo anula al primero
  expect(await cambiar(t, "corta")).toBe(400);
  expect(await cambiar(t, "una-clave-nueva")).toBe(200);
  expect(await cambiar(t, "otra-clave-nueva")).toBe(400);
  // Quien la hubiera robado queda afuera: se cierran las sesiones que había.
  expect((await admin.query('select 1 from session s join "user" u on u.id = s."userId" where u.email = $1', [ana])).rowCount).toBe(0);
  expect([await entra(ana, "la-que-se-olvido"), await entra(ana, "una-clave-nueva"), await entra(beto, "la-que-se-olvido")]).toEqual([401, 200, 200]);
});
it("el enlace vence, y sin cuenta no hay enlace", async () => {
  const t = enlace(await correr("beto@ejemplo.test"));
  await admin.query(`update "verification" set "expiresAt" = now() - interval '1 minute'`);
  expect(await cambiar(t, "una-clave-nueva")).toBe(400);
  expect(await correr("nadie@ejemplo.test")).toBe("No hay ninguna cuenta con ese correo.\n");
});
it("desde afuera nadie puede pedir un enlace para la cuenta de otro", async () => {
  await admin.query('delete from "verification"');
  await pedir("/request-password-reset", { email: "beto@ejemplo.test", redirectTo: "/clave" });
  expect((await admin.query('select 1 from "verification"')).rowCount).toBe(0);
});
