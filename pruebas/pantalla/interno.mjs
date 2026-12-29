// La barra del agente y el historial, en un navegador y con una IA de mentira que atiende en el puerto 3191.
// Servidor: ANTHROPIC_API_KEY=prueba ANTHROPIC_BASE_URL=http://127.0.0.1:3191 npx next dev -p 3103
// Con ANTHROPIC_API_KEY vacía, prueba en cambio que lo diga y que el resto siga andando.
import { createServer } from "node:http";
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver, BASE } from "./ayuda.mjs";

const FOTOS = process.env.FOTOS; // carpeta donde dejar capturas, si se quieren mirar
const foto = async (p, nombre) => { if (FOTOS) await p.screenshot({ path: `${FOTOS}/${nombre}.png`, fullPage: true }); };
const manana = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
const LARGA = "Mirá: <img src=x onerror=alert(1)>\n" + ["Ana Pérez, seña sin confirmar", "Bea Ruiz, pidió precio hace 9 días"].map((x) => `- ${x}`).join("\n") + `\n${"sinespacios".repeat(20)}`;
/** Por pedido: qué herramientas usa en la primera vuelta y qué contesta al final. */
const GUION = {
  "Cargá a Ana Pérez y agendame llamarla mañana": [[["crear_contacto", { nombre: "Ana Pérez", telefono: "11 5555-1234" }], ["crear_tarea", { texto: "Llamar a Ana", cuando: `${manana}T23:00`, contacto: "Ana" }]], "Listo, Ana quedó cargada y mañana te toca llamarla."],
  "Pasala a Atendida": [[["cambiar_contacto", { contacto: "Ana", etapa: "Atendida" }]], "Hecho."],
  "Agregá una etapa": [[["crear_etapa", { nombre: "Seña paga", despues_de: "Consulta" }]], "Agregué la etapa Seña paga."],
  "¿A quién tengo que llamar hoy?": [[["a_quien_llamar_hoy", {}]], LARGA],
};
const recibidos = [];
const ia = createServer((req, res) => {
  let t = ""; req.on("data", (x) => (t += x)).on("end", () => setTimeout(() => {
    const p = JSON.parse(t); recibidos.push(p);
    const pedido = p.messages[0].content.at(-1).text.replace("Pedido: ", ""), g = GUION[pedido];
    if (!g) return res.writeHead(400, { "content-type": "application/json" }).end('{"type":"error","error":{"type":"invalid_request_error","message":"no está en el guion"}}');
    const content = p.messages.length === 1 ? g[0].map(([name, input], i) => ({ type: "tool_use", id: `t${i}`, name, input })) : [{ type: "text", text: g[1] }];
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: p.model, content, stop_reason: p.messages.length === 1 ? "tool_use" : "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }));
  }, 900));
});
await new Promise((r) => ia.listen(+(process.env.PUERTO_IA ?? 3191), "127.0.0.1", r));

const b = await abrirNavegador();
const { p } = await persona(b, { nombre: "Caro", implementa: true });
const id = await negocio(p);
const caja = p.getByLabel("Pedile al agente"), salida = p.locator("header [role=status]");
const pedir = async (t) => { await caja.fill(t); await caja.press("Enter"); };
const listo = () => p.getByRole("button", { name: "Cerrar" }).waitFor();

await p.waitForLoadState("networkidle");
await pedir("Cargá a Ana Pérez y agendame llamarla mañana");
await listo().catch(() => {});
if ((await salida.textContent()).includes("no está conectado")) {
  ver(await p.getByText("El resto del CRM lo podés usar igual").isVisible(), "sin clave, lo dice");
  ver((await caja.inputValue()).startsWith("Cargá"), "sin clave, no pierde lo escrito");
  await p.goto(`/n/${id}/historial`); ver(await p.getByText("Todavía no hicieron nada").isVisible(), "sin clave, el resto anda");
  await sql("delete from negocio where id = $1", [id]); await b.close(); ia.close(); cerrar(); process.exit();
}
ver(await p.getByText("mañana te toca llamarla").isVisible(), "muestra la respuesta");
ver((await salida.locator("li").count()) === 2, "lista los dos cambios");
ver((await caja.inputValue()) === "", "deja la caja lista para otro pedido");
await foto(p, "respuesta-1280");

// Mientras el agente trabaja se ve, y el resto de la pantalla no espera
await caja.fill("Pasala a Atendida"); await p.getByRole("button", { name: "Hacelo" }).click();
await p.getByText("Trabajando en eso").waitFor();
ver(await p.getByRole("button", { name: "Haciéndolo…" }).isDisabled(), "no se puede mandar dos veces");
await foto(p, "trabajando-1280");
await p.fill("[name=rubro]", "Estética y spa"); await p.getByRole("button", { name: "Guardar", exact: true }).click();
await p.getByText("Guardado").first().waitFor();
ver(await p.getByText("Trabajando en eso").isVisible(), "guardar otra cosa no espera al agente");
await listo();
ver(await p.getByText("Pasó a Ana Pérez de Consulta a Atendida").isVisible(), "movió de etapa");
ver(JSON.stringify(recibidos.at(-1).messages[0]).includes("mañana te toca llamarla"), "manda la charla anterior");

