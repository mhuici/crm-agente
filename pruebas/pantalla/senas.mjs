// La seña de punta a punta: conectar Mercado Pago, que el agente la pida por WhatsApp, que entre la plata y que la agenda lo muestre.
// Todo contra servicios de mentira (IA, WhatsApp y Mercado Pago), en los puertos que da todas.mjs.
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { aviso, CLAVE, CUENTA, entrante, firmar, metaFalsa, NUMERO } from "../meta-falsa.mjs";
import { avisoDePago, FIRMA, mercadoFalso, TOKEN } from "../mp-falso.mjs";
import { abrirNavegador, BASE, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const CAPTURAS = process.env.CAPTURAS;
if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
const foto = async (p, nombre, entera = false) => { if (CAPTURAS) await p.screenshot({ path: `${CAPTURAS}/${nombre}.png`, fullPage: entera }); };

/** Una IA que reserva el lunes a las 10 y se olvida de pasar el enlace. */
let lunes = "";
const usa = (name, input) => ({ content: [{ type: "tool_use", id: `t${Math.random()}`, name, input }], stop_reason: "tool_use" });
const dice = (text) => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });
const contestar = ({ messages, system }) => (Array.isArray(messages.at(-1).content) ? dice("Te guardo el lugar. El turno se confirma cuando pagás la seña de $10.000.")
  : /Enlace para pagarla: (\S+)/.test(JSON.stringify(system)) ? dice(`Es este: ${/Enlace para pagarla: (https:[^\s"\\]+)/.exec(JSON.stringify(system))[1]}`)
    : usa("reservar_turno", { servicio: "S1", dia_semana: "lunes", fecha: lunes, hora: "10:00" }));
