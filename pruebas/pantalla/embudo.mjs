// Embudo, contactos, importación y configuración de etapas. FOTOS=carpeta guarda capturas.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver, BASE } from "./ayuda.mjs";

const b = await abrirNavegador();
const { p } = await persona(b, { nombre: "Implementa", implementa: true });
const id = await negocio(p);
const foto = async (q, nombre) => { if (process.env.FOTOS) await q.screenshot({ path: `${process.env.FOTOS}/${nombre}.png`, fullPage: true }); };
const ir = async (q, r) => { await q.goto(`/n/${id}/${r}`); await q.waitForLoadState("networkidle"); };
const col = (q, n) => q.getByRole("region", { name: n, exact: true });
const tarjeta = (q, n) => q.getByRole("article").filter({ hasText: n });
// A mano y no con dragTo, que se desplaza hasta el centro de la columna a mitad de camino.
const arrastrar = async (n, columna) => {
  await tarjeta(p, n).scrollIntoViewIfNeeded();
  const a = await tarjeta(p, n).boundingBox(), c = await col(p, columna).boundingBox();
  await p.mouse.move(a.x + 20, a.y + 8); await p.mouse.down(); await p.mouse.move(a.x + 40, a.y + 12, { steps: 3 }); await p.mouse.move(c.x + 60, a.y + 12, { steps: 5 }); await p.mouse.up();
};
const angosto = async (donde) => { await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, donde); await foto(p, `${donde}-360`); await p.setViewportSize({ width: 1280, height: 850 }); await sinDesborde(p, donde); await foto(p, `${donde}-1280`); };
const etapa = async (n) => (await sql("select e.nombre from contacto k join etapa e on e.id = k.etapa_id where k.negocio_id = $1 and k.nombre = $2", [id, n]))[0]?.nombre;

// --- Embudo ---
await ir(p, "embudo");
ver(await p.getByText("Todavía no hay contactos").isVisible(), "el embudo vacío dice qué hacer");
const cargar = async (d) => {
  await p.getByRole("button", { name: "Nuevo contacto" }).click();
  const f = p.getByRole("dialog", { name: "Nuevo contacto" });
  for (const [k, v] of Object.entries(d)) await f.getByLabel(k, { exact: true }).fill(v);
  await f.getByRole("button", { name: "Agregar" }).click();
  return f;
};
await (await cargar({ Nombre: "Ana Gómez", Teléfono: "11 5555-1234", "Valor en pesos": "$ 38.000", Tratamiento: "Facial" })).waitFor({ state: "hidden" });
await tarjeta(p, "Ana Gómez").waitFor();
const f = await cargar({ Nombre: "Otra", Teléfono: "+54 9 11 5555 1234" });
await f.getByText("Ya hay un contacto con ese teléfono.").waitFor();
ver((await f.getByLabel("Nombre", { exact: true }).inputValue()) === "Otra", "si falla no pierde lo escrito");
await f.getByLabel("Teléfono").fill("11 5555-0000"); await f.getByLabel("Valor en pesos").fill("mucho"); await f.getByRole("button", { name: "Agregar" }).click();
await f.getByText("El valor no se entiende").waitFor();
await f.getByLabel("Valor en pesos").fill("1.500.000"); await f.getByRole("button", { name: "Agregar" }).click(); await f.waitFor({ state: "hidden" });
await tarjeta(p, "Otra").waitFor();
const [{ consulta }] = await sql("select id as consulta from etapa where negocio_id = $1 order by orden limit 1", [id]);
await sql("insert into tarea (negocio_id, contacto_id, texto, vence_en) select negocio_id, id, 'Llamar para confirmar', now() - interval '2 days' from contacto where negocio_id = $1 and nombre = 'Ana Gómez'", [id]);
await ir(p, "embudo");
ver(/\$\s1\.538\.000/.test(await p.getByText("en juego").textContent()) && (await p.getByText("2 contactos en curso").count()) === 1, "suma lo que está en juego");
ver(await tarjeta(p, "Ana Gómez").getByText(/^Venció: Llamar para confirmar/).isVisible(), "la tarea vencida se ve en la tarjeta");

