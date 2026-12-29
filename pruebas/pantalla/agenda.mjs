import { abrirNavegador, cerrar, negocio, persona, sinDesborde, sql, ver } from "./ayuda.mjs";

const b = await abrirNavegador();
const { p } = await persona(b, { nombre: "Implementa", implementa: true });
const id = await negocio(p);
const base = `/n/${id}/agenda`;
const [{ hoy, lunes, martes }] = await sql("select h::text as hoy, l::text as lunes, (l + 1)::text as martes from (select h, h + 7 + mod(8 - extract(dow from h)::int, 7) as l from (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as h) x) y");
const turnos = () => sql("select k.nombre, r.nombre as recurso, t.estado, to_char(t.inicio at time zone n.zona, 'YYYY-MM-DD HH24:MI') as cuando from turno t join contacto k on k.id = t.contacto_id join recurso r on r.id = t.recurso_id join negocio n on n.id = t.negocio_id where t.negocio_id = $1 order by t.inicio, k.nombre", [id]);
const ir = async (q, ruta = "") => { await q.goto(ruta); await q.waitForLoadState("networkidle"); };

// Sin nada cargado explica qué falta
await ir(p, base);
ver(await p.getByText("Todavía no hay servicios").isVisible(), "avisa que faltan servicios");
ver(await p.getByRole("button", { name: "Sacar turno", exact: true }).isDisabled(), "sin servicios no se saca turno");
await p.getByRole("link", { name: "Cargarlo ahora" }).click(); await p.waitForURL(/ajustes\/agenda/); await p.waitForLoadState("networkidle");

// Ajustes: servicio, quién atiende, horarios partidos, copiar, tramo pisado
await p.getByRole("button", { name: "Agregar un servicio" }).click();
await p.getByLabel("Nombre", { exact: true }).fill("Limpieza"); await p.getByLabel("Precio en pesos").fill("treinta"); await p.getByRole("button", { name: "Agregar servicio" }).click();
await p.getByText("No se entiende el precio").waitFor();
ver((await p.getByLabel("Nombre", { exact: true }).inputValue()) === "Limpieza", "si el precio está mal no pierde lo escrito");
await p.getByLabel("Precio en pesos").fill("38.000"); await p.getByRole("button", { name: "Agregar servicio" }).click();
await p.getByText("60 min · $ 38.000").waitFor(); ver(true, "agrega el servicio con precio en pesos");
await p.getByLabel("Agregar a alguien más").fill("Juan"); await p.getByRole("button", { name: "Agregar", exact: true }).click();
await p.getByRole("heading", { name: "Juan" }).waitFor();
const ficha = (n) => p.getByRole("article").filter({ has: p.getByRole("heading", { name: n }) });
await ficha("Limpieza").getByRole("button", { name: "Editar" }).click(); await ficha("Limpieza").getByLabel("Agenda").check(); await ficha("Limpieza").getByRole("button", { name: "Guardar" }).click();
await p.getByText("60 min · $ 38.000 · Agenda").waitFor(); ver(true, "se elige quién hace el servicio");
await ficha("Limpieza").getByRole("button", { name: "Editar" }).click(); ver((await ficha("Limpieza").getByLabel("Precio en pesos").inputValue()) === "38.000", "el precio vuelve como se escribió");
await ficha("Limpieza").getByLabel("Agenda").uncheck(); await ficha("Limpieza").getByRole("button", { name: "Guardar" }).click(); await p.getByText("60 min · $ 38.000", { exact: true }).waitFor();
await ficha("Juan").getByRole("button", { name: "Pausar" }).click(); await p.getByRole("heading", { name: "Juan (en pausa)" }).waitFor();
await ficha("Juan").getByRole("button", { name: "Reactivar" }).click(); await p.getByRole("heading", { name: "Juan", exact: true }).waitFor(); ver(true, "pausa y reactiva");
await p.getByLabel("Empiezan cada").selectOption("60"); await p.getByRole("button", { name: "Guardar", exact: true }).click(); await p.getByText("Guardado", { exact: true }).waitFor();
ver((await sql("select paso_turnos_min as p from negocio where id = $1", [id]))[0].p === 60, "cambia cada cuánto se ofrecen"); await sql("update negocio set paso_turnos_min = 30 where id = $1", [id]);
await ir(p, `/n/${id}/ajustes/agenda`);
await p.getByLabel("De quién").selectOption({ label: "Agenda" });
const dia = (n) => p.getByRole("group", { name: n, exact: true }).filter({ visible: true });
await dia("Lunes").getByRole("button", { name: "Agregar horario" }).click(); await dia("Lunes").getByRole("button", { name: "Agregar horario" }).click();
ver((await dia("Lunes").locator("input[type=time]").evaluateAll((xs) => xs.map((x) => x.value))).join() === "09:00,13:00,16:00,20:00", "propone mañana y tarde");
await dia("Lunes").getByLabel("Lunes, desde").nth(1).fill("12:00");
ver(await dia("Lunes").getByRole("alert").getByText("se pisa").isVisible(), "avisa el tramo que se pisa mientras se escribe");
await p.getByRole("button", { name: "Guardar horarios" }).filter({ visible: true }).click(); await p.getByText("Falta corregir el lunes").waitFor(); ver(true, "no guarda un tramo pisado");
await dia("Lunes").getByLabel("Lunes, desde").nth(1).fill("16:00");
await dia("Lunes").getByRole("button", { name: "Copiar a otros días" }).click(); await dia("Lunes").getByLabel("Martes").check(); await dia("Lunes").getByRole("button", { name: "Copiar", exact: true }).click();
await p.getByRole("button", { name: "Guardar horarios" }).filter({ visible: true }).click(); await p.getByText("Guardado").filter({ visible: true }).waitFor();
ver((await sql("select dia, desde::text, hasta::text from horario where negocio_id = $1 order by dia, desde", [id])).map((h) => `${h.dia} ${h.desde.slice(0, 5)}-${h.hasta.slice(0, 5)}`).join() === "1 09:00-13:00,1 16:00-20:00,2 09:00-13:00,2 16:00-20:00", "guarda el lunes y su copia en martes");
await p.getByLabel("Motivo").fill("Feriado"); await p.getByLabel("Desde el").fill(martes);
ver((await p.getByLabel("Hasta el").inputValue()) === martes, "el hasta acompaña al desde");
await p.getByRole("button", { name: "Bloquear" }).click(); await p.getByText("todo el día").waitFor(); ver(true, "carga el feriado");
await p.getByLabel("Motivo").fill("De más"); await p.getByRole("button", { name: "Bloquear" }).click(); await p.getByRole("button", { name: /^Quitar De más/ }).click(); await p.getByRole("button", { name: /^Quitar De más/ }).waitFor({ state: "detached" }); ver(true, "quita un bloqueo");
await sinDesborde(p, "ajustes de agenda"); await p.setViewportSize({ width: 360, height: 780 }); await sinDesborde(p, "ajustes de agenda"); await p.setViewportSize({ width: 1280, height: 850 });