// Historial: pasa de pantalla sin perder la respuesta, y se refresca solo
await p.getByRole("link", { name: "Historial" }).click(); await p.waitForURL(/historial/);
const items = p.locator("ol > li");
await items.first().waitFor();
ver((await items.count()) === 2, "un renglón por pedido");
ver((await items.last().textContent()).includes("Lo pidió Caro"), "dice quién lo pidió");
ver(await p.getByText("Hecho.").isVisible(), "la respuesta sigue al cambiar de pantalla");
await pedir("Agregá una etapa"); await p.getByText("Agregué la etapa").waitFor();
await p.waitForFunction(() => document.querySelectorAll("ol > li").length === 3).catch(() => {});
ver((await items.count()) === 3, "el historial se refresca solo después de un pedido");
await foto(p, "historial-1280");

// Deshacer desde la barra
await p.locator("header").getByRole("button", { name: "Deshacer" }).click();
await p.getByText("quedó todo como estaba antes").waitFor();
await items.first().getByText("Deshecho por Caro").waitFor();
ver((await sql("select 1 from etapa where negocio_id = $1 and nombre = 'Seña paga'", [id])).length === 0, "deshizo de verdad");
// El primero no se puede: Ana cambió de etapa después. Lo explica y no toca nada.
await items.last().getByRole("button", { name: "Deshacer" }).click();
await items.last().getByText("después cambió la etapa de Ana Pérez").waitFor();
ver((await sql("select 1 from contacto where negocio_id = $1", [id])).length === 1, "no borró nada");
await foto(p, "historial-no-se-puede-1280");
// Primero el nuevo, después el viejo: ahora sí
await items.nth(1).getByRole("button", { name: "Deshacer" }).click(); await items.nth(1).getByText("Deshecho por").waitFor();
await items.last().getByRole("button", { name: "Deshacer" }).click(); await items.last().getByText("Deshecho por").waitFor();
ver((await sql("select 1 from contacto where negocio_id = $1", [id])).length === 0, "en orden, se deshace todo");

// Sugerencias, texto que parece HTML y pantalla chica
await p.locator("header").getByRole("button", { name: "Cerrar" }).click();
ver(await caja.evaluate((x) => x === document.activeElement), "al cerrar vuelve a la caja");
await p.getByRole("button", { name: "¿A quién tengo que llamar hoy?" }).click();
await caja.press("Enter"); await p.getByText("seña sin confirmar").waitFor();
ver((await p.locator("header img").count()) === 0, "lo que contesta el agente es solo texto");
ver((await p.locator("header").getByRole("button", { name: "Deshacer" }).count()) === 0, "sin cambios no hay nada que deshacer");
await sinDesborde(p, "respuesta"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "respuesta"); await foto(p, "respuesta-360");
await p.locator("header").getByRole("button", { name: "Cerrar" }).click(); await sinDesborde(p, "historial"); await foto(p, "historial-360");
await p.emulateMedia({ colorScheme: "dark" }); await foto(p, "historial-360-oscuro");
for (const x of await p.locator("header button:visible, header input, main button").all()) ver((await x.boundingBox()).height >= 44, "se puede tocar con el dedo");
await pedir("algo que no está en el guion"); await p.getByText("La IA no aceptó el pedido").waitFor();
ver((await caja.inputValue()) === "algo que no está en el guion", "si falla no pierde lo escrito");

// El equipo no ve las ideas de quien administra, y nadie de afuera pide nada
const { p: x } = await persona(b, { nombre: "Ajena" });
const probar = (pagina, headers = {}) => pagina.request.post(`${BASE}/n/${id}/pedir`, { headers, data: { pedido: "¿A quién tengo que llamar hoy?", previos: [] } });
const ajena = await (await probar(x)).json(); ver(ajena.ok === false && ajena.error.includes("No tenés acceso"), "una cuenta ajena no puede pedir");
ver((await probar(p, { "sec-fetch-site": "cross-site" })).status() === 403, "otro sitio no puede pedir");
ver((await probar(await b.newContext().then((c) => c.newPage()))).status() === 401, "sin sesión no se puede pedir");
ver((await p.request.post(`${BASE}/n/${id}/pedir`, { data: { pedido: 3 } })).status() === 400, "un pedido roto se rechaza");
await sql("insert into miembro (negocio_id, usuario_id, rol) select $1, id, 'equipo' from \"user\" where name = 'Ajena' order by \"createdAt\" desc limit 1", [id]);
await x.goto(`/n/${id}/historial`);
ver((await x.getByRole("button", { name: /Agregá una etapa/ }).count()) === 0, "el equipo no ve ideas que no puede usar");
ver((await x.goto(`/n/${id}/historial?antes=cualquiera`)).status() === 200, "una página rara no rompe");
await sql("delete from negocio where id = $1", [id]);
await b.close(); ia.close(); cerrar();
