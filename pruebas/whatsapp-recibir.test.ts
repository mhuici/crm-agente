import { expect, it, vi } from "vitest";
import { crearContacto, etapas } from "@/lib/dominio/contactos";
import { firmaValida, igual, leerCuerpo } from "@/lib/whatsapp/firma";
import { describir, orden, recibir } from "@/lib/whatsapp/recibir";
import { GET, POST } from "@/app/api/whatsapp/route";
import { admin, negocio } from "./base";
import { aviso, entrante, firmar, SECRETO } from "./meta-falsa.mjs";
import { conectado, conMeta, meta } from "./whatsapp";

const despues = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
conMeta();

const pedido = (cuerpo: string, firma: string | null = firmar(cuerpo)) => new Request("http://local/api/whatsapp", { method: "POST", body: cuerpo, headers: firma ? { "x-hub-signature-256": firma } : {} });

it("comprueba la firma sobre el cuerpo tal como llegó", () => {
  const cuerpo = Buffer.from('{"a": "ñandú"}');
  expect(firmaValida(cuerpo, firmar(cuerpo.toString()), SECRETO)).toBe(true);
  for (const f of [null, "", "sha256=", firmar('{"a":"ñandú"}'), firmar(cuerpo.toString(), "otro"), firmar(cuerpo.toString()).slice(0, -1)]) expect(firmaValida(cuerpo, f, SECRETO)).toBe(false);
  expect(firmaValida(cuerpo, firmar(cuerpo.toString(), ""), undefined)).toBe(false);
  expect(igual("", "")).toBe(false);
  expect(igual("Bearer x", "Bearer x")).toBe(true);
});

it("corta un cuerpo demasiado grande aunque no diga cuánto mide", async () => {
  let leidos = 0;
  const flujo = new ReadableStream<Uint8Array>({ pull: (c) => { leidos++; c.enqueue(new Uint8Array(1000)); } });
  expect(await leerCuerpo(new Request("http://x", { method: "POST", body: flujo, duplex: "half" } as RequestInit), 5000)).toBeNull();
  expect(leidos).toBeLessThan(12);
  expect((await leerCuerpo(new Request("http://x", { method: "POST", body: "hola" }), 5000))!.length).toBe(4);
});

it("la dirección se verifica solo con la clave configurada", async () => {
  const pedir = (q: string) => GET(new Request(`http://local/api/whatsapp?${q}`));
  const r = pedir("hub.mode=subscribe&hub.verify_token=verificar&hub.challenge=12345");
  expect([r.status, await r.text(), r.headers.get("content-type")]).toEqual([200, "12345", "text/plain"]);
  expect(pedir("hub.mode=subscribe&hub.verify_token=otra&hub.challenge=1").status).toBe(403);
  expect(pedir("").status).toBe(403);
});

it("rechaza lo que no viene de Meta y contesta 200 cuando ya guardó", async () => {
  const x = await conectado({ agente: false }), bueno = JSON.stringify(aviso({ mensajes: [entrante("hola")], numero: x.numero }));
  expect((await POST(pedido(bueno, null))).status).toBe(401);
  expect((await POST(pedido(bueno, firmar(bueno, "otro")))).status).toBe(401);
  expect((await POST(pedido("no es json"))).status).toBe(400);
  for (const raro of ["null", "[]", '{"entry":[{"changes":[{"field":"messages","value":{}}]}]}', '{"entry":"x"}']) expect((await POST(pedido(raro))).status).toBe(200);
  expect(await x.mensajes()).toHaveLength(0);
  expect((await POST(pedido(bueno))).status).toBe(200);
  expect(await x.mensajes()).toHaveLength(1);
  await Promise.all(despues);
});