// Sacar un turno a alguien nuevo, tocando la grilla a las 10
await ir(p, `${base}?dia=${lunes}&quien=${(await sql("select id from recurso where negocio_id = $1 and nombre = 'Agenda'", [id]))[0].id}`);
const grilla = p.getByRole("group", { name: "Turnos por hora" }), ventana = p.locator("dialog[open]");
const caja = await grilla.boundingBox(), cabeza = await grilla.locator("> div").nth(1).boundingBox();
await p.mouse.click(caja.x + 300, cabeza.y + cabeza.height + 64 * 1.2);
await ventana.waitFor();
await ventana.getByRole("radio", { name: "10:00" }).waitFor();
ver(await ventana.getByRole("radio", { name: "10:00" }).isChecked(), "tocar la grilla deja elegida esa hora");
ver((await ventana.getByRole("radio").count()) === 14, "ofrece los 14 horarios del día");
await ventana.getByRole("button", { name: "Guardar turno" }).click(); await ventana.getByText("Elegí para quién es el turno").waitFor(); ver(true, "pide para quién es");
await ventana.getByLabel("Para quién").fill("Ana Prueba"); await ventana.getByText("No hay nadie con ese nombre").waitFor();
await ventana.getByRole("button", { name: "Es alguien nuevo" }).click();
ver((await ventana.getByLabel("Nombre").inputValue()) === "Ana Prueba", "alguien nuevo arranca con lo buscado");
await ventana.getByLabel("Teléfono, si lo tenés").fill("123"); await ventana.getByRole("button", { name: "Guardar turno" }).click(); await ventana.getByText("El teléfono no parece válido").waitFor();
ver((await sql("select 1 from contacto where negocio_id = $1", [id])).length === 0, "si falla no queda el contacto suelto");
await ventana.getByLabel("Teléfono, si lo tenés").fill("11 5555-1234"); await ventana.getByRole("button", { name: "Guardar turno" }).click();
await p.getByText("Turno guardado: Ana Prueba").waitFor();
ver((await turnos())[0]?.cuando === `${lunes} 10:00`, "guarda el turno a la hora elegida, en hora argentina");