// Arrastrar: se ve al instante, con el servidor demorado
const demorar = async (hacer) => { await p.route("**/embudo**", async (r) => { if (r.request().method() === "POST") await hacer(r); else await r.continue(); }); };
await demorar(async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
await arrastrar("Ana Gómez", "Turno reservado");
ver((await col(p, "Turno reservado").getByText("Ana Gómez").count()) === 1 && (await etapa("Ana Gómez")) === "Consulta", "al arrastrar se ve antes de que conteste el servidor");
ver(/38\.000/.test(await col(p, "Turno reservado").locator("header").textContent()) && !/538/.test(await col(p, "Consulta").locator("header").textContent()), "los totales cambian al instante");
await p.getByText("Ana Gómez pasó a Turno reservado.").waitFor();
ver((await etapa("Ana Gómez")) === "Turno reservado" && (await col(p, "Turno reservado").getByText("Ana Gómez").count()) === 1, "y queda guardado");
await p.unroute("**/embudo**");
// Dos seguidos, sin esperar al primero
// Al salir la primera, la de abajo sube: el robot tiene que esperar a verla quieta, como una persona.
await arrastrar("Ana Gómez", "Atendida"); await col(p, "Atendida").getByText("Ana Gómez").waitFor(); await arrastrar("Otra", "No siguió");
await p.getByText("Otra pasó a No siguió.").waitFor();
ver((await etapa("Ana Gómez")) === "Atendida" && (await etapa("Otra")) === "No siguió", "dos movimientos seguidos se guardan los dos");
ver(/^\$\s0 en juego, 0 contactos/.test(await p.getByText("en juego").textContent()), "lo ganado y lo perdido no están en juego");
// Sin conexión vuelve atrás. El navegador anota el pedido cortado como error de consola: acá es lo esperado.
const oidos = p.listeners("console"); p.removeAllListeners("console");
await demorar((r) => r.abort());
await arrastrar("Otra", "Consulta");
await p.getByText("Otra sigue en No siguió.").waitFor();
ver((await col(p, "No siguió").getByText("Otra", { exact: true }).count()) === 1 && (await col(p, "Consulta").getByRole("article").count()) === 0, "si no se pudo guardar, vuelve a su lugar");
await p.unroute("**/embudo**"); for (const o of oidos) p.on("console", o);
// Rechazo del servidor: alguien borró la etapa mientras el tablero estaba abierto
const [{ sobra }] = await sql("insert into etapa (negocio_id, nombre, orden) values ($1, 'Se borra', 9) returning id as sobra", [id]);
await ir(p, "embudo"); await sql("delete from etapa where id = $1", [sobra]);
await arrastrar("Otra", "Se borra");
await p.getByText("La etapa no existe o ya no está.").waitFor(); await col(p, "Se borra").waitFor({ state: "detached" });
ver((await col(p, "No siguió").getByText("Otra", { exact: true }).count()) === 1, "si el servidor lo rechaza vuelve atrás y el tablero se pone al día");

// Con el teclado
const boton = p.getByRole("button", { name: "Mover a Otra a otra etapa" });
await boton.focus(); await p.keyboard.press("Enter");
await p.getByRole("dialog", { name: "Mover a Otra" }).waitFor();
ver(await p.getByRole("button", { name: "No siguió (está acá)" }).isDisabled(), "marca dónde está");
await p.keyboard.press("Tab"); await p.keyboard.press("Enter");
await p.getByText("Otra pasó a Consulta.").waitFor();
ver(await boton.evaluate((x) => x === document.activeElement), "después de mover con el teclado, el foco queda en la tarjeta");
await angosto("embudo");
// En un celular con pantalla táctil
const t = await (await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, baseURL: BASE, storageState: await p.context().storageState() })).newPage();
await ir(t, "embudo"); await t.getByRole("button", { name: "Mover a Otra a otra etapa" }).tap(); await foto(t, "embudo-mover-360"); await t.getByRole("button", { name: "Turno reservado", exact: true }).tap();
await t.getByText("Otra pasó a Turno reservado.").waitFor(); ver((await etapa("Otra")) === "Turno reservado", "se mueve tocando en el celular");
const chicos = await t.evaluate(() => [...document.querySelectorAll("main button, main a.boton, main input, nav a")].filter((x) => x.getBoundingClientRect().height < 44 || x.getBoundingClientRect().width < 44).map((x) => x.textContent || x.name));
ver(!chicos.length, `botones de menos de 44 px: ${chicos}`);
await t.close();

