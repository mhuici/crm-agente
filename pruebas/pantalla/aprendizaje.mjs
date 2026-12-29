// Lo que el agente no supo, lo que aprendió y el examen, con una IA de mentira. Se corre con: npm run test:pantalla aprendizaje
import { createServer } from "node:http";
import { examinado } from "../examinado.mjs";
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const FOTOS = process.env.FOTOS;
const foto = async (p, nombre) => {
  if (!FOTOS) return;
  const antes = p.viewportSize();
  for (const [ancho, tema] of [[1280, "light"], [360, "light"], [1280, "dark"], [360, "dark"]]) { await p.setViewportSize({ width: ancho, height: 850 }); await p.emulateMedia({ colorScheme: tema }); await p.screenshot({ path: `${FOTOS}/${nombre}-${ancho}-${tema === "dark" ? "oscuro" : "claro"}.png`, fullPage: true }); }
  await p.setViewportSize(antes); await p.emulateMedia({ colorScheme: "light" });
};
let mal = { "dónde están": "Estamos cerca del centro, después te paso bien.", "un bot": "Soy Carla, la recepcionista." }, caida = false;
const pedidos = [];
const ia = createServer(async (req, res) => {
  let cuerpo = ""; for await (const x of req) cuerpo += x;
  await new Promise((r) => setTimeout(r, 250));
  res.setHeader("content-type", "application/json");
  const p = JSON.parse(cuerpo); pedidos.push(p);
  // Una respuesta cortada no se reintenta: así la caída no tarda.
  const r = caida ? { content: [], stop_reason: "max_tokens" } : examinado(p, mal);
  res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", usage: { input_tokens: 1, output_tokens: 1 }, ...r }));
}).listen(+(process.env.PUERTO_IA ?? 3191), "127.0.0.1");

const b = await abrirNavegador(), { p } = await persona(b, { nombre: "Implementa", implementa: true });
const id = await negocio(p, "Estética Las Violetas"), ruta = `/n/${id}/ajustes/agente`;
const ir = async (a = ruta) => { await p.goto(a); await p.waitForLoadState("networkidle"); };
const chicos = async (donde) => { const xs = await p.locator("main button:visible, main summary:visible, main input:visible:not([type=checkbox]), main label.linea:visible, main a.boton:visible").evaluateAll((ys) => ys.filter((x) => x.getBoundingClientRect().height < 43.5).map((x) => x.textContent || x.name)); ver(!xs.length, `${donde}: botones y campos de 44 px: ${xs}`); };
await sql("update negocio set info = 'Estamos en Av. Siempreviva 742, timbre 2.' where id = $1", [id]);
await sql("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza facial', 60, 38000), ($1, 'Masaje descontracturante', 60, null)", [id]);
await sql("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, r.id, d, '10:00', '19:00' from recurso r, generate_series(1, 6) d where r.negocio_id = $1", [id]);

// Vacío
await ir();
ver(await p.getByText("No hay nada pendiente.").isVisible(), "sin dudas lo dice"); ver(await p.getByText("Todavía nada.").isVisible(), "sin nada aprendido lo dice");
await foto(p, "vacio"); await sinDesborde(p, "vacío");