// Buscando, poner igual fuera de horario, y nunca encimado
const sacar = async (q) => { await q.getByRole("button", { name: "Sacar turno", exact: true }).click(); await q.locator("dialog[open]").getByLabel("Para quién").fill("prueb"); await q.locator("dialog[open]").getByRole("button", { name: /Ana Prueba/ }).click(); };
await sacar(p);
await ventana.getByRole("radio", { name: "09:00" }).waitFor(); ver((await ventana.getByRole("radio", { name: "10:00", exact: true }).count()) === 0, "no ofrece el horario ocupado");
await ventana.getByRole("button", { name: "Poner igual en otro horario" }).click(); await ventana.locator("input[type=time]").fill("10:30"); await ventana.getByRole("button", { name: "Guardar turno" }).click();
await ventana.getByText("Ese horario ya está ocupado").waitFor(); ver(true, "poniendo igual tampoco se encima");
await ventana.locator("input[type=time]").fill("21:10"); await ventana.getByRole("button", { name: "Guardar turno" }).click(); await p.getByText("a las 21:10").waitFor(); ver(true, "pone igual fuera de horario");

// El feriado se ve y ofrece el próximo día con lugar
await p.keyboard.press("ArrowRight"); await p.waitForURL(new RegExp(`dia=${martes}`)); await grilla.getByText("Feriado").waitFor(); ver(true, "la flecha pasa al día siguiente y se ve el feriado");
await sacar(p); await ventana.getByText("No hay lugar ese día").waitFor(); await ventana.getByRole("button", { name: /^Ver el lunes/ }).click(); await ventana.getByRole("radio", { name: "09:00" }).waitFor(); ver(true, "salta al próximo día con lugar");
await p.keyboard.press("ArrowRight"); await p.waitForTimeout(300); ver(p.url().includes(martes), "con la ventana abierta las flechas no cambian de día");
await p.keyboard.press("Escape"); await ventana.waitFor({ state: "detached" });
await p.locator("body").click({ position: { x: 5, y: 400 } }); await p.keyboard.press("ArrowLeft"); await p.waitForURL(new RegExp(`dia=${lunes}`)); ver(true, "la flecha vuelve");
for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowRight");
await p.waitForURL((u) => Date.parse(u.searchParams.get("dia")) - Date.parse(lunes) === 3 * 864e5); ver(true, "tres flechas seguidas avanzan tres días");
await ir(p, `${base}?dia=${lunes}`);

// Reprogramar, cancelar y volver atrás
await grilla.getByRole("button", { name: /Ana Prueba.*10:00/ }).click(); ver((await ventana.getByRole("button", { name: "Vino", exact: true }).count()) === 0, "de un turno que no llegó no se puede decir que vino");
await ventana.getByRole("button", { name: "Reprogramar" }).click(); await ventana.getByRole("radio", { name: "10:30" }).check(); await ventana.getByRole("button", { name: "Guardar el cambio" }).click();
await p.getByText("Turno cambiado").waitFor(); ver((await turnos())[0].cuando === `${lunes} 10:30`, "reprograma sobre su propio horario");
await grilla.getByRole("button", { name: /Ana Prueba.*10:30/ }).click(); await ventana.getByRole("button", { name: "Cancelar turno" }).click(); await p.getByText("quedó cancelado").waitFor();
await p.getByText("Cancelados (1)").waitFor(); ver((await grilla.getByRole("button", { name: /10:30/ }).count()) === 0, "el cancelado sale de la grilla");
await p.getByRole("button", { name: "Volver atrás" }).click(); await grilla.getByRole("button", { name: /Ana Prueba.*10:30/ }).waitFor(); ver(true, "se puede volver atrás");

// Hoy: vino / no vino
await sql("insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin) select $1, r.id, k.id, s.id, s.nombre, ($2::date + time '08:00') at time zone 'America/Argentina/Buenos_Aires', ($2::date + time '09:00') at time zone 'America/Argentina/Buenos_Aires' from recurso r, contacto k, servicio s where r.negocio_id = $1 and r.nombre = 'Juan' and k.negocio_id = $1 and s.negocio_id = $1", [id, hoy]);
await p.getByRole("link", { name: "Hoy", exact: true }).click(); await p.getByLabel("Quién atiende").selectOption({ label: "Todos" }); await grilla.getByRole("button", { name: /Ana Prueba.*Juan/ }).click();
await ventana.getByRole("button", { name: "No vino" }).click(); await p.getByText("Ana Prueba: no vino").waitFor(); ver((await turnos())[0].estado === "ausente", "marca que no vino");
await p.getByRole("link", { name: "Semana", exact: true }).click(); await p.waitForURL(/vista=semana/); ver((await grilla.locator("a").count()) === 7, "la semana muestra siete días"); await sinDesborde(p, "semana");