it("guarda el mensaje, crea el contacto en la primera etapa y lo deja para contestar", async () => {
  const x = await conectado(), r = await x.entra(entrante("Hola, ¿tienen turno?"));
  const v = await x.charla();
  expect(r.contestar).toEqual([{ negocioId: x.id, conversacionId: v.id }]);
  expect(v).toMatchObject({ nombre: "Clienta de prueba", telefono: "5491155551234", wa_numero: "5491155551234", wa_usuario: "AR.5491155551234", sin_leer: 1, atiende: "agente" });
  expect(v.responder_desde).not.toBeNull();
  const [k] = await x.abrir((c) => c.q("select etapa_id from contacto"));
  expect(k.etapa_id).toBe((await x.abrir(etapas))[0].id);
});

it("reconoce al contacto que ya estaba cargado con otra forma de escribir el teléfono", async () => {
  const x = await conectado(), k = await x.abrir((c) => crearContacto(c, { nombre: "Ya cargada", telefono: "011 15 5555-1234" }));
  await x.entra({ ...entrante("hola"), from: "541155551234" }); // sin el 9
  const v = await x.charla();
  expect([v.contacto_id, v.nombre, v.wa_numero]).toEqual([k.id, "Ya cargada", "541155551234"]);
});

it("el mismo aviso repetido, también a la vez, se guarda una sola vez", async () => {
  const x = await conectado(), m = entrante("hola");
  const rs = await Promise.all([x.entra(m), x.entra(m), x.entra(m), x.entra(m)]);
  expect(rs.flatMap((r) => r.contestar)).toHaveLength(1);
  expect((await x.entra(m)).contestar).toHaveLength(0);
  expect(await x.mensajes()).toHaveLength(1);
  expect((await x.charla()).sin_leer).toBe(1);
});

it("varios primeros mensajes a la vez no crean dos contactos", async () => {
  const x = await conectado();
  await Promise.all([1, 2, 3, 4].map((i) => x.entra(entrante(`m${i}`))));
  expect((await admin.query("select 1 from contacto where negocio_id = $1", [x.id])).rowCount).toBe(1);
  expect(await x.mensajes()).toHaveLength(4);
});

it("ordena por la hora de WhatsApp aunque lleguen desordenados", async () => {
  const x = await conectado();
  await x.entra(entrante("segundo", undefined, 60));
  await x.entra(entrante("primero", undefined, 120));
  expect((await x.mensajes()).map((m) => m.texto)).toEqual(["primero", "segundo"]);
  expect(Date.now() - (await x.charla()).ultimo_cliente_en.getTime()).toBeLessThan(65_000);
  await x.entra(entrante("a"), entrante("b"), entrante("c")); // el mismo segundo
  expect((await x.mensajes()).slice(2).map((m) => m.texto)).toEqual(["a", "b", "c"]);
});

it("un número que no es de ningún negocio se ignora", async () => {
  expect(await recibir(aviso({ mensajes: [entrante("hola")], numero: "999" }))).toEqual({ contestar: [], confirmar: [] });
});

it("cada mensaje queda en su negocio aunque escriba la misma persona a dos", async () => {
  const a = await conectado(), b = await conectado();
  await a.entra(entrante("para a")); await b.entra(entrante("para b"));
  expect((await a.mensajes()).map((m) => m.texto)).toEqual(["para a"]);
  expect((await b.mensajes()).map((m) => m.texto)).toEqual(["para b"]);
  expect((await a.charla()).contacto_id).not.toBe((await b.charla()).contacto_id);
});

it("quien esconde su número se reconoce por su usuario", async () => {
  const x = await conectado(), sinNumero = (t: string) => ({ ...entrante(t), from: undefined, from_user_id: "AR.oculta" });
  await x.entra(sinNumero("hola")); await x.entra(sinNumero("sigo acá"));
  expect(await x.charla()).toMatchObject({ telefono: null, wa_numero: null, wa_usuario: "AR.oculta", sin_leer: 2 });
  await x.entra({ ...entrante("ahora con número"), from_user_id: "AR.oculta" });
  expect(await x.charla()).toMatchObject({ telefono: "5491155551234", sin_leer: 3 });
});