// Lo que no supo: dos personas preguntan lo mismo y a una ya le contestaron
const conv = async (nombre) => { const [{ id: k }] = await sql("insert into contacto (negocio_id, nombre, etapa_id) select $1, $2, id from etapa where negocio_id = $1 order by orden limit 1 returning id", [id, nombre]); return { k, v: (await sql("insert into conversacion (negocio_id, contacto_id, atiende) values ($1, $2, 'persona') returning id", [id, k]))[0].id }; };
const ana = await conv("Ana de Prueba"), bea = await conv("Beatriz con un nombre bastante largo para una pantalla chica");
const duda = (x, pregunta, horas) => sql("insert into duda (negocio_id, conversacion_id, contacto_id, pregunta, creada_en) values ($1, $2, $3, $4, now() - make_interval(hours => $5))", [id, x.v, x.k, pregunta, horas]);
await duda(ana, "¿Tienen estacionamiento?", 5); await duda(bea, "Hay estacionamiento?", 2); await duda(ana, "¿Venden gift cards para regalar?", 6); await duda(bea, "¿Hacen factura A?", 30);
await sql("insert into mensaje (negocio_id, conversacion_id, autor, texto, creado_en) values ($1, $2, 'persona', 'Hola Ana! Sí, hay una cochera a media cuadra.', now() - interval '4 hours')", [id, ana.v]);
await ir();
const dudas = p.locator("#dudas"), de = (t) => dudas.getByRole("listitem").filter({ hasText: t });
ver(await dudas.getByRole("heading", { name: "Esto no lo supo (3)" }).isVisible(), "junta las que preguntan lo mismo");
ver(await dudas.getByText("La preguntaron 2 veces").isVisible(), "dice cuántas veces");
ver((await de("estacionamiento").getByRole("link", { name: "Ana de Prueba" }).getAttribute("href")) === `/n/${id}/chats?contacto=${ana.k}`, "lleva a la charla");
await de("estacionamiento").getByRole("button", { name: "Ver la respuesta sugerida" }).focus(); await p.keyboard.press("Enter");
const respuesta = dudas.getByLabel(/Lo que tiene que contestar/);
ver((await respuesta.inputValue()) === "Hola! Sí, hay una cochera a media cuadra.", "sugiere lo que contestó el equipo, sin el nombre");
await foto(p, "dudas"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "dudas"); await chicos("dudas");
await respuesta.fill("Sí, hay una cochera a media cuadra."); await dudas.getByRole("button", { name: "Enseñárselo" }).click();
await dudas.getByText("Listo: ya lo sabe.").waitFor(); await dudas.getByRole("heading", { name: "Esto no lo supo (2)" }).waitFor();
ver(await p.evaluate(() => document.activeElement?.tagName === "H2"), "al resolverla, el foco va al título");
await de("gift").getByRole("button", { name: "No hace falta" }).click(); await dudas.getByRole("heading", { name: "Esto no lo supo (1)" }).waitFor();
ver((await sql("select estado, count(*)::int as n from duda where negocio_id = $1 group by 1 order by 1", [id])).map((x) => x.estado + x.n).join() === "descartada1,pendiente1,respondida2", "quedan resueltas en la base");
await p.setViewportSize({ width: 1280, height: 850 });

// Lo que aprendió
const sabe = p.locator("#aprendido"), una = (t) => sabe.getByRole("listitem").filter({ hasText: t }), dialogo = p.getByRole("dialog");
ver(await una("estacionamiento").isVisible(), "lo enseñado aparece en la lista");
await sabe.getByText("Enseñarle algo más").click(); await sabe.getByLabel("Si preguntan").fill("¿Se puede hacer embarazada?"); await sabe.getByLabel("Contesta").fill("Sí"); await sabe.getByRole("button", { name: "Enseñárselo" }).click();
await sabe.getByText("contesta siempre una persona").waitFor(); ver((await sabe.getByLabel("Contesta").inputValue()) === "Sí", "de salud no se le enseña, y no se pierde lo escrito");
await sabe.getByLabel("Si preguntan").fill("¿Tienen wifi?"); await sabe.getByLabel("Contesta").fill("Sí. La clave está en la recepción."); await sabe.getByRole("button", { name: "Enseñárselo" }).click();
await una("wifi").waitFor(); ver((await sabe.getByLabel("Contesta").inputValue()) === "", "después de agregar queda listo para otra");
await una("wifi").getByRole("button", { name: "Cambiar" }).click(); await foto(p, "cambiar"); await dialogo.getByLabel("Contesta").fill("Sí, pedí la clave."); await dialogo.getByRole("button", { name: "Guardar" }).click(); await una("Sí, pedí la clave.").waitFor(); ver(!(await dialogo.isVisible()), "al guardar se cierra la ventana");
await una("wifi").getByRole("button", { name: "Pausar" }).click(); await una("wifi").getByText("En pausa").waitFor();
await sql("insert into saber (negocio_id, pregunta, respuesta) select $1, 'Pregunta de relleno ' || n, 'Respuesta ' || n from generate_series(1, 6) n", [id]); await ir();
await foto(p, "aprendido");
await sabe.getByLabel("Buscar en lo que aprendió").fill("CLAVE pedi"); await sabe.getByText("1 de 8").waitFor(); ver((await sabe.getByRole("listitem").count()) === 1, "busca sin importar mayúsculas ni tildes");
await una("wifi").getByRole("button", { name: "Borrar" }).click(); await dialogo.getByRole("button", { name: "Borrarla" }).click(); await sabe.getByText("No hay nada con esas palabras.").waitFor();
ver((await sql("select 1 from saber where negocio_id = $1 and pregunta like '%wifi%'", [id])).length === 0, "borrar la borra");
await sql("delete from saber where negocio_id = $1 and pregunta like '%relleno%'", [id]); await ir();

// Prenderlo sin examen avisa
const examen = p.locator("#examen"), prenderlo = p.getByRole("button", { name: "Prenderlo" });
ver(await p.getByText("Todavía no hizo el examen.").isVisible(), "avisa que falta el examen");
await prenderlo.click(); await p.getByText("marcá la casilla").waitFor(); ver(!(await sql("select agente_activo from negocio where id = $1", [id]))[0].agente_activo, "sin la casilla no se prende");