// Muchos contactos, ver más y buscar
await sql("insert into contacto (negocio_id, nombre, valor, etapa_id, actualizado_en) select $1, 'Persona ' || lpad(i::text, 3, '0'), 1000, $2, now() - make_interval(days => i) from generate_series(1, 130) i", [id, consulta]);
await ir(p, "embudo");
ver((await col(p, "Consulta").getByRole("article").count()) === 50 && /^130 · /.test(await col(p, "Consulta").locator("header span").textContent()), "muestra 50 y cuenta todos");
await p.getByRole("link", { name: "Ver más de Consulta" }).click(); await p.getByText("Persona 100").waitFor();
await p.getByRole("link", { name: "Ver más de Consulta" }).click(); await p.getByText("Persona 130").waitFor();
ver((await p.getByRole("link", { name: "Ver más de Consulta" }).count()) === 0, "ver más llega al final");
await arrastrar("Persona 130", "Atendida"); await p.getByText("Persona 130 pasó a Atendida.").waitFor();
ver((await col(p, "Consulta").getByRole("article").count()) === 129, "mover no achica lo que ya se había cargado");
await p.getByLabel("Buscar por nombre").fill("GOMEZ"); await p.waitForURL(/q=GOMEZ/); await p.getByText("Persona 001").waitFor({ state: "detached" });
ver((await p.getByRole("article").count()) === 1 && await tarjeta(p, "Ana Gómez").isVisible(), "busca sin acentos ni mayúsculas");
await foto(p, "embudo-buscar-1280");
await p.getByRole("link", { name: "Embudo" }).click(); await p.getByText("Persona 001").waitFor();
ver((await p.getByLabel("Buscar por nombre").inputValue()) === "", "al volver a entrar al embudo la búsqueda se vacía");
await p.getByLabel("Buscar por nombre").pressSequentially("gomez", { delay: 120 }); await p.waitForURL(/q=gomez/); await p.getByText("Persona 001").waitFor({ state: "detached" });
ver((await p.getByLabel("Buscar por nombre").inputValue()) === "gomez", "buscar no pisa lo que se está escribiendo");

// --- Ficha ---
await p.getByRole("link", { name: "Ana Gómez" }).click(); await p.waitForURL(/\/contactos\/[0-9a-f-]{36}$/); await p.waitForLoadState("networkidle");
const ficha = p.url();
ver((await p.getByRole("link", { name: "Abrir chat" }).getAttribute("href")) === `/n/${id}/chats?contacto=${ficha.split("/").pop()}`, "el enlace al chat lleva el contacto");
ver((await p.getByLabel("Valor en pesos").inputValue()) === "38.000" && (await p.getByLabel("Teléfono").inputValue()) === "+54 9 11 5555-1234" && (await p.getByLabel("Tratamiento").inputValue()) === "Facial", "la ficha muestra lo cargado");
// Mientras está abierta, otra persona cambia el teléfono: guardar el nombre no lo pisa
await sql("update contacto set telefono = '5491155557777' where negocio_id = $1 and nombre = 'Ana Gómez'", [id]);
await p.getByLabel("Valor en pesos").fill("40.500,50"); await p.getByRole("button", { name: "Guardar", exact: true }).click(); await p.getByText("Guardado", { exact: true }).waitFor();
const [k] = await sql("select telefono, valor from contacto where negocio_id = $1 and nombre = 'Ana Gómez'", [id]);
ver(k.telefono === "5491155557777" && Number(k.valor) === 40500.5, `guarda solo lo tocado: ${JSON.stringify(k)}`);
await p.getByLabel("Nota nueva").fill("<b>Prefiere</b> a la tarde\nLlamar después de las 15"); await p.getByRole("button", { name: "Agregar nota" }).click(); await p.getByText("<b>Prefiere</b> a la tarde").waitFor();
ver((await p.getByLabel("Nota nueva").inputValue()) === "", "la nota se limpia al guardar");
await p.getByLabel("Qué hay que hacer").fill("Mandar fotos"); await p.getByRole("button", { name: "Agregar tarea" }).click(); await p.getByLabel(/Mandar fotos/).waitFor();
await p.getByLabel(/Llamar para confirmar/).click(); await p.getByText("Hechas (1)").waitFor();
await p.waitForLoadState("networkidle"); await p.reload(); ver(await p.getByText("Hechas (1)").isVisible(), "la tarea tildada queda hecha");
await angosto("ficha");
await p.goto(`/n/${id}/contactos/no-existe`); ver(await p.getByText("No encontramos esa página").isVisible(), "un contacto que no existe da no encontrado");