it("si cambia de número sigue siendo la misma charla", async () => {
  const x = await conectado();
  await x.entra(entrante("hola"));
  await x.entra({ from: "5491155551234", id: "wamid.sistema", timestamp: "1", type: "system", system: { type: "user_changed_number", wa_id: "5491166667777", user_id: "AR.nuevo", previous_user_id: "AR.5491155551234" } });
  await x.entra({ ...entrante("soy yo", "5491166667777"), from_user_id: "AR.nuevo" });
  expect(await x.charla()).toMatchObject({ telefono: "5491166667777", sin_leer: 2 });
  expect((await admin.query("select 1 from contacto where negocio_id = $1", [x.id])).rowCount).toBe(1);
});

it("de lo que no es texto guarda qué era", () => {
  expect(describir({ type: "audio", audio: { voice: true } })).toEqual({ tipo: "audio", texto: "Audio de voz" });
  expect(describir({ type: "image", image: { caption: "así lo quiero" } })).toEqual({ tipo: "imagen", texto: "Imagen: así lo quiero" });
  expect(describir({ type: "document", document: { filename: "orden.pdf" } })).toEqual({ tipo: "documento", texto: "Documento: orden.pdf" });
  expect(describir({ type: "location", location: { latitude: -34.6, longitude: -58.4, name: "Mi casa" } })).toEqual({ tipo: "ubicacion", texto: "Ubicación: Mi casa, -34.6 -58.4" });
  expect(describir({ type: "contacts", contacts: [{ name: { formatted_name: "Un contacto" }, phones: [{ phone: "+54 11" }] }] }).texto).toBe("Contacto: Un contacto, +54 11");
  expect(describir({ type: "button", button: { text: "Sí, confirmo" } })).toEqual({ tipo: "texto", texto: "Sí, confirmo" });
  expect(describir({ type: "interactive", interactive: { type: "list_reply", list_reply: { title: "Corte" } } }).texto).toBe("Corte");
  for (const raro of [{}, { type: "algo_nuevo" }, { type: "text" }, { type: "text", text: { body: 4 } }, { type: "image", image: null }, { type: "contacts", contacts: "x" }]) expect(describir(raro).texto).not.toBe("");
});

it("aguanta textos enormes, caracteres nulos, fechas rotas y nombres vacíos", async () => {
  const x = await conectado();
  await x.entra(entrante("a\0b" + "ñ".repeat(9000)), { ...entrante("futuro", "5491155550002"), timestamp: "99999999999" }, { ...entrante("roto", "5491155550003"), timestamp: "nunca" });
  const ms = await x.mensajes();
  expect(ms).toHaveLength(3);
  expect(ms.find((m) => m.texto.startsWith("ab"))!.texto).toHaveLength(5000);
  for (const m of ms) expect(m.creado_en.getTime()).toBeLessThanOrEqual(Date.now());
  await recibir(aviso({ mensajes: [entrante("hola", "5491155550009")], numero: x.numero, nombre: " " }));
  expect((await admin.query("select nombre from contacto where negocio_id = $1 and telefono = '5491155550009'", [x.id])).rows[0].nombre).toBe("+54 9 11 5555-0009");
});

it("un mensaje sin sentido no frena a los demás del mismo aviso", async () => {
  const x = await conectado();
  await x.entra({ type: "text" }, { id: "x", from: "abc", type: "text", text: { body: "?" } }, entrante("el bueno"));
  expect((await x.mensajes()).map((m) => m.texto)).toEqual(["el bueno"]);
});

it("los estados avanzan y nunca retroceden", async () => {
  const x = await conectado();
  await x.entra(entrante("hola"));
  const v = await x.charla();
  await admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, externo_id, estado) values ($1, $2, 'persona', 'chau', 'wamid.a', 'enviado')", [x.id, v.id]);
  const estado = async () => (await x.mensajes()).find((m) => m.externo_id === "wamid.a")!.estado;
  for (const [s, e] of [["read", "leido"], ["delivered", "leido"], ["sent", "leido"], ["failed", "leido"], ["cualquiera", "leido"]]) { await x.estados({ id: "wamid.a", status: s, timestamp: "1" }); expect(await estado()).toBe(e); }
  const otro = await conectado();
  await admin.query("update mensaje set estado = 'enviado' where externo_id = 'wamid.a'");
  await otro.estados({ id: "wamid.a", status: "read" });
  expect(await estado()).toBe("enviado"); // el aviso era de otro negocio
});

