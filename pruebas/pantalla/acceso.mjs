import { execFileSync } from "node:child_process";
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver, BASE } from "./ayuda.mjs";

const b = await abrirNavegador();
const { p, correo } = await persona(b, { nombre: "Implementa", implementa: true });
const id = await negocio(p);
ver(await p.getByText(correo).isVisible(), "se ve en el equipo");
await p.fill("[name=monto]", "90000"); await p.getByRole("button", { name: "Guardar abono" }).click();
await p.getByText("Guardado").first().waitFor();
await p.selectOption("[name=rol]", "equipo"); await p.getByRole("button", { name: "Crear enlace de invitación" }).click();
const enlace = await p.getByLabel("Enlace de invitación").inputValue();
await sinDesborde(p, "ajustes"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "ajustes");

// Quien la hizo la abre para ver cómo quedó: no la gasta
await p.goto(new URL(enlace).pathname); await p.getByRole("button", { name: "Aceptar invitación" }).click(); await p.waitForURL(new RegExp(`/n/${id}`));

// Otra persona acepta la invitación y no ve ni ajustes ni abono
const { p: q } = await persona(b, { nombre: "Equipo", siguiente: new URL(enlace).pathname, ancho: 390 });
ver(q.url() === enlace, "después de registrarse vuelve a la invitación");
await q.waitForLoadState("networkidle"); await q.getByRole("button", { name: "Aceptar invitación" }).click(); await q.waitForURL(new RegExp(`/n/${id}`));
ver((await q.getByRole("link", { name: "Ajustes" }).count()) === 0, "el equipo no ve Ajustes");
ver((await q.goto(`/n/${id}/ajustes`)).status() === 404 || await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra a Ajustes");
// "No encontramos esa página" no alcanza: lo que la página llegó a armar puede viajar igual, escondido en la respuesta.
for (const [r, dice] of [["", correo], ["/embudo", "Etapas del embudo"], ["/agenda", "Quién atiende"], ["/agente", "Probar"], ["/whatsapp", "Phone number ID"], ["/cobros", "Cobrar la seña con Mercado Pago"]]) {
  const trae = async (x) => (await (await x.request.get(`/n/${id}/ajustes${r}`)).text()).includes(dice);
  ver((await trae(p)) && !(await trae(q)), `al equipo no le llega nada de Ajustes${r}`);
}
await q.goto("/"); ver(!(await q.textContent("body")).includes("90.000"), "el equipo no ve el abono"); await sinDesborde(q, "inicio");
await p.goto("/"); ver((await p.textContent("body")).includes("90.000"), "quien implementa ve el abono");

// Una cuenta ajena no entra por la dirección, y sin sesión va a Entrar
const { p: x } = await persona(b, { nombre: "Ajena" });
await x.goto(`/n/${id}/ajustes`); ver(await x.getByText("No encontramos esa página").isVisible(), "una cuenta ajena no entra");
await x.goto(new URL(enlace).pathname); ver(await x.getByText("La invitación venció").isVisible(), "la invitación sirve una vez");
const s = await b.newContext({ baseURL: BASE }).then((c) => c.newPage());
await s.goto(`/n/${id}`); ver(s.url().includes("/entrar"), "sin sesión pide entrar");
await s.goto("/entrar?siguiente=//malo.test"); await s.waitForLoadState("networkidle");
await s.fill("[name=correo]", correo); await s.fill("[name=clave]", "otra-clave-larga"); await s.click("button.primario");
await s.getByText("no coinciden").waitFor(); ver(true, "rechaza una clave equivocada");
ver((await s.inputValue("[name=correo]")) === correo, "no pierde lo escrito");
await s.fill("[name=clave]", "una-clave-larga"); await s.click("button.primario"); await s.waitForURL((u) => u.pathname === "/"); ver(new URL(s.url()).host === new URL(BASE).host, "no salta a otro sitio");
// Se olvidó la contraseña: el enlace lo hace quien instaló el CRM
const nueva = await b.newContext({ baseURL: BASE, viewport: { width: 360, height: 780 } }).then((c) => c.newPage());
await nueva.goto("/entrar"); ver(await nueva.getByText("Si te olvidaste la contraseña").isVisible(), "Entrar dice qué hacer si se olvidó la contraseña");
const poner = async (una, otra = una) => { await nueva.waitForLoadState("networkidle"); await nueva.getByLabel("Contraseña nueva").fill(una); await nueva.getByLabel("Repetila").fill(otra); await nueva.getByRole("button", { name: "Guardar" }).click(); };
const hecho = execFileSync("node", ["base/nueva-clave.mjs", correo], { encoding: "utf8", env: { ...process.env, BETTER_AUTH_URL: BASE } }).trim().split("\n").at(-1);
await nueva.goto("/clave"); await poner("clave-numero-dos"); await nueva.getByText("Este enlace venció").waitFor(); await sinDesborde(nueva, "clave");
await nueva.goto("about:blank"); await nueva.goto(hecho); await poner("clave-numero-dos", "clave-numero-tres"); await nueva.getByText("no son iguales").waitFor();
await poner("clave-numero-dos"); await nueva.waitForURL(/entrar/); await nueva.waitForLoadState("networkidle");
await nueva.fill("[name=correo]", correo); await nueva.fill("[name=clave]", "clave-numero-dos"); await nueva.click("button.primario"); await nueva.waitForURL((u) => u.pathname === "/"); ver(true, "elige otra contraseña y entra con ella");
await s.goto(`/n/${id}`); ver(s.url().includes("/entrar"), "y se cierra la sesión que había en otro aparato");
await sql("delete from negocio where id = $1", [id]);
await b.close(); cerrar();