// Tareas
await p.getByRole("button", { name: "Agregar tarea" }).click(); await p.getByLabel("Qué hay que hacer").fill("Llamar a Ana"); await p.getByRole("button", { name: "Agregar", exact: true }).click();
await p.getByRole("region", { name: "Próximas" }).getByLabel(/Llamar a Ana/).waitFor();
await sql("update tarea set vence_en = now() - interval '2 days' where negocio_id = $1", [id]); await p.reload(); await p.waitForLoadState("networkidle");
await p.getByRole("region", { name: "Vencidas" }).getByLabel(/Llamar a Ana/).click(); await p.getByText("Hecha: Llamar a Ana").waitFor(); await p.getByRole("region", { name: "Vencidas" }).waitFor({ state: "detached" }); ver(true, "una vencida se marca hecha");
await p.getByRole("button", { name: "Volver atrás" }).click(); await p.getByRole("region", { name: "Vencidas" }).getByLabel(/Llamar a Ana/).waitFor(); ver(true, "y se vuelve atrás");

// El equipo, desde el celular: usa la agenda, no la configura, y saca un turno
await ir(p, `/n/${id}/ajustes`); await p.selectOption("[name=rol]", "equipo"); await p.getByRole("button", { name: "Crear enlace de invitación" }).click();
const enlace = new URL(await p.getByLabel("Enlace de invitación").inputValue()).pathname;
const { p: q } = await persona(b, { nombre: "Equipo", siguiente: enlace, ancho: 360 });
await q.waitForLoadState("networkidle"); await q.getByRole("button", { name: "Aceptar invitación" }).click(); await q.waitForURL(new RegExp(`/n/${id}`));
await q.goto(`/n/${id}/ajustes/agenda`); ver(await q.getByText("No encontramos esa página").isVisible(), "el equipo no entra a los ajustes de la agenda");
await ir(q, `${base}?dia=${lunes}`); await sinDesborde(q, "día en el celular");
ver(await q.getByRole("group", { name: "Turnos por hora" }).isHidden(), "en el celular no hay grilla");
await sacar(q); const chica = q.locator("dialog[open]");
await chica.getByRole("radio", { name: "09:00" }).waitFor(); await sinDesborde(q, "sacar turno en el celular"); await chica.getByRole("radio", { name: "09:00" }).check({ force: true });
// Mientras tanto otra persona ocupa ese horario
await sql("insert into turno (negocio_id, recurso_id, contacto_id, titulo, inicio, fin) select $1, r.id, k.id, 'Otro', ($2::date + time '09:00') at time zone 'America/Argentina/Buenos_Aires', ($2::date + time '10:00') at time zone 'America/Argentina/Buenos_Aires' from recurso r, contacto k where r.negocio_id = $1 and r.nombre = 'Agenda' and k.negocio_id = $1", [id, lunes]);
await chica.getByRole("button", { name: "Guardar turno" }).click(); await chica.getByText("Ese horario no está disponible").waitFor();
await chica.getByRole("radio", { name: "09:00" }).waitFor({ state: "detached" }); ver(true, "si se ocupó mientras tanto lo dice y actualiza los horarios");
await chica.getByRole("radio", { name: "16:00" }).check({ force: true }); await chica.getByRole("button", { name: "Guardar turno" }).click(); await q.getByText("Turno guardado").waitFor();
await q.getByRole("button", { name: /16:00.*Ana Prueba/ }).waitFor(); ver(true, "el turno aparece en la lista del día");
await ir(q, `${base}?dia=${lunes}&vista=semana`); await sinDesborde(q, "semana en el celular");
ver((await q.getByRole("region", { name: /^Lunes/ }).getByRole("button").count()) === 4, "la semana en el celular es una lista por día");
await ir(q, `${base}?dia=2026-02-31&quien=no-es&vista=x`); ver(await q.getByRole("button", { name: "Sacar turno", exact: true }).isVisible(), "una dirección rara abre el día de hoy");

await sql("delete from turno where negocio_id = $1", [id]); await sql("delete from tarea where negocio_id = $1", [id]); await sql("delete from negocio where id = $1", [id]);
await b.close(); cerrar();
