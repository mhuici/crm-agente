// Lo que le pasa a una persona de verdad: se corta internet, se cierra la sesión, un toque mal dado, teclado y letra grande.
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const b = await abrirNavegador();
const { p, correo } = await persona(b, { nombre: "Implementa", implementa: true });
await p.goto("/nuevo"); ver((await p.locator("[name=base]").inputValue()) === "plantilla:estetica", "un negocio nuevo arranca con el rubro estética"); ver(!(await p.getByText("Una copia lleva").count()), "sin nada para copiar no habla de copias");
const id = await negocio(p); p.setDefaultTimeout(8000);
const ir = async (q, ruta) => { await q.goto(`/n/${id}/${ruta}`); await q.waitForLoadState("networkidle"); };
const d = p.getByRole("dialog"), foco = (q) => q.evaluate(() => document.activeElement?.textContent || document.activeElement?.tagName);
const visible = (l) => l.evaluate((e) => { const r = e.getBoundingClientRect(), v = e.closest("dialog")?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight }; return r.height > 0 && r.top >= v.top && r.bottom <= Math.min(v.bottom, innerHeight); });
const dia = (n) => p.getByRole("group", { name: n, exact: true }), abrirNuevo = () => p.getByRole("button", { name: "Nuevo contacto" }).click(), nombre = d.getByLabel("Nombre");
const caja = p.getByRole("textbox", { name: "Mensaje para Ana" }), sigue = async (que, t) => ver((await caja.inputValue({ timeout: 1000 }).catch(() => "")) === t, que);
const cortar = (si) => p.context().setOffline(si), salir = () => sql('delete from session where "userId" = (select id from "user" where email = $1)', [correo]);
// Para lo que sigue: Ana tiene turno hoy, y hay una tarea
const [k] = await sql("insert into contacto (negocio_id, nombre, etapa_id) select $1, 'Ana', id from etapa where negocio_id = $1 order by orden limit 1 returning id", [id]);
await sql("insert into turno (negocio_id, contacto_id, recurso_id, titulo, inicio, fin) select $1, $2, id, 'Limpieza', date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' + interval '10 hours', date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' + interval '11 hours' from recurso where negocio_id = $1", [id, k.id]);
await sql("insert into tarea (negocio_id, texto, vence_en) values ($1, 'Llamar a Beatriz', now() + interval '1 day')", [id]);
/** Cada parte se prueba aunque se haya roto la anterior. */
const parte = async (que, fn) => { try { await fn(); } catch (e) { ver(false, `${que}: ${e.message.split("\n")[0]}`); } await cortar(false); await p.unrouteAll({ behavior: "ignoreErrors" }); };

await parte("El abono se escribe como se escribe la plata", async () => {
  const monto = p.getByLabel("Lo que le cobrás por mes"), abono = async () => (await sql("select monto::float8 as m from abono where negocio_id = $1", [id]))[0]?.m;
  await monto.fill("90.000"); await p.getByRole("button", { name: "Guardar abono" }).click(); await p.getByText("Guardado", { exact: true }).waitFor();
  ver((await abono()) === 90000, `90.000 es noventa mil, no ${await abono()}`);
  await monto.fill("noventa"); await p.getByRole("button", { name: "Guardar abono" }).click(); await p.getByText("No se entiende el monto").waitFor(); ver((await abono()) === 90000, "un monto que no se entiende no cambia nada");
  ver((await p.getByRole("navigation", { name: "Ajustes" }).locator("[aria-current=page]").textContent()) === "Negocio y equipo", "el menú de Ajustes dice en qué parte se está");
});

