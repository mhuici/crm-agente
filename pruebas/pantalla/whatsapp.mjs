// Chats y conexión de WhatsApp contra un WhatsApp de mentira. El servidor va con:
// WHATSAPP_API_URL=http://127.0.0.1:3192 WHATSAPP_APP_SECRET=secreto-de-prueba WHATSAPP_VERIFY_TOKEN=verificar npx next dev -p 3105
import { mkdirSync } from "node:fs";
import { aviso, CLAVE, CUENTA, entrante, firmar, metaFalsa, NUMERO } from "../meta-falsa.mjs";
import { abrirNavegador, BASE, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const CAPTURAS = process.env.CAPTURAS;
if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
const foto = async (p, nombre) => { if (CAPTURAS) await p.screenshot({ path: `${CAPTURAS}/${nombre}.png` }); };
const meta = await metaFalsa(+(process.env.PUERTO_WHATSAPP ?? 3192));
const b = await abrirNavegador();
const entra = async (...mensajes) => { const c = JSON.stringify(aviso({ mensajes, nombre: mensajes[0].nombre ?? "Clienta de prueba" })); return (await fetch(`${BASE}/api/whatsapp`, { method: "POST", body: c, headers: { "x-hub-signature-256": firmar(c) } })).status; };
const estado = async (id, status, extra = {}) => { const c = JSON.stringify(aviso({ estados: [{ id, status, ...extra }] })); await fetch(`${BASE}/api/whatsapp`, { method: "POST", body: c, headers: { "x-hub-signature-256": firmar(c) } }); };
let id;
try {
  await sql("delete from canal where numero_id = $1", [NUMERO]);
  const { p } = await persona(b, { nombre: "Implementa", implementa: true });
  id = await negocio(p);
  const cuerpo = () => p.textContent("body");

  // Sin conectar
  await p.goto(`/n/${id}/chats`); ver((await cuerpo()).includes("Todavía no hay un número de WhatsApp conectado"), "avisa que falta conectar"); await foto(p, "01-chats-vacio");
  await p.getByRole("link", { name: "Conectarlo" }).click(); await p.waitForURL(/ajustes\/whatsapp/); await p.waitForLoadState("networkidle");
  ver((await p.getByLabel("Dirección para los avisos").inputValue()).endsWith("/api/whatsapp"), "muestra la dirección del webhook");
  await foto(p, "02-conectar");
  await p.fill("[name=numero_id]", NUMERO); await p.fill("[name=cuenta_id]", CUENTA); await p.fill("[name=clave]", "una-clave-que-ya-no-sirve");
  await p.getByRole("button", { name: "Comprobar y conectar" }).click(); await p.getByText("venció").waitFor(); ver((await p.inputValue("[name=numero_id]")) === NUMERO, "con la clave mal no pierde lo escrito");
  await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "conectar"); await foto(p, "03-conectar-360"); await p.setViewportSize({ width: 1280, height: 850 });
  await p.fill("[name=clave]", CLAVE); await p.getByRole("button", { name: "Comprobar y conectar" }).click();
  await p.getByText("Número conectado").waitFor(); ver((await cuerpo()).includes("+54 9 11 5550-0000"), "muestra el número conectado");
  ver(!(await p.content()).includes(CLAVE), "la clave no vuelve a la pantalla");
  await p.reload(); await p.waitForLoadState("networkidle"); ver(!(await p.content()).includes(CLAVE), "la clave no está en la página al recargar"); await foto(p, "04-conectado");

  // Entran mensajes
  await sql("update negocio set agente_activo = false where id = $1", [id]);
  await p.goto(`/n/${id}/chats`); await p.waitForLoadState("networkidle");
  ver((await entra(entrante("Hola, ¿cuánto sale la limpieza?"))) === 200, "el aviso se acepta");
  await p.getByRole("link", { name: /Clienta de prueba/ }).waitFor({ timeout: 9000 }); ver(true, "la charla aparece sola");
  await entra({ ...entrante("Buenas", "5491155552222"), nombre: "Persona con un nombre larguísimo que no entra en un renglón" });
  await entra({ ...entrante({ type: "audio", audio: { voice: true } }, "5491155553333"), nombre: "Alguien más" });
  await p.waitForTimeout(5500); await foto(p, "05-lista");
  await p.getByRole("link", { name: /Clienta de prueba/ }).click(); await p.waitForURL(/contacto=/);
  const caja = p.getByRole("textbox", { name: /Mensaje para/ }); await caja.waitFor();
  ver((await cuerpo()).includes("El agente está apagado"), "dice que el agente está apagado");
  await p.waitForFunction(() => !document.querySelector("nav[aria-label=Charlas] a[aria-current] [class*=sinLeer]"), null, { timeout: 9000 }); ver(true, "abrirla la marca leída");

  // Escribir sin perder lo escrito cuando se actualiza
  await caja.fill("Hola, ¿cómo estás? Te paso"); await entra(entrante("¿Hola?")); await p.getByRole("log").getByText("¿Hola?").waitFor({ timeout: 9000 });
  ver((await caja.inputValue()) === "Hola, ¿cómo estás? Te paso", "al actualizarse no pierde lo escrito");
  ver(await caja.evaluate((e) => e === document.activeElement), "ni el foco");
  await caja.press("End"); await caja.type(" el precio."); await caja.press("Shift+Enter"); await caja.type("Son $ 20.000."); await caja.press("Enter");
  await p.getByRole("log").getByText("Son $ 20.000.").waitFor(); await p.waitForFunction(() => document.querySelector("textarea").value === ""); ver(true, "Enter manda y vacía el casillero");
  await p.getByText("· Enviado").waitFor({ timeout: 9000 }); ver(meta.mandados.length === 1 && meta.mandados[0].text.body === "Hola, ¿cómo estás? Te paso el precio.\nSon $ 20.000.", "sale una sola vez, con los renglones");
  const [{ externo_id }] = await sql("select externo_id from mensaje where negocio_id = $1 and autor = 'persona'", [id]);
  await estado(externo_id, "read"); await p.getByText("· Leído").waitFor({ timeout: 9000 }); ver((await cuerpo()).includes("Atiende una persona"), "la charla pasó a la persona");
  await entra(entrante({ type: "image", image: { caption: "así lo quiero" } }), entrante({ type: "location", location: { latitude: -34.6, longitude: -58.4, name: "Consultorio" } }));
  await p.getByText("Imagen: así lo quiero").waitFor({ timeout: 9000 });
  // Un mensaje que no sale
  meta.responder = (x) => (x.cuerpo?.type ? { estado: 400, datos: { error: { code: 131042 } } } : undefined);
  await caja.fill("Este no sale"); await p.getByRole("button", { name: "Mandar" }).click();
  await p.getByText("No salió. Falta un medio de pago").waitFor({ timeout: 9000 }); await foto(p, "06-charla");
  await p.getByRole("button", { name: "Escribirlo de nuevo" }).click(); ver((await caja.inputValue()) === "Este no sale", "se puede escribir de nuevo lo que no salió"); await caja.fill("");
  meta.responder = null;
  ver(await p.getByRole("button", { name: "Devolver al agente" }).isDisabled(), "con el agente apagado no se le puede devolver");

  // El agente (que no tiene clave de IA, o todavía no está) frena y pide una persona
  await sql("update negocio set agente_activo = true where id = $1", [id]);
  await sql("update conversacion set atiende = 'persona', motivo_persona = 'Pide un descuento que no está en la información del negocio.' where negocio_id = $1 and wa_numero = '5491155553333'", [id]);
  await p.goto(`/n/${id}/chats`); await p.waitForLoadState("networkidle");
  ver((await p.locator("nav[aria-label=Charlas] li").first().textContent()).includes("Te necesita: Pide un descuento"), "la que necesita a alguien va primera");
  await p.getByRole("link", { name: /Alguien más/ }).click(); await p.getByText("El agente frenó.").waitFor();
  ver((await cuerpo()).includes("Este no se puede abrir desde el CRM"), "aclara que un audio que llegó sin archivo no se abre"); await foto(p, "07-freno");
  await p.getByRole("button", { name: "Devolver al agente" }).click(); await p.getByText(/El agente está por contestar|Atiende el agente/).waitFor(); ver(true, "se devuelve al agente");
  await p.getByRole("button", { name: "Atender yo" }).click(); await p.getByText("Atiende una persona. El agente no contesta").waitFor(); ver(true, "se toma la charla");

  // Pasadas las 24 horas
  await sql("update conversacion set ultimo_cliente_en = now() - interval '30 hours' where negocio_id = $1 and wa_numero = '5491155553333'", [id]);
  await p.getByRole("textbox", { name: /Mensaje para/ }).fill("Quedó a medio escribir");
  await p.getByText("Pasaron más de 24 horas").waitFor({ timeout: 9000 }); ver((await cuerpo()).includes("Quedó a medio escribir"), "si se cierra la ventana no se pierde lo escrito");
  await p.getByRole("button", { name: "Elegir una plantilla" }).click(); await p.getByText("No hay plantillas aprobadas").waitFor(); ver(true, "dice si no hay plantillas"); await p.reload(); await p.waitForLoadState("networkidle");
  meta.plantillas = [{ name: "volver_a_hablar", status: "APPROVED", language: "es_AR", category: "UTILITY", components: [{ type: "BODY", text: "Hola {{1}}, ¿pudiste ver lo que te pasamos? Si querés lo charlamos." }] }];
  await p.getByRole("button", { name: "Elegir una plantilla" }).click(); await p.getByText("Hola Alguien, ¿pudiste ver").waitFor(); await foto(p, "08-plantilla");
  await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "plantilla"); await foto(p, "09-plantilla-360"); await p.setViewportSize({ width: 1280, height: 850 });
  await p.getByRole("button", { name: "Mandar plantilla" }).click(); await p.getByRole("log").getByText("Hola Alguien, ¿pudiste ver").waitFor({ timeout: 9000 }); ver(meta.mandados.at(-1).template?.name === "volver_a_hablar", "sale la plantilla");

  // Contacto sin charla, direcciones raras, y otra cuenta
  const [{ id: solo }] = await sql("insert into contacto (negocio_id, nombre, etapa_id) select $1, 'Sin charla', id from etapa where negocio_id = $1 order by orden limit 1 returning id", [id]);
  await p.goto(`/n/${id}/chats?contacto=${solo}`); ver((await cuerpo()).includes("Este contacto no tiene teléfono"), "sin teléfono dice qué falta");
  await sql("update contacto set telefono = '5491155557777' where id = $1", [solo]);
  await p.goto(`/n/${id}/chats?contacto=${solo}`); ver((await cuerpo()).includes("Todavía no te escribió por WhatsApp"), "un contacto sin charla se abre igual"); await foto(p, "10-sin-charla");
  for (const raro of ["nada", "00000000-0000-0000-0000-000000000000", "x&contacto=y"]) { await p.goto(`/n/${id}/chats?contacto=${raro}`); ver((await cuerpo()).includes("no existe o ya no está"), `dirección rara: ${raro}`); }
  const { p: ajena } = await persona(b, { nombre: "Ajena", implementa: true });
  const otro = await negocio(ajena, "Otro negocio");
  ver((await ajena.goto(`/n/${otro}/chats?contacto=${solo}`)) && (await ajena.textContent("body")).includes("no existe o ya no está"), "el contacto de otro negocio no se abre");
  await ajena.goto(`/n/${id}/chats`); ver(await ajena.getByText("No encontramos esa página").isVisible(), "una cuenta ajena no ve los chats");
  await sql("delete from negocio where id = $1", [otro]);

  // En el teléfono: la lista y la charla en pantallas separadas
  await p.setViewportSize({ width: 360, height: 780 });
  for (const tema of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme: tema });
    await p.goto(`/n/${id}/chats`); await p.waitForLoadState("networkidle"); await sinDesborde(p, `lista ${tema}`); await foto(p, `11-lista-360-${tema}`);
    ver(!(await p.getByText("Elegí una charla").isVisible()), "en el teléfono la lista va sola");
    await p.getByRole("link", { name: /Clienta de prueba/ }).click(); await p.getByRole("textbox", { name: /Mensaje para/ }).waitFor(); await p.waitForLoadState("networkidle"); await sinDesborde(p, `charla ${tema}`); await foto(p, `12-charla-360-${tema}`);
    ver(!(await p.getByRole("link", { name: /Alguien más/ }).isVisible()), "la charla va sola");
    ver(await p.getByRole("button", { name: "Mandar" }).evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && r.height >= 44; }), `el botón de mandar entra en la pantalla (${tema})`);
    await p.getByRole("link", { name: "Todas las charlas" }).click(); await p.getByRole("link", { name: /Alguien más/ }).waitFor(); ver(true, "vuelve a la lista");
  }
  await p.setViewportSize({ width: 1280, height: 850 }); await p.goto(`/n/${id}/chats`); await p.waitForLoadState("networkidle"); await p.getByRole("link", { name: /Clienta de prueba/ }).click(); await p.getByRole("log").waitFor(); await p.waitForTimeout(500); await foto(p, "13-charla-oscuro");
  await p.emulateMedia({ colorScheme: "light" });

  // Alguien del equipo escribe pero no conecta ni desconecta
  await p.goto(`/n/${id}/ajustes`); await p.waitForLoadState("networkidle"); await p.selectOption("[name=rol]", "equipo"); await p.getByRole("button", { name: "Crear enlace de invitación" }).click();
  const { p: q } = await persona(b, { nombre: "Del equipo", siguiente: new URL(await p.getByLabel("Enlace de invitación").inputValue()).pathname });
  await q.waitForLoadState("networkidle"); await q.getByRole("button", { name: "Aceptar invitación" }).click(); await q.waitForURL(new RegExp(`/n/${id}`));
  await q.goto(`/n/${id}/ajustes/whatsapp`); ver(await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra a la conexión");
  await q.goto(`/n/${id}/chats`); await q.waitForLoadState("networkidle"); await q.getByRole("link", { name: /Clienta de prueba/ }).click(); await q.getByRole("textbox", { name: /Mensaje para/ }).fill("Hola, te sigo yo"); await q.getByRole("button", { name: "Mandar" }).click();
  await q.getByRole("log").getByText("Hola, te sigo yo").waitFor(); ver((await q.getByRole("log").textContent()).includes("Del equipo"), "se ve quién del equipo escribió");

  // Desconectar
  await p.goto(`/n/${id}/ajustes/whatsapp`); await p.waitForLoadState("networkidle"); ver(!(await p.textContent("body")).includes("Ninguno todavía"), "muestra cuándo entró el último mensaje");
  await p.getByRole("button", { name: "Desconectar" }).click(); await foto(p, "14-desconectar"); await p.getByRole("dialog").getByRole("button", { name: "Desconectar" }).click(); await p.getByRole("button", { name: "Comprobar y conectar" }).waitFor();
  ver((await sql("select 1 from canal where negocio_id = $1", [id])).length === 0, "se borra la clave guardada");
  await p.goto(`/n/${id}/chats`); ver((await cuerpo()).includes("Clienta de prueba"), "los chats quedan");
} catch (e) { ver(false, `se cortó: ${e.message.slice(0, 600)}`); }
if (id) await sql("delete from negocio where id = $1", [id]);
await b.close(); await meta.cerrar(); cerrar();