// --- Lista, exportar y borrar ---
await ir(p, "contactos");
ver(await p.getByText("Del 1 al 50, de 132 contactos").isVisible(), "la lista dice qué parte se ve");
await p.getByRole("link", { name: "Siguiente" }).click(); await p.getByText("Página 2 de 3").waitFor();
await angosto("contactos");
await sql("update contacto set nombre = '=HYPERLINK(\"http://malo.test\")' where negocio_id = $1 and nombre = 'Persona 001'", [id]);
await ir(p, "contactos");
const [bajada] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Exportar" }).click()]);
const csv = await readFile(await bajada.path(), "utf8");
ver(/^contactos-\d{4}-\d\d-\d\d\.csv$/.test(bajada.suggestedFilename()) && csv.startsWith("\uFEFFNombre;Teléfono;"), "exporta un CSV que Excel abre bien");
ver(csv.includes("Ana Gómez;54 9 11 5555-7777;;40500,5;Atendida;Facial;") && csv.trim().split("\r\n").length === 133, "exporta todos con sus datos");
ver(csv.includes(`"'=HYPERLINK(`), "un nombre con fórmula no se ejecuta en la planilla");
await p.goto(ficha); await p.waitForLoadState("networkidle"); await p.getByRole("button", { name: "Borrar", exact: true }).click(); await foto(p, "ficha-borrar-1280"); await p.keyboard.press("Escape");
ver((await etapa("Ana Gómez")) === "Atendida", "cerrar el aviso no borra");
await p.getByRole("button", { name: "Borrar", exact: true }).click(); await p.getByRole("button", { name: "Borrar para siempre" }).click(); await p.waitForURL(/\/contactos$/);
ver(!(await etapa("Ana Gómez")) && (await p.getByText("de 131 contactos").count()) === 1, "borrar se lleva a la persona");

