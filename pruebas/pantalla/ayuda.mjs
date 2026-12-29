// Ayudas para probar en un navegador de verdad contra `next dev` o `next start` y la base de .env.local.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { chromium } from "playwright";

process.loadEnvFile?.(".env.local");
export const BASE = process.env.BASE_URL ?? "http://localhost:3000";
export const sql = async (q, v = []) => { const c = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN }); await c.connect(); try { return (await c.query(q, v)).rows; } finally { await c.end(); } };

const fallas = [];
let bien = 0;
export function ver(ok, que) { if (ok) bien++; else { fallas.push(que); console.log("FALLA:", que); } }
export function cerrar() { console.log(`${bien} bien, ${fallas.length} fallas`); process.exitCode = fallas.length ? 1 : 0; }

/** Registra a alguien por la pantalla y devuelve su página ya adentro. Anota los errores de consola. */
export async function persona(navegador, { nombre = "Prueba", implementa = false, siguiente = "", ancho = 1280 } = {}) {
  const correo = `${randomBytes(5).toString("hex")}@ejemplo.test`;
  await sql('delete from "rateLimit"'); // las pruebas se registran muy seguido
  const ctx = await navegador.newContext({ viewport: { width: ancho, height: 850 }, baseURL: BASE, locale: "es-AR" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => ver(false, `error en la página: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/status of (401|404|410|422|429)/.test(m.text())) ver(false, `consola: ${m.text().slice(0, 300)}`); });
  await p.goto(`/registro${siguiente ? `?siguiente=${encodeURIComponent(siguiente)}` : ""}`);
  await p.waitForLoadState("networkidle");
  await p.fill("[name=nombre]", nombre); await p.fill("[name=correo]", correo); await p.fill("[name=clave]", "una-clave-larga");
  await p.click("button.primario");
  await p.waitForURL((u) => !u.pathname.startsWith("/registro"));
  if (implementa) { await sql('insert into implementador (usuario_id) select id from "user" where email = $1', [correo]); await p.reload(); }
  return { p, correo };
}
export async function negocio(p, nombre = "Estética de prueba", plantilla = "estetica") {
  await p.goto("/nuevo"); await p.waitForLoadState("networkidle");
  await p.fill("[name=nombre]", nombre); await p.selectOption("[name=base]", `plantilla:${plantilla}`); await p.click("button.primario");
  await p.waitForURL(/\/n\/[0-9a-f-]{36}\/resumen/);
  ver(await p.getByText("falta:").isVisible(), "un negocio nuevo dice qué falta para arrancar");
  const id = p.url().split("/")[4]; await p.goto(`/n/${id}/ajustes`);
  return id;
}
export const sinDesborde = async (p, donde) => ver(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${donde}: se va de ancho en ${p.viewportSize().width} px`);
// CHROMIUM: ruta de un navegador ya instalado, si no se usa el de Playwright.
export const abrirNavegador = () => chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
