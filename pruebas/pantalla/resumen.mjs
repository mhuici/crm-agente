// El resumen de la semana y la portada de quien implementa.
import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const FOTOS = process.env.FOTOS;
/** Captura en claro y en oscuro, en 1280 y 360, controlando que nada se vaya de ancho ni quede chico para el dedo. */
async function mirar(p, nombre) {
  for (const ancho of [1280, 360]) {
    await p.setViewportSize({ width: ancho, height: 800 }); await sinDesborde(p, nombre);
    if (FOTOS) for (const colorScheme of ["light", "dark"]) { await p.emulateMedia({ colorScheme }); await p.screenshot({ path: `${FOTOS}/${nombre}-${ancho}-${colorScheme}.png`, fullPage: true }); }
    await p.emulateMedia({ colorScheme: "light" });
  }
  const chicos = await p.locator("main a:visible, main button:visible, main summary:visible").evaluateAll((xs) => xs.filter((x) => x.getBoundingClientRect().height < 43.5).map((x) => x.textContent));
  ver(!chicos.length, `${nombre}: se puede tocar con el dedo (${chicos.join(" | ")})`);
  await p.setViewportSize({ width: 1280, height: 800 });
}
const tarjeta = (p, titulo) => p.locator("section.tarjeta", { has: p.getByRole("heading", { name: titulo }) });
const dice = async (l, t) => (await l.innerText()).replaceAll("\u00a0", " ").includes(t);

const b = await abrirNavegador();
const { p } = await persona(b, { nombre: "Implementa", implementa: true });
await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
const nuevo = await negocio(p, "Negocio sin empezar"), id = await negocio(p, "Estética de prueba");
await p.getByRole("link", { name: "Resumen" }).click(); await p.waitForURL(/resumen/);
await p.getByText("Todavía no pasó nada para contar").waitFor();
ver(!(await p.textContent("main")).match(/Ahora|Valen/), "sin datos no muestra ceros");
for (const t of ["Conectar WhatsApp", "Cargar los horarios de atención", "Prender el agente"]) ver(await p.getByRole("link", { name: t }).isVisible(), `dice que falta: ${t}`);
await mirar(p, "resumen-vacio");