// --- Importar ---
await p.getByRole("link", { name: "Importar" }).click(); await p.getByRole("heading", { name: "Importar contactos" }).waitFor(); await p.waitForLoadState("networkidle");
const archivo = (texto, codigo = "latin1", name = "clientes.csv") => p.getByLabel("Archivo CSV").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.isBuffer(texto) ? texto : Buffer.from(texto, codigo) });
await archivo(Buffer.from([0x50, 0x4b, 3, 4]), undefined, "clientes.xlsx"); await p.getByText("Ese es un archivo de Excel").waitFor();
await archivo('a;b\r\n"x;1'); await p.getByText("comilla sin cerrar en la fila 2").waitFor();
await archivo('Nombre;Apellido;Celular;Importe;Tratamiento;Observaciones;Cumpleaños\r\nMaría;Peña;11 5555-2222;$ 25.000;Láser;"Dice ""hola""\r\ny pregunta precio";3/4\r\nJosé;Núñez;011 15 5555-0000;;;;\r\nLuz;;5555;;;;\r\n;;;;;;\r\nMaría bis;;1155552222;;;;\r\nSin tel;;;;;;\r\n');
await p.getByRole("heading", { name: "Qué hay en cada columna" }).waitFor();
const puesto = await p.locator("main select").evaluateAll((xs) => xs.map((x) => x.selectedOptions[0].textContent));
ver(puesto.join() === "Nombre,Nombre,Teléfono,Valor,Tratamiento,Nota,No traer,Consulta", `reconoce las columnas: ${puesto}`);
await p.getByRole("button", { name: "Revisar las 5 filas" }).click(); await p.getByRole("heading", { name: "Entran 2 contactos" }).waitFor();
ver(await p.getByText("Mismo teléfono que Otra, que ya está cargado.").isVisible() && await p.getByText("Mismo teléfono que la fila 2.").isVisible() && await p.getByText("Fila 4: Luz").isVisible(), "avisa repetidos y problemas con su número de fila");
await angosto("importar");
await p.getByLabel(/^Celular/).selectOption("nota"); ver((await p.getByRole("button", { name: /^Importar/ }).count()) === 0, "cambiar una columna obliga a revisar de nuevo");
await p.getByLabel(/^Celular/).selectOption("nombre"); await p.getByLabel(/^Importe/).selectOption("telefono"); await p.getByLabel(/^Tratamiento/).selectOption("telefono");
await p.getByRole("button", { name: /^Revisar/ }).click(); await p.getByText("Hay dos columnas puestas como Teléfono").waitFor();
await p.getByLabel(/^Celular/).selectOption("telefono"); await p.getByLabel(/^Importe/).selectOption("valor"); await p.getByLabel(/^Tratamiento/).selectOption({ label: "Tratamiento" });
await p.getByRole("button", { name: /^Revisar/ }).click(); await p.getByRole("button", { name: "Importar 2 contactos" }).click(); await p.getByRole("heading", { name: "Listo: entraron 2 contactos" }).waitFor();
const [m] = await sql("select k.telefono, k.valor, n.texto, k.datos::text from contacto k join nota n on n.contacto_id = k.id where k.negocio_id = $1 and k.nombre = 'María Peña'", [id]);
ver(m?.telefono === "5491155552222" && Number(m.valor) === 25000 && m.texto === 'Dice "hola"\r\ny pregunta precio' && m.datos.includes("Láser"), `importa todo bien: ${JSON.stringify(m)}`);
// Lo exportado vuelve a entrar igual, y 2.000 filas con mucho texto pasan
await archivo(csv, "utf8"); await p.getByRole("button", { name: "Revisar las 132 filas" }).click(); await p.getByRole("heading", { name: "Entran 131 contactos" }).waitFor();
ver(await p.getByText("Ana Gómez").first().isVisible(), "reconoce su propio archivo");
await archivo("Nombre,Celular,Nota\n" + Array.from({ length: 2000 }, (_, i) => `Persona importada ${i},11 6${String(i).padStart(7, "0")},"${"Preguntó por el tratamiento. ".repeat(8)}"`).join("\n"), "utf8");
await p.getByRole("button", { name: "Revisar las 2.000 filas" }).click(); await p.getByRole("button", { name: "Importar 2.000 contactos" }).click(); await p.getByRole("heading", { name: "Listo: entraron 2.000 contactos" }).waitFor();
await archivo("Nombre\n" + "x\n".repeat(2001)); await p.getByRole("button", { name: /^Revisar/ }).click(); await p.getByText("hasta 2.000 por vez").waitFor();

