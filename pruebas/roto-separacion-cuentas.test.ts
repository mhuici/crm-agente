import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceso } from "@/lib/acceso";
import { pool } from "@/lib/base";
import { admin } from "./base";

const SITIO = "https://crm.ejemplo.test";
beforeAll(() => { process.env.BETTER_AUTH_URL = SITIO; process.env.BETTER_AUTH_SECRET = "s".repeat(40); });
afterAll(() => pool("DATABASE_URL_AUTH").end());
let n = 0;
/** Como lo manda el navegador, o cualquiera que arme el pedido. */
const pedir = (ruta: string, cuerpo: object, cabeceras: Record<string, string> = {}) => acceso().handler(new Request(`${SITIO}/api/acceso${ruta}`, {
  method: "POST", body: JSON.stringify(cuerpo), headers: { "content-type": "application/json", origin: SITIO, "x-forwarded-for": `10.0.0.${++n}`, ...cabeceras },
}));
const CLAVE = "una-clave-larga";
const registrarse = async (name = "Ana") => {
  const correo = `r${++n}@ejemplo.test`, r = await pedir("/sign-up/email", { name, email: correo, password: CLAVE }), crudo = r.headers.getSetCookie();
  return { correo, id: (await r.json()).user.id as string, crudo, cookie: crudo.map((x) => x.split(";")[0]).join("; ") };
};
const guardado = async (id: string) => (await admin.query('select * from "user" where id = $1', [id])).rows[0];

describe("la cuenta de cada persona", () => {
  it("el nombre tiene un largo máximo aunque no se use la pantalla: lo ve el resto del equipo en cada mensaje", async () => {
    const p = await registrarse("N".repeat(500_000));
    expect((await guardado(p.id)).name).toHaveLength(80);
    expect((await pedir("/update-user", { name: "M".repeat(500_000), image: `https://x.example/${"f".repeat(500_000)}` }, { cookie: p.cookie })).status).toBe(200);
    expect(await guardado(p.id)).toMatchObject({ name: "M".repeat(80), image: null });
    await pedir("/update-user", { name: "Ana Pérez" }, { cookie: p.cookie });
    expect((await guardado(p.id)).name).toBe("Ana Pérez");
  });
  it("nadie se cambia el correo ni se da permisos desde ahí", async () => {
    const p = await registrarse(), otra = await registrarse();
    await pedir("/update-user", { name: "X", id: otra.id, emailVerified: true, role: "admin" }, { cookie: p.cookie });
    expect((await pedir("/update-user", { email: otra.correo }, { cookie: p.cookie })).status).toBe(400);
    expect((await pedir("/change-email", { newEmail: "nuevo@ejemplo.test" }, { cookie: p.cookie })).status).toBe(400);
    expect(await guardado(p.id)).toMatchObject({ email: p.correo, emailVerified: false });
    expect(await guardado(otra.id)).toMatchObject({ email: otra.correo, name: "Ana" });
  });
  it("la sesión viaja en una cookie que la página no puede leer y que solo sale por https", async () => {
    const p = await registrarse();
    expect(p.crudo.find((x) => x.includes("session_token"))).toMatch(/^__Secure-(?=.*; HttpOnly)(?=.*; Secure).*; SameSite=Lax/);
  });
  it("probar claves de a muchas a la vez no saltea el límite", async () => {
    const p = await registrarse(), ip = { "x-forwarded-for": "10.9.9.9" };
    const r = await Promise.all(Array.from({ length: 30 }, (_, i) => pedir("/sign-in/email", { email: p.correo, password: `mala-mala-${i}` }, ip)));
    expect(r.filter((x) => x.status !== 429).length).toBeLessThanOrEqual(3);
  });
  it("entrar no dice si el correo existe", async () => {
    const p = await registrarse(), como = async (email: string) => { const r = await pedir("/sign-in/email", { email, password: "mala-mala-mala" }); return [r.status, await r.text()]; };
    expect(await como(p.correo)).toEqual(await como("nadie-nunca@ejemplo.test"));
  });
});