await parte("Sacar a alguien pide confirmación", async () => {
  await sql(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, 'Romina', $2, false, now(), now())`, [`r-${id}`, `r-${id}@ejemplo.test`]); await sql("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [id, `r-${id}`]);
  const gente = async () => (await sql("select 1 from miembro where negocio_id = $1", [id])).length;
  await ir(p, "ajustes"); await p.getByRole("button", { name: "Sacar a Romina" }).click(); await d.getByText("Deja de entrar").waitFor(); ver((await gente()) === 2, "un solo toque no saca a nadie");
  await d.getByRole("button", { name: "Sacar", exact: true }).click(); await p.getByRole("button", { name: "Sacar a Romina" }).waitFor({ state: "detached" }); ver((await gente()) === 1, "confirmando, sí");
});

await parte("Servicios, se dice que quedó y el foco vuelve al botón", async () => {
  await ir(p, "ajustes/agenda");
  const nuevo = p.getByRole("button", { name: "Agregar un servicio" });
  await nuevo.click(); await p.getByLabel("Nombre", { exact: true }).fill("Limpieza"); await p.getByLabel("Precio en pesos").fill("38.000"); await p.getByRole("button", { name: "Agregar servicio" }).click();
  await p.getByText("Listo, quedó en la lista.").waitFor(); ver((await foco(p)).startsWith("Agregar un servicio") && await visible(p.getByText("Listo, quedó en la lista.")), `después de agregar un servicio el foco queda ahí, no en ${await foco(p)}`);
  await p.getByRole("button", { name: "Editar Limpieza" }).click(); await p.getByLabel("Minutos que dura").fill("45"); await p.keyboard.press("Enter"); await p.getByText("Listo, quedó guardado.").waitFor(); ver((await foco(p)).startsWith("Editar"), "y después de editarlo, en Editar");
});

await parte("Horarios con cambios", async () => {
  await p.setViewportSize({ width: 360, height: 740 });
  await dia("Lunes").getByRole("button", { name: "Agregar horario" }).click();
  ver(await visible(p.getByRole("button", { name: "Guardar horarios" })), "en el celular, con un cambio en el lunes se ve el botón de guardar");
  let pregunto = ""; p.once("dialog", (x) => { pregunto = x.message(); x.dismiss(); });
  await p.getByRole("link", { name: "Contactos" }).click(); await p.waitForTimeout(500);
  ver(pregunto.includes("sin guardar") && p.url().endsWith("/ajustes/agenda"), "irse con horarios sin guardar pregunta antes");
  await dia("Lunes").getByRole("button", { name: "Copiar a otros días" }).click(); await p.getByRole("checkbox", { name: "Martes" }).check(); await p.getByRole("button", { name: "Copiar", exact: true }).click(); ver((await foco(p)).startsWith("Copiar a otros días"), "después de copiar un día el foco queda en ese día");
  await dia("Martes").getByRole("button", { name: /^Quitar/ }).click(); ver((await foco(p)).startsWith("Agregar horario"), "y después de quitar un horario también");
});

await parte("Sin internet no se cae la pantalla", async () => {
  p.removeAllListeners("console"); // el navegador anota cada pedido cortado como error
  await cortar(true); await p.getByRole("button", { name: "Guardar horarios" }).click(); await p.getByText("No salió: no hay internet").waitFor({ timeout: 5000 }).catch(() => {});
  ver((await dia("Lunes").getByLabel("Lunes, desde").count()) === 1, "sin internet, guardar los horarios no borra lo cargado"); await cortar(false);
  if (!(await dia("Lunes").count())) await ir(p, "ajustes/agenda");
  await p.getByRole("button", { name: "Guardar horarios" }).click(); await p.getByText("Guardado", { exact: true }).waitFor();
  for (const [que, hacer] of [["marcar que no vino", async () => { await p.getByRole("button", { name: /Ana/ }).click(); await cortar(true); await d.getByRole("button", { name: "No vino" }).click(); }], ["tildar una tarea", async () => { await cortar(true); await p.getByRole("checkbox", { name: /Llamar a Beatriz/ }).click(); }]]) {
    await ir(p, "agenda"); await hacer(); await p.getByText("no hay internet").first().waitFor({ timeout: 5000 }).catch(() => {});
    ver(await p.getByText("no hay internet").count() > 0 && await p.getByRole("heading", { name: "Tareas" }).isVisible(), `sin internet, ${que} avisa y la agenda sigue ahí`); await cortar(false);
  }
});

await parte("Se guardó pero la respuesta se perdió", async () => {
  await ir(p, "contactos");
  await p.route("**/contactos*", async (r) => { if (r.request().method() !== "POST") return r.continue(); await r.fetch(); await r.abort(); });
  await abrirNuevo(); await nombre.fill("Perdida"); await d.getByRole("button", { name: "Agregar" }).click(); await d.getByRole("status").getByText("puede haberse guardado igual").waitFor({ timeout: 5000 }).catch(() => {});
  ver((await d.getByRole("status").textContent()).includes("puede haberse guardado igual") && (await sql("select 1 from contacto where negocio_id = $1 and nombre = 'Perdida'", [id])).length === 1, "si se perdió la respuesta avisa que puede haberse guardado");
});

await parte("La ventana no se cierra sola con algo escrito", async () => {
  await ir(p, "contactos"); await abrirNuevo(); await nombre.fill("Carolina Méndez");
  await d.getByLabel(/Teléfono/).fill("123"); await d.getByRole("button", { name: "Agregar" }).click(); await d.getByText("no parece válido").waitFor(); ver(await visible(d.getByText("no parece válido")), "en el celular el error de la ventana queda a la vista");
  await p.setViewportSize({ width: 1280, height: 800 });
  const c = await nombre.boundingBox(); await p.mouse.move(c.x + 200, c.y + 20); await p.mouse.down(); await p.mouse.move(20, c.y + 20, { steps: 5 }); await p.mouse.up(); ver(await d.isVisible(), "seleccionar un texto y soltar afuera no cierra la ventana");
  await p.mouse.click(20, 400); ver(await d.isVisible(), "tocar afuera con algo escrito tampoco");
  await d.getByLabel(/Teléfono/).fill("11 5555-1234"); await d.getByRole("button", { name: "Agregar" }).click(); await p.getByRole("status").getByRole("link", { name: "Carolina Méndez" }).waitFor(); ver(!(await d.isVisible()), "al guardar se cierra y dice a quién se agregó");
  await abrirNuevo(); await p.mouse.click(20, 400); ver(!(await d.isVisible()), "sin nada escrito, tocar afuera la cierra como siempre");
});

await parte("Con internet lento", async () => {
  await ir(p, "contactos"); await p.route("**/agenda?*", async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue().catch(() => {}); });
  await p.getByRole("link", { name: "Agenda" }).click(); await p.waitForTimeout(400); ver(await p.locator(".solapas a", { hasText: "Agenda" }).locator("[data-yendo]").count() === 1, "mientras carga, la solapa que se tocó queda marcada"); await p.waitForURL(/agenda/);
});

await parte("Letra al doble en el celular", async () => {
  await sql("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [id, `r-${id}`]); // tiene un correo largo
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, baseURL: new URL(p.url()).origin, isMobile: true, hasTouch: true, storageState: await p.context().storageState() }), q = await ctx.newPage();
  await q.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.cssText = "-webkit-text-size-adjust:200%;text-size-adjust:200%"; }));
  for (const r of ["ajustes", "agenda", "contactos", "ajustes/agenda"]) { await ir(q, r); ver(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `con la letra al doble, ${r} no se va de ancho`); }
  await ir(q, "agenda"); ver(await q.getByRole("button", { name: /Ana/ }).first().locator("span").first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "y la hora del turno no se encima con el nombre");
  await ctx.close();
});

await parte("Mover un turno a otro día con el teclado", async () => {
  await ir(p, "agenda"); await p.getByRole("button", { name: /Ana/ }).first().click(); await d.getByRole("button", { name: "Reprogramar" }).click();
  const [{ otro }] = await sql("select ((now() at time zone 'America/Argentina/Buenos_Aires')::date + 9)::text as otro");
  await d.getByLabel("Día").fill(otro); await d.getByLabel("Hora").fill("12:00"); await d.getByRole("button", { name: "Guardar el cambio" }).click(); await p.getByRole("button", { name: "Ver ese día" }).waitFor(); await p.waitForTimeout(300); ver((await foco(p)).includes("Turno cambiado"), "después de mover un turno el foco queda en el aviso");
});

await parte("Los chats se ponen al día solos", async () => {
  await sql("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado) values ($1, $2, '1', '+54 11 5555-0000', 'x')", [id, String(Date.now())]);
  const [v] = await sql("insert into conversacion (negocio_id, contacto_id, canal_id, ultimo_cliente_en, ultimo_en) select $1, $2, id, now(), now() from canal where negocio_id = $1 returning id", [id, k.id]);
  await sql("insert into mensaje (negocio_id, conversacion_id, autor, texto, estado) values ($1, $2, 'cliente', 'Hola', 'recibido')", [id, v.id]);
  await ir(p, `chats?contacto=${k.id}`);
  await caja.fill("Hola Ana, tengo lugar"); await p.route("**/n/**", (r) => r.abort()); await p.waitForTimeout(6500); await sigue("con la red caída el mensaje a medio escribir sigue en los chats", "Hola Ana, tengo lugar");
  await p.getByText("dejó de actualizarse").waitFor({ timeout: 8000 }).catch(() => {}); ver(await p.getByText("dejó de actualizarse").isVisible(), "y avisa que los chats dejaron de actualizarse"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "chats sin conexión"); await p.setViewportSize({ width: 1280, height: 850 });
  await p.unroute("**/n/**"); await p.getByText("dejó de actualizarse").waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); ver((await p.getByText("dejó de actualizarse").count()) === 0, "cuando vuelve, el aviso se va solo");
});

await parte("Sesión cerrada desde otro lado", async () => {
  await ir(p, "ajustes/agente"); const info = p.getByLabel("Información del negocio"), guardar = p.locator("form", { has: info }).getByRole("button", { name: "Guardar" });
  await info.fill("Estamos en Av. Siempreviva 742. ".repeat(5)); await salir(); await guardar.click();
  await p.getByText("Se cerró tu sesión").waitFor({ timeout: 5000 }).catch(() => {}); ver((await info.inputValue({ timeout: 1000 }).catch(() => "")).startsWith("Estamos"), "con la sesión cerrada, la información a medio escribir no se pierde");
  const [otra] = await Promise.all([p.context().waitForEvent("page"), p.getByRole("link", { name: "Entrar" }).click()]);
  await otra.waitForLoadState("networkidle"); await otra.fill("[name=correo]", correo); await otra.fill("[name=clave]", "una-clave-larga"); await otra.click("button.primario"); await otra.waitForURL((u) => u.pathname === "/"); await otra.close();
  await guardar.click(); await p.getByText("El agente ya lo usa").waitFor(); ver((await sql("select info from negocio where id = $1", [id]))[0].info.startsWith("Estamos"), "entrando en otra pestaña se guarda sin volver a escribir");
  await ir(p, `chats?contacto=${k.id}`); await caja.fill("Te espero el jueves"); await salir(); await p.waitForTimeout(6500); await sigue("con la sesión cerrada los chats no se van solos a Entrar", "Te espero el jueves"); ver(await p.getByText("esta pantalla dejó de actualizarse").isVisible(), "y dicen que la sesión se cerró");
  await p.getByRole("button", { name: "Mandar" }).click(); await p.getByRole("alert").getByText("Se cerró tu sesión").waitFor({ timeout: 5000 }).catch(() => {}); await sigue("y mandar avisa sin perder el mensaje", "Te espero el jueves");
});

await b.close();
cerrar();