// Tres semanas de historia. La semana pasada: lunes a domingo, hora de Buenos Aires.
const [{ lunes }] = await sql("select (date_trunc('week', now() at time zone 'America/Argentina/Buenos_Aires') - interval '7 days')::date::text as lunes");
const el = (dia, hora) => `('${lunes}'::date + ${dia} + time '${hora}') at time zone 'America/Argentina/Buenos_Aires'`;
await sql("update migracion set aplicada_en = least(aplicada_en, now() - interval '60 days') where nombre = '100_segunda_etapa.sql'");
await sql("update negocio set creado_en = now() - interval '30 days', agente_activo = true, tope_respuestas = 20 where id = $1", [id]);
const [{ id: recurso }] = await sql("select id from recurso where negocio_id = $1", [id]);
await sql("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, $2, d, '10:00', '19:00' from generate_series(1, 5) d", [id, recurso]);
const [{ id: servicio }] = await sql("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000) returning id", [id]);
await sql("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado, creado_en) values ($1, $2, '1', '+54 9 11 5550-0000', 'x', now() - interval '30 days')", [id, id]);
const gente = await sql("insert into contacto (negocio_id, nombre, etapa_id) select $1, 'Persona ' || g, (select id from etapa where negocio_id = $1 order by orden limit 1) from generate_series(1, 6) g returning id", [id]);
const convs = []; for (const k of gente) convs.push((await sql("insert into conversacion (negocio_id, contacto_id) values ($1, $2) returning id", [id, k.id]))[0].id);
const mensaje = (i, autor, cuando) => sql(`insert into mensaje (negocio_id, conversacion_id, autor, texto, estado, creado_en) values ($1, $2, $3, 'hola', $4, ${cuando})`, [id, convs[i], autor, autor === "cliente" ? "recibido" : "enviado"]);
for (const [i, dia] of [[0, -8], [0, 1], [1, 1], [2, 2], [3, 5]]) { await mensaje(i, "cliente", el(dia, "21:30")); await mensaje(i, "agente", el(dia, "21:31")); }
await mensaje(4, "cliente", el(2, "12:00")); await mensaje(4, "persona", el(2, "12:05"));
await sql(`update conversacion set atiende = 'persona', motivo_persona = 'Pidió hablar con una persona', ultimo_cliente_en = ${el(2, "21:30")} where id = $1`, [convs[2]]);
await sql(`update evento set en = ${el(3, "12:00")} where negocio_id = $1 and tipo = 'freno'`, [id]); // frenó el jueves, no recién
await sql("update conversacion v set ultimo_cliente_en = (select max(creado_en) from mensaje where conversacion_id = v.id and autor = 'cliente') where negocio_id = $1", [id]);
const turno = (dia, hora, estado, origen) => sql(`insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin, estado, origen, creado_en) values ($1, $2, $3, $4, 'Limpieza', ${el(dia, hora)}, ${el(dia, hora)} + interval '1 hour', $5, $6, ${el(Math.min(dia, 2), "09:00")})`, [id, recurso, gente[0].id, servicio, estado, origen]);
await turno(-7, "10:00", "cumplido", "persona"); await turno(1, "10:00", "cumplido", "atencion"); await turno(2, "11:00", "ausente", "persona"); await turno(3, "10:00", "reservado", "persona"); await turno(12, "10:00", "reservado", "atencion"); await turno(12, "12:00", "cancelado", "atencion");
await sql(`insert into cobro (negocio_id, monto, estado, medio, pagado_en, creado_en) values ($1, 5000, 'pagado', 'manual', ${el(2, "10:00")}, ${el(-8, "10:00")})`, [id]);
await sql("insert into uso_ia (negocio_id, dia, agente, modelo, pedidos, entrada, salida, cache_lectura, cache_escritura) values ($1, (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'atencion', 'claude-opus-5-6', 40, 800000, 60000, 2000000, 300000), ($1, (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'interno', 'claude-prueba', 4, 9000, 700, 0, 0)", [id]);

await p.goto(`/n/${id}`); ver(p.url().endsWith("/resumen"), "el negocio abre en el resumen");
ver(await p.getByText("Ahora hay 1 charla esperando a una persona").isVisible(), "avisa que alguien espera");
await mirar(p, "resumen-en-curso");
await p.getByRole("link", { name: "Anterior" }).click(); await p.waitForURL(/semana=/); await p.getByRole("link", { name: "Siguiente" }).waitFor();
const agente = tarjeta(p, "Turnos que reservó el agente"), texto = await p.locator("main").innerText();
ver(await dice(agente, "\n2\n") && await dice(agente, "Valen $ 76.000") && await dice(agente, "Otro se canceló o no pagó la seña"), "turnos del agente, su valor y el que no quedó");
ver(await dice(tarjeta(p, "Consultas contestadas con el negocio cerrado"), "\n4\n"), "consultas con el negocio cerrado");
ver(await dice(tarjeta(p, "Personas nuevas"), "\n4\n") && await dice(tarjeta(p, "Personas nuevas"), "La semana anterior: 0"), "personas nuevas y la comparación");
ver(await dice(tarjeta(p, "Charlas que llevó solo"), "\n3\n") && await dice(tarjeta(p, "Charlas que llevó solo"), "En otra hizo falta una persona"), "charlas que llevó solo el agente");
ver(await dice(tarjeta(p, "Turnos que vinieron"), "Igual que la semana anterior") || await dice(tarjeta(p, "Turnos que vinieron"), "\n1\n"), "vinieron");
ver(await p.getByRole("link", { name: "Hay 1 que ya pasó y no dice si vino" }).isVisible(), "lleva a marcar el turno que falta");
ver(await dice(tarjeta(p, "Señas cobradas"), "$ 5.000"), "señas");
ver(!/\bIA\b|US\$|token/.test(texto), "el costo de la IA no está en el resumen");
ver(!(await agente.getByText("Turnos que el agente sacó esta semana").isVisible()), "la definición está cerrada");
await agente.locator("summary").focus(); await p.keyboard.press("Enter"); await agente.getByText("Turnos que el agente sacó esta semana").waitFor();
await p.getByRole("button", { name: "Copiar para mandar" }).click(); await p.getByText("Copiado. Pegalo en el chat.").waitFor();
const copiado = (await p.evaluate(() => navigator.clipboard.readText())).replaceAll("\u00a0", " ");
ver(/^\*Estética de prueba\*, semana del .+\n\nEl agente reservó 2 turnos, por \$ 76\.000\.\nSe cobró 1 seña: \$ 5\.000\./.test(copiado), `copia un texto listo para mandar: ${copiado}`);
await mirar(p, "resumen-semana");
for (const rara of ["2099-01-01", "cualquiera", "2026-02-31"]) { await p.goto(`/n/${id}/resumen?semana=${rara}`); ver(await p.getByText("la semana todavía no terminó").isVisible(), `una semana rara muestra la actual: ${rara}`); }
await p.goto(`/n/${id}/resumen?semana=2025-06-03`); ver(await p.getByText("Sin datos de esa semana").first().isVisible() && !(await p.getByRole("link", { name: "Anterior" }).count()), "antes de empezar no hay datos, y lo dice");