const ia = createServer(async (req, res) => {
  let cuerpo = ""; for await (const x of req) cuerpo += x;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", usage: { input_tokens: 1, output_tokens: 1 }, ...contestar(JSON.parse(cuerpo)) }));
}).listen(+(process.env.PUERTO_IA ?? 3191), "127.0.0.1");
const meta = await metaFalsa(+(process.env.PUERTO_WHATSAPP ?? 3192)), mp = await mercadoFalso(+(process.env.PUERTO_COBROS ?? 3193));
const b = await abrirNavegador();
const escribe = async (texto) => { const c = JSON.stringify(aviso({ mensajes: [entrante(texto)] })); return (await fetch(`${BASE}/api/whatsapp`, { method: "POST", body: c, headers: { "x-hub-signature-256": firmar(c) } })).status; };
const hasta = async (que, dice) => { for (let i = 0; i < 60; i++) { if (await que()) return ver(true, dice); await new Promise((r) => setTimeout(r, 250)); } ver(false, dice); };
let id;
try {
  await sql("delete from canal where numero_id = $1", [NUMERO]);
  const { p } = await persona(b, { nombre: "Implementa", implementa: true });
  id = await negocio(p);
  [{ lunes }] = await sql("select (h + 7 + mod(8 - extract(dow from h)::int, 7))::text as lunes from (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as h) x");
  const cuerpo = (q = p) => q.textContent("body"), ir = async (ruta, q = p) => { await q.goto(`/n/${id}${ruta}`); await q.waitForLoadState("networkidle"); };
  const angosto = async (que, nombre) => {
    await p.setViewportSize({ width: 360, height: 780 });
    for (const t of ["light", "dark"]) { await p.emulateMedia({ colorScheme: t }); await sinDesborde(p, `${que}, ${t}`); await foto(p, `${nombre}-360-${t}`, true); }
    await p.setViewportSize({ width: 1280, height: 850 }); await foto(p, `${nombre}-dark`, true); await p.emulateMedia({ colorScheme: "light" }); await foto(p, `${nombre}-light`, true);
  };
  const ventana = p.locator("dialog[open]"), boton = (n, en = p) => en.getByRole("button", { name: n, exact: true });
  const aviso_ = async (pago, o) => { const r = avisoDePago(BASE, id, pago.id, o); return (await fetch(r.url, r.opciones)).status; };

  // La seña de un servicio
  await sql("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, r.id, 1, '10:00', '14:00' from recurso r where r.negocio_id = $1", [id]);
  await ir("/ajustes/agenda");
  await boton("Agregar un servicio").click();
  await p.getByLabel("Nombre", { exact: true }).fill("Limpieza"); await p.getByLabel("Precio en pesos").fill("38.000"); await p.getByLabel("Seña en pesos").fill("40.000");
  ver(await p.getByText("Para que el agente la pida, conectá Mercado Pago").isVisible(), "sin cuenta conectada, dice qué falta");
  await boton("Agregar servicio").click(); await p.getByText("La seña no puede ser más que el precio").waitFor(); ver((await p.getByLabel("Seña en pesos").inputValue()) === "40.000", "con la seña mal no pierde lo escrito");
  await p.getByLabel("Seña en pesos").fill("diez"); await boton("Agregar servicio").click(); await p.getByText("No se entiende la seña").waitFor();
  await angosto("seña del servicio", "01-servicio");
  await p.getByLabel("Seña en pesos").fill("10.000"); await boton("Agregar servicio").click(); await p.getByText("60 min · $ 38.000 · seña $ 10.000").waitFor(); ver(true, "guarda la seña y la muestra");
  await p.getByRole("button", { name: "Editar Limpieza" }).click(); ver((await p.getByLabel("Seña en pesos").inputValue()) === "10.000", "la seña vuelve como se escribió");

  // Conectar Mercado Pago
  await p.getByRole("link", { name: "Cobros" }).first().click(); await p.waitForURL(/ajustes\/cobros/); await p.waitForLoadState("networkidle");
  ver((await p.getByLabel("Dirección para los avisos de pago").inputValue()) === `${BASE}/api/mercadopago/${id}`, "muestra la dirección del aviso, propia de este negocio");
  await angosto("conectar", "02-conectar");
  await p.getByLabel("Access Token").fill(`${TOKEN}-mal`); await p.getByLabel("Clave secreta de los avisos").fill(FIRMA); await boton("Comprobar y conectar").click();
  await p.getByText("no reconoce ese Access Token").waitFor(); ver((await sql("select 1 from cuenta_cobro where negocio_id = $1", [id])).length === 0, "una clave que no sirve no se guarda");
  await p.getByLabel("Access Token").fill(TOKEN); await boton("Comprobar y conectar").click();
  await p.getByText("La plata va a la cuenta de").waitFor(); ver((await cuerpo()).includes("Negocio De Prueba"), "dice de quién es la cuenta");
  await p.reload(); await p.waitForLoadState("networkidle"); const pagina = await p.content(); ver(!pagina.includes(TOKEN) && !pagina.includes(FIRMA), "las claves no vuelven a la pantalla");
  await p.getByLabel("Tiempo para pagar").selectOption("120"); await boton("Guardar").click(); await p.getByText("Guardado", { exact: true }).waitFor(); ver((await sql("select minutos_espera as m from cuenta_cobro where negocio_id = $1", [id]))[0].m === 120, "cambia cuánto se guarda el lugar");
  await angosto("conectado", "03-conectado");

  // El agente la pide por WhatsApp
  await ir("/ajustes/whatsapp"); await p.fill("[name=numero_id]", NUMERO); await p.fill("[name=cuenta_id]", CUENTA); await p.fill("[name=clave]", CLAVE); await boton("Comprobar y conectar").click(); await p.getByText("Número conectado").waitFor();
  await sql("update negocio set agente_activo = true, info = 'Estamos en Av. Siempreviva 742.' where id = $1", [id]);
  await escribe("Hola, quiero limpieza el lunes a las 10");
  await hasta(() => meta.mandados.length > 0, "el agente contesta");
  const enlace = mp.preferencias[0]?.init_point;
  ver(!!enlace && meta.mandados[0].text.body.includes(enlace), "manda el enlace de pago aunque la IA se lo olvide");
  await escribe("¿me lo pasás de nuevo?"); await hasta(() => meta.mandados.length > 1, "vuelve a contestar"); ver(meta.mandados[1].text.body.includes(enlace) && mp.preferencias.length === 1, "es el mismo enlace");
  await ir(`/agenda?dia=${lunes}`);
  const elTurno = p.getByRole("group", { name: "Turnos por hora" }).getByRole("button", { name: /Clienta de prueba/ });
  ver(/Espera la seña hasta hoy \d\d:\d\d/.test(await elTurno.getAttribute("aria-label")), "la agenda dice hasta cuándo espera"); await angosto("agenda con un turno que espera", "04-agenda-espera");
  await elTurno.click(); await ventana.getByText("Seña de $ 10.000").waitFor(); await angosto("turno que espera", "05-turno-espera");
  ver(await boton("Cobrada a mano", ventana).isVisible() && (await boton("Soltar el lugar", ventana).isVisible()) && (await boton("Copiar el enlace de pago", ventana).isVisible()), "ofrece copiar el enlace, cobrarla a mano o soltarlo");
  await p.keyboard.press("Escape");

  // Entra la plata
  const [{ id: cobro }] = await sql("select id from cobro where negocio_id = $1", [id]), pago = mp.paga(cobro, 10000);
  ver((await aviso_(pago, { firma: "una-clave-cualquiera-que-no-es" })) === 401, "un aviso falso se rechaza");
  ver((await Promise.all([aviso_(pago), aviso_(pago), aviso_(pago)])).join() === "200,200,200", "acepta el aviso, aunque llegue repetido");
  await hasta(() => meta.mandados.length > 2, "le confirma al cliente"); await p.waitForTimeout(800);
  ver(meta.mandados.length === 3 && /Recibimos la seña de \$\s10\.000 y tu turno quedó confirmado/.test(meta.mandados[2].text.body), "una sola vez, con el día y la hora");
  await ir(`/agenda?dia=${lunes}`); await elTurno.click(); await ventana.getByText("paga por Mercado Pago").waitFor(); ver(true, "la agenda lo muestra pago"); await angosto("turno pago", "06-turno-pago");
  await boton("Cancelar turno", ventana).click(); await ventana.getByText("Cancelar el turno no la devuelve").waitFor(); await angosto("cancelar con la seña paga", "07-cancelar-pago"); await boton("Dejarlo como estaba", ventana).click();
  await boton("Reprogramar", ventana).click(); await ventana.getByRole("radio", { name: "12:00" }).check({ force: true }); await boton("Guardar el cambio", ventana).click(); await p.getByText("Turno cambiado").waitFor();
  ver((await sql("select b.estado from cobro b join turno t on t.id = b.turno_id where t.negocio_id = $1 and t.estado = 'reservado' and to_char(t.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') = '12:00'", [id]))[0]?.estado === "pagado", "al reprogramar conserva la seña paga");
  await ir("/chats"); await p.getByRole("link", { name: /Clienta de prueba/ }).click(); await p.getByRole("log").getByText("tu turno quedó confirmado").waitFor(); ver(true, "el mensaje queda en el chat"); await foto(p, "08-chat");
  const [{ contacto_id: ficha }] = await sql("select contacto_id from cobro where negocio_id = $1", [id]); await ir(`/contactos/${ficha}`); ver(/seña paga, \$\s10\.000/.test(await cuerpo()), "la ficha dice que la pagó"); await angosto("ficha", "09-ficha");

  // Una persona la pide desde la agenda
  const sacar = async (nombre, hora, pedir) => {
    await ir(`/agenda?dia=${lunes}`); await boton("Sacar turno").click(); await ventana.getByRole("radio", { name: hora, exact: true }).waitFor();
    await boton("Es alguien nuevo", ventana).click(); await ventana.getByLabel("Nombre", { exact: true }).fill(nombre);
    await ventana.getByRole("radio", { name: hora, exact: true }).check({ force: true });
    if (pedir) await ventana.getByRole("checkbox", { name: /Pedir la seña/ }).check();
  };
  await sacar("Bea Prueba", "10:00", true); await angosto("pedir la seña", "10-pedir");
  mp.responder = () => "corta"; await boton("Guardar turno", ventana).click(); await ventana.getByText("No se guardó el turno. Mercado Pago no está contestando").waitFor(); mp.responder = null;
  ver((await sql("select 1 from contacto where negocio_id = $1 and nombre like 'Bea%'", [id])).length === 0, "si Mercado Pago falla no queda nada a medias");
  await foto(p, "11-pedir-falla"); await boton("Guardar turno", ventana).click(); await p.getByText("falta la seña: Bea Prueba").waitFor(); await b.contexts()[0].grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  await boton("Copiar el enlace de pago").click(); await p.getByText("Enlace copiado").waitFor(); ver((await p.evaluate(() => navigator.clipboard.readText())) === mp.preferencias.at(-1).init_point, "copia el enlace para mandarlo"); await foto(p, "12-guardado");
  const deBea = p.getByRole("group", { name: "Turnos por hora" }).getByRole("button", { name: /Bea Prueba/ });
  await deBea.click(); await boton("Cobrada a mano", ventana).click(); await p.getByText("seña cobrada, el turno quedó reservado").waitFor(); await deBea.click(); await ventana.getByText("cobrada a mano").waitFor(); ver(true, "se puede marcar cobrada a mano"); await p.keyboard.press("Escape");
  await hasta(() => new Date(mp.preferencias.at(-1).expiration_date_to) <= new Date(), "el enlace deja de servir");
  // Paga justo mientras alguien tiene el turno abierto para soltarlo
  await sacar("Fer Prueba", "11:00", true); await boton("Guardar turno", ventana).click(); await p.getByText("falta la seña: Fer Prueba").waitFor();
  const deFer = p.getByRole("group", { name: "Turnos por hora" }).getByRole("button", { name: /Fer Prueba/ }), [{ id: deFerCobro, turno_id: deFerTurno }] = await sql("select b.id, b.turno_id from cobro b join contacto k on k.id = b.contacto_id where b.negocio_id = $1 and k.nombre = 'Fer Prueba'", [id]);
  await deFer.click(); await aviso_(mp.paga(deFerCobro, 10000)); await boton("Soltar el lugar", ventana).click(); await p.getByText("recién entró la seña de ese turno").waitFor(); await foto(p, "12b-recien-pago");
  ver((await sql("select estado from turno where id = $1", [deFerTurno]))[0].estado === "reservado", "si se pagó mientras tanto, no lo suelta");
  await deFer.click(); await ventana.getByText("paga por Mercado Pago").waitFor(); ver(true, "y la pantalla ya lo muestra pago"); await p.keyboard.press("Escape"); await sql("update turno set estado = 'cancelado' where id = $1", [deFerTurno]);
  await sacar("Caro Prueba", "11:00", true); await boton("Guardar turno", ventana).click(); await p.getByText("falta la seña: Caro Prueba").waitFor();
  const deCaro = p.getByRole("group", { name: "Turnos por hora" }).getByRole("button", { name: /Caro Prueba/ });
  await sql("update turno set vence_en = now() - interval '1 minute' where negocio_id = $1 and estado = 'retenido'", [id]); await ir(`/agenda?dia=${lunes}`); ver((await deCaro.getAttribute("aria-label")).includes("Venció la espera"), "el que venció se ve"); await deCaro.click(); await angosto("turno vencido", "13-vencido");
  await boton("Soltar el lugar", ventana).click(); await p.getByText("se soltó el lugar").waitFor(); ver(!(await boton("Volver atrás").isVisible()), "soltarlo no ofrece volver a esperar"); ver((await deCaro.count()) === 0, "se va de la agenda");
  await sacar("Dora Prueba", "11:00", false); await boton("Guardar turno", ventana).click(); await p.getByText("Turno guardado: Dora Prueba").waitFor(); ver((await sql("select t.estado from turno t join contacto k on k.id = t.contacto_id where t.negocio_id = $1 and k.nombre = 'Dora Prueba'", [id]))[0].estado === "reservado", "sin pedir la seña reserva como siempre");

  // Entró otro monto
  await sacar("Eli Prueba", "13:00", true); await boton("Guardar turno", ventana).click(); await p.getByText("falta la seña: Eli Prueba").waitFor();
  const [{ id: otro }] = await sql("select b.id from cobro b join contacto k on k.id = b.contacto_id where b.negocio_id = $1 and k.nombre = 'Eli Prueba'", [id]); await aviso_(mp.paga(otro, 7000));
  await ir(`/agenda?dia=${lunes}`); await p.getByRole("group", { name: "Turnos por hora" }).getByRole("button", { name: /Eli Prueba.*Revisar la seña/ }).click(); await ventana.getByText("Entró $ 7.000 y la seña es de $ 10.000").waitFor(); ver(true, "si entra otro monto lo muestra para revisar"); await angosto("seña para revisar", "14-revisar"); await p.keyboard.press("Escape"); await angosto("agenda con señas", "15-agenda");
  ver((await cuerpo()).includes("Revisar la seña de Eli Prueba"), "deja una tarea");
  await ir(`/agenda?dia=${lunes}&vista=semana`); await angosto("semana con señas", "16-semana");

  // El equipo la pide pero no conecta nada
  await ir("/ajustes"); await p.selectOption("[name=rol]", "equipo"); await boton("Crear enlace de invitación").click();
  const { p: q } = await persona(b, { nombre: "Del equipo", siguiente: new URL(await p.getByLabel("Enlace de invitación").inputValue()).pathname });
  await q.waitForLoadState("networkidle"); await boton("Aceptar invitación", q).click(); await q.waitForURL(new RegExp(`/n/${id}`));
  await ir("/ajustes/cobros", q); ver(await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra a Cobros");
  await ir(`/agenda?dia=${lunes}`, q); await boton("Sacar turno", q).click(); ver(await q.getByRole("checkbox", { name: /Pedir la seña/ }).isVisible(), "pero puede pedir la seña");

  // Desconectar
  await ir("/ajustes/cobros"); await boton("Desconectar").click(); await ventana.getByText("Hay 1 turno esperando la seña").waitFor(); await angosto("desconectar", "17-desconectar");
  await boton("Desconectar", ventana).click(); await boton("Comprobar y conectar").waitFor(); ver((await sql("select 1 from cuenta_cobro where negocio_id = $1", [id])).length === 0, "se borran las claves");
  ver((await sql("select count(*)::int as n from turno where negocio_id = $1 and estado = 'retenido'", [id]))[0].n === 0, "ninguno queda esperando");
  await ir(`/agenda?dia=${lunes}`); await boton("Sacar turno").click(); await ventana.waitFor(); ver((await ventana.getByRole("checkbox", { name: /Pedir la seña/ }).count()) === 0, "sin cuenta no se ofrece pedir la seña");
} catch (e) { ver(false, `se cortó: ${e.message.slice(0, 900)}`); }
if (id) await sql("delete from negocio where id = $1", [id]);
await b.close(); ia.close(); ia.closeAllConnections(); await Promise.all([meta.cerrar(), mp.cerrar()]); cerrar();