// --- Ajustes ---
await ir(p, "ajustes/embudo");
const etapas = async () => (await sql("select nombre from etapa where negocio_id = $1 order by orden", [id])).map((e) => e.nombre).join();
await p.getByRole("button", { name: "Agregar etapa" }).click(); const da = p.getByRole("dialog", { name: "Agregar etapa" });
await da.getByLabel("Nombre").fill("consulta"); await da.getByRole("button", { name: "Agregar" }).click(); await da.getByText("Ya hay una etapa con ese nombre.").waitFor();
await da.getByLabel("Nombre").fill("Seña paga"); await da.getByRole("button", { name: "Agregar" }).click(); await da.waitFor({ state: "hidden" });
ver((await etapas()) === "Consulta,Turno reservado,Seña paga,Atendida,No siguió", `la etapa nueva va después de la última en curso: ${await etapas()}`);
const subir = p.getByRole("button", { name: "Subir Seña paga" });
await subir.focus(); await p.keyboard.press("Enter"); await p.waitForFunction(() => document.querySelectorAll("ol li")[1].textContent.startsWith("Seña paga"));
await p.keyboard.press("Enter"); await p.waitForFunction(() => document.querySelectorAll("ol li")[0].textContent.startsWith("Seña paga"));
ver((await etapas()).startsWith("Seña paga,Consulta") && await p.getByRole("button", { name: "Bajar Seña paga" }).evaluate((x) => x === document.activeElement), "se ordena con el teclado sin perder el lugar");
await p.getByRole("button", { name: "Editar Consulta" }).click(); const de = p.getByRole("dialog", { name: "Etapa Consulta" });
await foto(p, "ajustes-etapa-1280");
await de.getByLabel(/^Tiene [\d.]+ contactos/).selectOption({ label: "Turno reservado" }); await de.getByRole("button", { name: "Borrar etapa" }).click(); await de.waitFor({ state: "hidden" });
ver((await sql("select count(*)::int as n from contacto k join etapa e on e.id = k.etapa_id where k.negocio_id = $1 and e.nombre = 'Turno reservado'", [id]))[0].n > 2000, "borrar una etapa pasa sus contactos a otra");
await p.getByLabel("Dato nuevo").fill("Obra social"); await p.getByRole("button", { name: "Agregar dato" }).click(); await p.getByRole("button", { name: "Editar Obra social" }).waitFor();
await p.getByRole("button", { name: "Editar Tratamiento" }).click(); ver(await p.getByText("lo que está cargado en 1 contacto.").isVisible(), "avisa cuántos lo tienen cargado");
await p.getByRole("button", { name: "Borrar dato" }).click(); await p.getByRole("button", { name: "Editar Tratamiento" }).waitFor({ state: "detached" });
await p.getByRole("button", { name: "Agregar regla" }).click(); const dr = p.getByRole("dialog", { name: "Agregar regla" });
await dr.getByLabel("Entonces").selectOption("mensaje"); await dr.getByLabel("En la etapa").selectOption({ label: "Turno reservado" }); await dr.getByLabel("Mensaje", { exact: true }).fill("Hola, ¿seguís interesada?");
await dr.getByLabel(/^Plantilla/).fill("Mi plantilla"); await foto(p, "ajustes-regla-1280"); await dr.getByRole("button", { name: "Guardar" }).click(); await dr.getByText("solo minúsculas, números y guion bajo").waitFor();
await dr.getByLabel(/^Plantilla/).fill("recordatorio_1"); await dr.getByRole("button", { name: "Guardar" }).click(); await dr.waitFor({ state: "hidden" }); await p.getByText("Guardada.").waitFor();
ver(await p.getByText("Manda el mensaje: Hola, ¿seguís interesada?").isVisible(), "la regla queda en la lista");
await p.getByRole("button", { name: "Editar la regla de Turno reservado, 3 días" }).click(); await p.getByLabel("Activa").uncheck(); await p.getByRole("button", { name: "Guardar", exact: true }).click(); await p.getByText("(pausada)").waitFor();
await angosto("ajustes");

// --- El equipo usa todo menos la configuración ---
const correo = `${randomBytes(4).toString("hex")}`;
const { p: q } = await persona(b, { nombre: `Equipo ${correo}`, ancho: 390 });
await sql(`insert into miembro (negocio_id, usuario_id, rol) select $1, id, 'equipo' from "user" where name = $2`, [id, `Equipo ${correo}`]);
await ir(q, "embudo"); ver(await q.getByRole("button", { name: "Nuevo contacto" }).isVisible(), "el equipo usa el embudo");
await q.goto(`/n/${id}/ajustes/embudo`); ver(await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra a configurar");
const { p: x } = await persona(b, { nombre: "Ajena" });
ver((await x.request.get(`/n/${id}/contactos/exportar`)).status() === 404, "una cuenta ajena no exporta");
const sinSesion = await (await b.newContext({ baseURL: BASE })).newPage();
await sinSesion.goto(`/n/${id}/contactos/exportar`); ver(sinSesion.url().includes("/entrar"), "sin sesión no exporta");

if (process.env.FOTOS) { await p.emulateMedia({ colorScheme: "dark" }); for (const r of ["embudo", "contactos", "ajustes/embudo"]) { await ir(p, r); await p.screenshot({ path: `${process.env.FOTOS}/oscuro-${r.replace("/", "-")}.png` }); } }
for (const t of ["seguimiento_hecho", "seguimiento", "nota", "tarea", "turno", "contacto"]) await sql(`delete from ${t} where negocio_id = $1`, [id]);
await sql("delete from negocio where id = $1", [id]);
await b.close(); cerrar();