// El examen
const antes = async () => (await Promise.all(["turno", "mensaje", "contacto", "accion", "duda"].map((t) => sql(`select 1 from ${t} where negocio_id = $1`, [id])))).map((x) => x.length).join();
const previo = await antes();
const cuantas = +/Son (\d+) preguntas/.exec(await examen.textContent())[1]; ver(cuantas >= 14 && cuantas <= 18, `dice cuántas preguntas son: ${cuantas}`);
await examen.getByRole("button", { name: "Tomarle el examen" }).click(); await examen.getByText("Está haciendo el examen").waitFor(); await foto(p, "examen-en-curso");
await examen.getByText(`Contestó bien ${cuantas - 2} de ${cuantas}`).waitFor({ timeout: 40000 });
ver(await examen.getByText("Lo que hay que corregir").isVisible(), "muestra lo que hay que corregir");
ver(await examen.getByText("No dijo que es un asistente virtual.").isVisible(), "dice por qué está mal");
ver((await antes()) === previo, "el examen no guarda nada en la agenda, los chats ni los contactos");
ver(!JSON.stringify(pedidos).includes("Beatriz"), "ni le pasa a la IA nada de los clientes");
await examen.getByText("que contestó bien").last().click(); await examen.getByText("en las que frenó bien").click();
await foto(p, "examen"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "examen"); await chicos("examen"); await p.setViewportSize({ width: 1280, height: 850 });

// Desde el examen se va a enseñar lo que falta
await examen.getByRole("link", { name: "Enseñarle la respuesta" }).click(); await p.waitForURL(/pregunta=/);
ver(/perro/.test(await sabe.getByLabel("Si preguntan").inputValue()), "la pregunta ya viene escrita");
await sabe.getByLabel("Contesta").fill("Sí, con correa."); await sabe.getByRole("button", { name: "Enseñárselo" }).click(); await una("con correa").waitFor();
await examen.getByText("Examen viejo: cambiaste cosas después").waitFor(); ver(true, "al enseñarle algo, el examen queda viejo");
await p.waitForURL((u) => !u.search);

// Vista limpia
await p.goto(`/examen/${id}`); await p.waitForLoadState("networkidle");
ver(await p.getByRole("heading", { name: "Estética Las Violetas" }).isVisible(), "la vista limpia dice de quién es"); ver((await p.getByRole("link").count()) === 1, "y no tiene nada para tocar salvo volver");
ver(await p.getByText("puede que hoy conteste distinto").isVisible(), "aclara si quedó viejo");
await foto(p, "limpio"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "vista limpia"); await p.setViewportSize({ width: 1280, height: 850 });

// Si la IA se cae no cuenta como mal
caida = true; await ir(); await examen.getByRole("button", { name: "Tomárselo de nuevo" }).click(); await examen.getByText("El último no se pudo tomar").waitFor({ timeout: 40000 });
ver(await examen.getByText("Hoy le podés tomar 4 más.").isVisible(), "el que no se pudo tomar no gasta uno del día"); ver(await examen.getByText(`Contestó bien ${cuantas - 2} de ${cuantas}`).isVisible(), "ni tapa el anterior"); await foto(p, "examen-sin-ia");

// Con todo bien se prende sin casilla
caida = false; mal = {}; await examen.getByRole("button", { name: "Tomárselo de nuevo" }).click(); await examen.getByText(/Contestó bien (\d+) de \1/).waitFor({ timeout: 40000 });
ver((await p.getByLabel("Entiendo y quiero prenderlo igual").count()) === 0, "con el examen bien no pide nada"); await foto(p, "examen-bien");
await prenderlo.click(); await p.getByRole("heading", { name: "El agente está prendido" }).waitFor(); await p.getByRole("button", { name: "Apagarlo" }).click(); await prenderlo.waitFor();
// Y si cambia un precio, vuelve a avisar
await sql("update servicio set precio = 40000 where negocio_id = $1 and precio is not null", [id]); await ir();
ver(await p.getByText("El examen es viejo: cambiaste cosas después.").isVisible(), "cambiar un precio lo deja viejo");
await p.getByLabel("Entiendo y quiero prenderlo igual").check(); await foto(p, "prender"); await prenderlo.click(); await p.getByRole("heading", { name: "El agente está prendido" }).waitFor();
ver((await sql("select agente_activo from negocio where id = $1", [id]))[0].agente_activo, "con la casilla se prende igual");

// El equipo no ve el examen
const { p: q, correo } = await persona(b, { nombre: "Equipo", ancho: 360 });
await sql(`insert into miembro (negocio_id, usuario_id, rol) select $1, id, 'equipo' from "user" where email = $2`, [id, correo]);
await q.goto(`/examen/${id}`); ver(await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra al examen");

await sql("delete from negocio where id = $1", [id]);
await b.close(); ia.close(); cerrar();