// Portada de quien implementa
await p.goto("/");
const mal = p.locator(".tarjeta", { has: p.getByRole("link", { name: "Estética de prueba" }) });
ver(await dice(mal, "1 charla espera a una persona desde hace") && await dice(mal, "US$"), "la portada dice qué necesita y cuánto gastó de IA");
ver(await p.getByText("Falta conectar WhatsApp").isVisible() && await p.getByRole("link", { name: "Negocio sin empezar" }).isVisible(), "el que se está armando no es una urgencia");
ver(!/Persona \d/.test(await p.textContent("main")), "no hay nombres de contactos");
await mal.getByRole("link", { name: "Contestar o avisarle al equipo" }).click(); await p.waitForURL(new RegExp(`/n/${id}/chats`)); ver(true, "el aviso lleva a la pantalla justa");
await sql("delete from canal where negocio_id = $1", [id]); await p.goto("/");
ver(await dice(mal, "Urgente. WhatsApp está desconectado"), "avisa que se desconectó"); await mirar(p, "portada");
ver((await mal.getByRole("link", { name: "Volver a conectarlo" }).getAttribute("href")) === `/n/${id}/ajustes/whatsapp`, "y lleva a conectarlo");
await p.getByRole("link", { name: "Ver el detalle" }).click(); await p.waitForURL(/salud/);
ver(await dice(p.locator("table"), "Sin precio conocido") && await dice(p.locator("table"), "US$ 6,30"), "el detalle por modelo"); await mirar(p, "salud");

// El equipo ve el resumen sin plata; el dueño lo ve entero, y ninguno ve la salud ni los costos
for (const rol of ["equipo", "duenio"]) {
  const { p: q, correo } = await persona(b, { nombre: rol });
  await sql("insert into miembro (negocio_id, usuario_id, rol) select $1, id, $3 from \"user\" where email = $2", [id, correo, rol]);
  const r = await q.goto(`/n/${id}/resumen?semana=${lunes}`), todo = (await r.text()) + (await q.content());
  ver(await q.getByText("Turnos que reservó el agente").first().isVisible(), `${rol}: ve el resumen`);
  if (rol === "equipo") { ver(!/76000|76\.000|38\.000|5\.000|Señas cobradas|Copiar para mandar/.test(todo), "al equipo no le llega nada de plata"); await mirar(q, "resumen-equipo"); }
  else ver(/76\.000/.test(todo) && await q.getByRole("button", { name: "Copiar para mandar" }).isVisible(), "el dueño ve la plata y puede compartirlo");
  await q.goto("/"); const inicio = await q.content();
  ver(await q.getByRole("link", { name: /Estética de prueba/ }).isVisible() && !/US\$|IA de este mes|Necesitan algo|desconectado|tarea automática/.test(inicio), `${rol}: la portada sigue como antes`);
  await q.goto("/salud"); ver(await q.getByText("No encontramos esa página").isVisible(), `${rol}: no entra a los costos`);
}
await sql("delete from negocio where id = any($1)", [[id, nuevo]]);
await b.close(); cerrar();
