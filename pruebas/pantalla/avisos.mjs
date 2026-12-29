// Avisos al aparato, archivos de los clientes, búsqueda y respuestas rápidas, contra un WhatsApp y un servicio de avisos de mentira.
// El navegador de prueba no puede anotarse en un servicio de avisos de verdad: eso se reemplaza. El resto (la firma, el cifrado y lo que muestra el aparato) es lo real.
import { mkdirSync, readFileSync } from "node:fs";
import { avisosFalsos } from "../avisos-falso.mjs";
import { aviso, CLAVE, CUENTA, entrante, firmar, metaFalsa, NUMERO } from "../meta-falsa.mjs";
import { abrirNavegador, BASE, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const CAPTURAS = process.env.CAPTURAS;
if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
const foto = async (p, nombre) => { if (CAPTURAS) await p.screenshot({ path: `${CAPTURAS}/${nombre}.png` }); };
/** La misma pantalla en computadora y teléfono, en claro y en oscuro. */
const fotos = async (p, nombre) => {
  for (const ancho of [1280, 360]) for (const tema of ["light", "dark"]) { await p.setViewportSize({ width: ancho, height: ancho === 360 ? 780 : 850 }); await p.emulateMedia({ colorScheme: tema }); await p.waitForTimeout(250); await sinDesborde(p, `${nombre} ${tema}`); await foto(p, `${nombre}-${ancho}-${tema}`); }
  await p.setViewportSize({ width: 1280, height: 850 }); await p.emulateMedia({ colorScheme: "light" });
};
const chicos = (p, donde) => p.evaluate((d) => [...document.querySelectorAll(d)].flatMap((x) => [...x.querySelectorAll("button, a, input, textarea, summary, audio, video")]).filter((e) => e.checkVisibility() && !(e.matches("input[type=checkbox]") && e.closest("label")) && Math.round(e.getBoundingClientRect().height) < 44).map((e) => `${e.tagName} ${e.textContent.slice(0, 30)} ${Math.round(e.getBoundingClientRect().height)}`), donde);

const meta = await metaFalsa(+(process.env.PUERTO_WHATSAPP ?? 3192)), push = await avisosFalsos(+(process.env.PUERTO_AVISOS ?? 3194)), b = await abrirNavegador();
const entra = async (nombre, ...mensajes) => { const c = JSON.stringify(aviso({ mensajes, nombre })); return fetch(`${BASE}/api/whatsapp`, { method: "POST", body: c, headers: { "x-hub-signature-256": firmar(c) } }); };
const archivo = (tipo, id, mime, de, extra = {}) => entrante({ type: tipo, [tipo]: { id, mime_type: mime, ...extra } }, de);
/** Hasta que llegue lo que se espera al servicio de avisos. */
const llegan = async (n) => { for (let i = 0; i < 50 && push.recibidos.length < n; i++) await new Promise((r) => setTimeout(r, 100)); return push.vistos(); };
const anotarse = (a) => {
  const hecha = () => (localStorage.anotado ? { endpoint: a.direccion, options: { applicationServerKey: Uint8Array.from(JSON.parse(localStorage.anotado)).buffer }, toJSON: () => ({ endpoint: a.direccion, keys: { p256dh: a.clave, auth: a.secreto } }), unsubscribe: async () => { localStorage.removeItem("anotado"); return true; } } : null);
  PushManager.prototype.getSubscription = async () => hecha();
  PushManager.prototype.subscribe = async (o) => { if (!o.userVisibleOnly || o.applicationServerKey.length !== 65) throw new Error("mal pedido"); localStorage.anotado = JSON.stringify([...o.applicationServerKey]); return hecha(); };
};
const MP3 = Buffer.concat(Array.from({ length: 120 }, () => Buffer.concat([Buffer.from("fffb9000", "hex"), Buffer.alloc(413)]))); // tres segundos de silencio
let id;
try {
  await sql("delete from canal where numero_id = $1", [NUMERO]);
  const { p } = await persona(b, { nombre: "Implementa", implementa: true }), ctx = p.context(), a = push.aparato();
  await ctx.addInitScript(anotarse, a);
  id = await negocio(p, "Estética de prueba");
  await p.goto(`/n/${id}/ajustes/whatsapp`); await p.waitForLoadState("networkidle");
  await p.fill("[name=numero_id]", NUMERO); await p.fill("[name=cuenta_id]", CUENTA); await p.fill("[name=clave]", CLAVE); await p.getByRole("button", { name: "Comprobar y conectar" }).click(); await p.getByText("Número conectado").waitFor();
  await sql("update negocio set agente_activo = false where id = $1", [id]);

  // Prender los avisos
  await p.goto("/"); await p.getByRole("link", { name: "Avisos" }).click(); await p.waitForURL(/avisos/);
  const prender = p.getByRole("button", { name: "Prender avisos en este aparato" }); await prender.waitFor(); await fotos(p, "01-apagado");
  await prender.click(); await p.getByText("Los avisos están bloqueados").waitFor(); ver(!push.recibidos.length, "sin permiso dice qué hacer"); await fotos(p, "02-bloqueado");
  await ctx.grantPermissions(["notifications"], { origin: BASE }); await p.reload();
  await prender.click(); await p.getByText("Este aparato te avisa.").waitFor();
  ver(await p.getByRole("checkbox", { name: "Estética de prueba" }).isChecked(), "arranca con todos los negocios elegidos");
  await fotos(p, "03-prendido"); ver(!(await chicos(p, "main")).length, `avisos, para tocar: ${await chicos(p, "main")}`);

  // El de prueba, hasta que el aparato lo muestra
  const cdp = await ctx.newCDPSession(p); let registro; cdp.on("ServiceWorker.workerRegistrationUpdated", (x) => { registro = x.registrations.at(-1)?.registrationId ?? registro; }); await cdp.send("ServiceWorker.enable");
  const entregar = async (dato) => { await cdp.send("ServiceWorker.deliverPushMessage", { origin: BASE, registrationId: registro, data: typeof dato === "string" ? dato : JSON.stringify(dato) }); await p.waitForTimeout(400); };
  const muestra = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ titulo: n.title, texto: n.body, tag: n.tag, ir: n.data.ir, callada: n.silent })));
  await p.getByRole("button", { name: "Mandarme uno de prueba" }).click(); await p.getByText("Mandado.").waitFor();
  const [deprueba] = await llegan(1); ver(deprueba?.titulo === "Aviso de prueba", "el de prueba llega cifrado y se puede abrir");
  await entregar(deprueba); ver((await muestra())[0]?.titulo === "Aviso de prueba", "el aparato lo muestra");
  push.limpiar();

  // Un cliente escribe: aviso y número en la solapa, desde otra pantalla
  await p.goto(`/n/${id}/agenda`); await p.waitForLoadState("networkidle"); const titulo = await p.title();
  await entra("Mirta Secreta", entrante("Tengo una duda privada", "5491155551111"));
  const [real] = await llegan(1), k1 = (await sql("select contacto_id from conversacion where negocio_id = $1", [id]))[0].contacto_id;
  ver(real?.texto === "Te escribieron. Alguien espera tu respuesta." && real.titulo === "Estética de prueba" && !/Mirta|duda/.test(JSON.stringify(real)), "avisa sin decir quién ni qué");
  await entregar(real); const vista = (await muestra()).find((x) => x.tag === k1); ver(vista?.ir === `${BASE}/n/${id}/chats?contacto=${k1}` && !vista.callada, "se muestra con sonido y lleva a la charla");
  const solapa = p.getByRole("navigation").getByRole("link", { name: /^Chats/ });
  await p.waitForFunction(() => document.title.startsWith("(1) "), null, { timeout: 25000 }); ver((await solapa.innerText()).includes("1") && (await p.title()) === `(1) ${titulo}`, "el número aparece solo en la solapa y en la pestaña"); await foto(p, "04-solapa");
  await p.getByRole("link", { name: "Contactos" }).click(); await p.waitForURL(/contactos/); await p.waitForFunction(() => /^\(1\) .*ontactos/.test(document.title), null, { timeout: 5000 }); ver(true, "al cambiar de solapa el título conserva el número");

  // Tocar el aviso
  const sw = ctx.serviceWorkers()[0];
  const tocar = (ir) => sw.evaluate(async (ir) => {
    const hecho = [], abrir = self.clients.openWindow, foco = WindowClient.prototype.focus;
    self.clients.openWindow = async (u) => { hecho.push(`abre ${u}`); }; WindowClient.prototype.focus = async function () { hecho.push(`va a ${this.url}`); };
    await self.registration.showNotification("x", { tag: "tocar", data: { ir } });
    const [n] = await self.registration.getNotifications({ tag: "tocar" }), e = new NotificationEvent("notificationclick", { notification: n });
    self.dispatchEvent(e); await new Promise((r) => setTimeout(r, 300));
    self.clients.openWindow = abrir; WindowClient.prototype.focus = foco;
    return hecho.join();
  }, ir);
  ver((await tocar(real.ir)) === `abre ${BASE}${real.ir}`, "tocarlo abre esa charla");
  ver((await tocar("https://malo.test/x")) === `abre ${BASE}/`, "un aviso no puede llevar a otro sitio");
  await p.goto(real.ir); await p.getByRole("textbox", { name: /Mensaje para/ }).waitFor(); await p.waitForLoadState("networkidle");
  ver((await tocar(real.ir)) === `va a ${BASE}${real.ir}`, "si ya está abierta, va a esa ventana");
  await p.waitForFunction(async (t) => !(await (await navigator.serviceWorker.ready).getNotifications({ tag: t })).length, k1, { timeout: 5000 }); ver(true, "abrir la charla saca su aviso");
  await p.waitForFunction(() => !document.title.startsWith("("), null, { timeout: 9000 }); ver(true, "leída, el número se va");
  await p.bringToFront(); await p.getByRole("textbox", { name: /Mensaje para/ }).click(); await entregar(real); ver(!(await muestra()).some((x) => x.tag === k1), "con la charla adelante no queda un aviso");
  await entregar("esto no es un aviso"); ver((await muestra()).some((x) => x.texto === "Alguien espera una respuesta."), "uno que no se entiende se muestra igual");

  // Archivos
  const png = readFileSync("public/icono-512.png");
  Object.assign(meta.archivos, { 101: { datos: png }, 102: { datos: MP3, tramos: true }, 103: { datos: Buffer.from("%PDF-1.4 prueba") }, 104: { datos: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') }, 105: { datos: Buffer.from("no es un video") } });
  await entra("Mirta Secreta", archivo("image", "101", "image/png", "5491155551111", { caption: "así lo quiero" }), archivo("audio", "102", "audio/mpeg", "5491155551111", { voice: true }), archivo("document", "103", "application/pdf", "5491155551111", { filename: "Receta de la doctora con un nombre muy pero muy largo que no entra.pdf" }));
  const hilo = p.getByRole("log"), imagen = hilo.getByRole("img", { name: /Imagen de Mirta/ }); await imagen.waitFor({ timeout: 9000 });
  await p.waitForFunction(() => { const i = document.querySelector("[role=log] img"); return i?.complete && i.naturalWidth === 512; }); ver((await imagen.boundingBox()).height <= 262, "la foto se ve con un tamaño contenido");
  ver(!meta.pedidos.some((x) => x.ruta === "/102"), "el audio no se pide hasta darle play");
  ver(await hilo.locator("audio").evaluate(async (x) => { x.muted = true; await x.play(); await new Promise((r) => setTimeout(r, 300)); const s = x.currentTime; x.currentTime = 2; await new Promise((r) => x.addEventListener("seeked", r, { once: true })); return s > 0 && x.duration > 2 && x.currentTime >= 2; }), "el audio suena y se puede adelantar");
  ver(meta.pedidos.some((x) => x.ruta === "/bajar/102"), "el audio salió de WhatsApp");
  await hilo.evaluate((x) => x.scrollTo(0, x.scrollHeight)); await fotos(p, "05-archivos"); ver(!(await chicos(p, "[role=log]")).length, `archivos, para tocar: ${await chicos(p, "[role=log]")}`);
  await imagen.click(); const grande = p.getByRole("dialog"); await grande.getByRole("img").waitFor(); await fotos(p, "06-foto-grande"); await p.keyboard.press("Escape"); ver(!(await grande.isVisible()), "se cierra con Escape");
  const bajar = async (cual) => { const [d] = await Promise.all([p.waitForEvent("download"), cual.click()]); return [d.suggestedFilename(), readFileSync(await d.path()).toString("latin1")]; };
  const [nombre, dentro] = await bajar(hilo.getByRole("link", { name: /Bajar Receta/ })); ver(/^Receta de la doctora.*\.pdf$/.test(nombre) && dentro === "%PDF-1.4 prueba", `el documento se baja con su nombre: ${nombre}`);
  ver(p.url().includes("contacto="), "bajar no saca de la charla");
  await entra("Mirta Secreta", archivo("document", "104", "image/svg+xml", "5491155551111", { filename: "logo.svg" }), archivo("video", "105", "video/mp4", "5491155551111"), archivo("image", "199", "image/jpeg", "5491155551111"));
  await hilo.getByText("No es un tipo de archivo habitual").waitFor({ timeout: 9000 }); ver((await bajar(hilo.getByRole("link", { name: "Bajar logo.svg" })))[0] === "logo.svg", "un SVG se baja, no se abre");
  const directo = await p.request.get(await hilo.getByRole("link", { name: "Bajar logo.svg" }).getAttribute("href")); ver(directo.headers()["content-type"] === "application/octet-stream" && /sandbox/.test(directo.headers()["content-security-policy"]) && /^nosniff/.test(directo.headers()["x-content-type-options"]), "y sale sin poder ejecutarse");
  const suelta = await ctx.newPage(); await suelta.goto(await imagen.getAttribute("src")); ver(await suelta.evaluate(() => { try { return !localStorage; } catch { return true; } }), "una foto abierta suelta no llega a lo que guarda el CRM"); await suelta.close();
  await hilo.getByText("Este archivo ya no está. WhatsApp los guarda 7 días.").waitFor({ timeout: 9000 }); ver(true, "lo que WhatsApp ya borró lo dice");
  await hilo.locator("video").evaluate((x) => x.play().catch(() => {})); await hilo.getByText("Este navegador no puede mostrarlo").waitFor({ timeout: 9000 }); ver(true, "lo que el navegador no puede mostrar lo dice"); await foto(p, "07-fallas");
  await sql("update mensaje set creado_en = now() - interval '8 days' where negocio_id = $1 and adjunto->>'id' = '103'", [id]); const antes = meta.pedidos.length;
  await p.reload(); await hilo.getByText("El archivo ya no está. WhatsApp los guarda 7 días.").waitFor(); ver(!meta.pedidos.slice(antes).some((x) => x.ruta === "/103"), "lo que ya venció ni se pide");

  // Respuestas rápidas
  const caja = p.getByRole("textbox", { name: /Mensaje para/ }); await p.waitForLoadState("networkidle");
  await p.getByRole("button", { name: "Crear respuestas rápidas" }).click(); const cuadro = p.getByRole("dialog");
  for (const [t, x] of [["Dirección", "Hola {nombre}, estamos en Calle 123."], ["Precios", "Te paso los precios."], ["Horarios de atención", "Atendemos de lunes a viernes de 9 a 18."], ["Cómo llegar", "Estamos a dos cuadras de la estación."]]) { await cuadro.getByLabel("Nombre corto").last().fill(t); await cuadro.getByLabel("Texto").last().fill(x); await cuadro.getByRole("button", { name: "Agregar" }).click(); await cuadro.getByRole("listitem").getByText(t, { exact: true }).waitFor(); }
  await fotos(p, "08-rapidas-editar"); ver(!(await chicos(p, "dialog[open]")).length, `respuestas, para tocar: ${await chicos(p, "dialog[open]")}`);
  await cuadro.getByRole("button", { name: "Cambiar Precios" }).click(); await cuadro.getByLabel("Texto").first().fill("La limpieza sale $ 20.000."); await foto(p, "09-rapidas-cambiar"); await cuadro.getByRole("button", { name: "Guardar" }).click(); await cuadro.getByText("La limpieza sale $ 20.000.").waitFor();
  await cuadro.getByRole("button", { name: "Cambiar Cómo llegar" }).click(); await cuadro.getByRole("button", { name: "Borrar" }).click(); await cuadro.getByText("Cómo llegar").waitFor({ state: "detached" }); await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Dirección", exact: true }).click(); ver((await caja.inputValue()) === "Hola Mirta, estamos en Calle 123.", "la respuesta rápida entra con el nombre, sin mandarse");
  await p.getByRole("button", { name: "Precios", exact: true }).click(); ver((await caja.inputValue()) === "Hola Mirta, estamos en Calle 123. La limpieza sale $ 20.000." && await caja.evaluate((e) => e === document.activeElement), "la segunda se suma y deja escribiendo"); await fotos(p, "10-rapidas");
  ver(!meta.mandados.length, "nada salió sin tocar Mandar"); await caja.fill("");

  // Buscar
  await entra("Raúl Gómez", entrante("Hola", "5491166662222")); await entra("Persona con un nombre larguísimo que no entra", entrante("Buenas", "5491177773333"));
  await p.goto(`/n/${id}/chats`); await p.waitForLoadState("networkidle"); const lista = p.getByRole("navigation", { name: "Charlas" }), buscar = p.getByRole("searchbox"); await lista.getByRole("link", { name: /Raúl/ }).waitFor();
  await p.getByRole("link", { name: "Avisos prendidos en este aparato" }).waitFor(); ver(true, "en Chats dice que están prendidos"); await fotos(p, "11-lista");
  await buscar.fill("gomez"); await lista.getByRole("link", { name: /Mirta/ }).waitFor({ state: "detached" }); ver(await lista.getByRole("link", { name: /Raúl/ }).isVisible(), "busca por nombre sin acentos");
  await lista.getByRole("link", { name: /Raúl/ }).click(); await p.waitForURL(/contacto=/); ver(p.url().includes("q=gomez") && (await buscar.inputValue()) === "gomez", "abrir una no pierde la búsqueda");
  await buscar.fill("5555-1111"); await lista.getByRole("link", { name: /Mirta/ }).waitFor(); ver(true, "busca por teléfono"); ver(await p.getByRole("textbox", { name: "Mensaje para Raúl Gómez" }).isVisible(), "y no cierra la charla abierta");
  await buscar.fill("nadie así"); await p.getByText("No hay charlas con “nadie así”.").waitFor(); await foto(p, "12-sin-resultados"); ver(await p.getByRole("link", { name: "Buscar en Contactos" }).isVisible(), "si no hay, manda a Contactos");
  await buscar.fill(""); await lista.getByRole("link", { name: /Mirta/ }).waitFor(); ver(!p.url().includes("q="), "al borrar vuelven todas");

  // iPhone sin el CRM en la pantalla de inicio
  const iphone = await b.newContext({ viewport: { width: 360, height: 780 }, baseURL: BASE, locale: "es-AR", storageState: await ctx.storageState(), userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1" });
  await iphone.addInitScript(() => { delete window.PushManager; }); const i = await iphone.newPage(); await i.goto("/avisos"); await i.getByText("agregás el CRM a la pantalla de inicio").waitFor(); ver(true, "en iPhone explica cómo agregarlo"); await sinDesborde(i, "iphone"); await foto(i, "13-iphone"); await iphone.close();
  const m = await (await p.request.get("/manifest.webmanifest")).json(); ver(m.display === "standalone" && (await Promise.all(m.icons.map(async (x) => (await p.request.get(x.src)).headers()["content-type"]))).every((x) => x === "image/png"), "se puede agregar a la pantalla de inicio");

  // Alguien de afuera no ve archivos ni números
  const { p: ajena } = await persona(b, { nombre: "Ajena" }), src = await sql("select id from mensaje where negocio_id = $1 and adjunto->>'id' = '101'", [id]);
  ver((await ajena.request.get(`/n/${id}/chats/adjunto/${src[0].id}`)).status() === 404 && (await ajena.request.get(`/n/${id}/chats/esperando`)).status() === 404, "alguien de otro negocio no puede pedir archivos");

  // Elegir negocios, apagar, y salir
  await p.goto("/avisos"); const casilla = p.getByRole("checkbox", { name: "Estética de prueba" }); await casilla.uncheck(); await p.getByText("no te va a llegar nada").waitFor(); await p.getByText("Guardado.").waitFor();
  ver((await sql("select 1 from suscripcion where negocio_id = $1", [id])).length === 0, "sin elegir el negocio no queda anotado");
  await p.reload(); await prender.click(); await casilla.waitFor(); await p.getByRole("button", { name: "Apagar en este aparato" }).click(); await p.getByText("Apagados en este aparato.").waitFor(); ver(await prender.isVisible() && !(await p.evaluate(() => localStorage.anotado)), "se apagan");
  await prender.click(); await casilla.waitFor(); await p.goto("/"); await p.waitForLoadState("networkidle"); await p.getByRole("button", { name: "Salir" }).click(); await p.waitForURL(/entrar/); ver(!(await p.evaluate(() => localStorage.anotado)), "al salir, el aparato deja de avisar");
} catch (e) { ver(false, `se cortó: ${e.message.slice(0, 700)}`); }
if (id) await sql("delete from negocio where id = $1", [id]);
await b.close(); await meta.cerrar(); await push.cerrar(); cerrar();