it("si lo que mandó el agente no llega, la charla pasa a una persona", async () => {
  const x = await conectado();
  await x.entra(entrante("hola"));
  const v = await x.charla();
  await admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, externo_id, estado) values ($1, $2, 'agente', 'chau', 'wamid.b', 'enviado')", [x.id, v.id]);
  await x.estados({ id: "wamid.b", status: "failed", errors: [{ code: 131042, title: "Payment issue" }] });
  expect((await x.mensajes())[1]).toMatchObject({ estado: "fallido", error: "Falta un medio de pago en la cuenta de Meta, o fue rechazado." });
  expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: expect.stringContaining("Falta un medio de pago") });
});

it("reconoce BAJA y ALTA solo como palabra suelta", () => {
  for (const t of ["BAJA", "baja", " Baja. ", "STOP", "¡BAJA!"]) expect(orden(t), t).toBe("baja");
  for (const t of ["ALTA", "alta!"]) expect(orden(t), t).toBe("alta");
  for (const t of ["¿me das de baja el turno?", "baja la persiana", "", "altas chances"]) expect(orden(t), t).toBeNull();
});

it("BAJA corta los mensajes automáticos y se confirma una sola vez; ALTA los vuelve a prender", async () => {
  const x = await conectado(), baja = JSON.stringify(aviso({ mensajes: [entrante("BAJA")], numero: x.numero }));
  await POST(pedido(baja)); await POST(pedido(baja)); await Promise.all(despues);
  expect(await x.charla()).toMatchObject({ acepta_mensajes: false, responder_desde: null });
  expect(meta.mandados).toHaveLength(1);
  expect(meta.mandados[0]).toMatchObject({ to: "+5491155551234", text: { body: expect.stringContaining("no te vamos a mandar más mensajes automáticos") } });
  expect((await x.mensajes())[1]).toMatchObject({ autor: "sistema", estado: "enviado" });
  const r = await x.entra(entrante("alta"));
  expect([r.contestar.length, r.confirmar.length, (await x.charla()).acepta_mensajes]).toEqual([0, 1, true]);
  // Sin haberse dado de baja, "alta" es un mensaje más.
  const s = await x.entra(entrante("alta"));
  expect([s.contestar.length, s.confirmar.length]).toEqual([1, 0]);
});

it("con el agente apagado o la charla en manos de una persona no lo pone a contestar", async () => {
  const x = await conectado({ agente: false });
  expect((await x.entra(entrante("hola"))).contestar).toHaveLength(0);
  const y = await conectado();
  await y.entra(entrante("hola"));
  await admin.query("update conversacion set atiende = 'persona', responder_desde = null where negocio_id = $1", [y.id]);
  expect((await y.entra(entrante("¿están?"))).contestar).toHaveLength(0);
  expect(await y.charla()).toMatchObject({ sin_leer: 2, responder_desde: null });
});

it("una reacción se guarda pero no pide respuesta ni abre las 24 horas", async () => {
  const x = await conectado();
  await x.entra({ ...entrante("x"), type: "reaction", reaction: { message_id: "wamid.z", emoji: "👍" } });
  expect(await x.charla()).toMatchObject({ sin_leer: 0, responder_desde: null, ultimo_cliente_en: null });
  expect((await x.entra({ ...entrante("x"), type: "reaction", reaction: { message_id: "wamid.z" } })).contestar).toHaveLength(0);
  expect(await x.mensajes()).toHaveLength(1);
});

it("quien no es del negocio no ve sus charlas", async () => {
  const x = await conectado(), y = await negocio();
  await x.entra(entrante("privado"));
  for (const t of ["conversacion", "mensaje", "canal"]) expect(await y.abrir((c) => c.q(`select 1 from ${t}`))).toHaveLength(0);
});
