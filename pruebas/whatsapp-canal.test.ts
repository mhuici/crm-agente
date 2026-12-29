import { expect, it } from "vitest";
import { crearContacto, etapas, moverContacto } from "@/lib/dominio/contactos";
import { tareas } from "@/lib/dominio/agenda";
import { conNegocio, type Ctx } from "@/lib/base";
import { descifrar } from "@/lib/cifrado";
import { canalActual, conectar, desconectar } from "@/lib/whatsapp/canal";
import { escribir } from "@/lib/whatsapp/enviar";
import { elegir, plantillas } from "@/lib/whatsapp/meta";
import { seguir } from "@/lib/whatsapp/seguimientos";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { GET } from "@/app/api/tareas/pendientes/route";
import { admin, negocio, persona } from "./base";
import { CLAVE, CUENTA, entrante, NUMERO } from "./meta-falsa.mjs";
import { conectado, conMeta, meta } from "./whatsapp";

conMeta();
const DATOS = { numeroId: NUMERO, cuentaId: CUENTA, clave: CLAVE };
const como = async (negocioId: string, rol: "duenio" | "equipo") => {
  const u = await persona();
  await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, $3)", [negocioId, u, rol]);
  return <T>(fn: (c: Ctx) => Promise<T>) => conNegocio(u, negocioId, fn);
};
const desarmar = (id: string) => admin.query("delete from canal where negocio_id = $1", [id]);

it("conecta después de comprobar con Meta, y guarda la clave cifrada", async () => {
  const x = await negocio();
  await conectar(x.abrir, { ...DATOS, numeroId: ` ${NUMERO} ` });
  expect(meta.pedidos.map((p) => `${p.metodo} ${p.ruta}`)).toEqual([`GET /${NUMERO}`, `GET /${CUENTA}/phone_numbers`, `POST /${CUENTA}/subscribed_apps`]);
  expect(meta.pedidos[0].buscar.appsecret_proof).toMatch(/^[0-9a-f]{64}$/);
  const { rows: [g] } = await admin.query("select * from canal where negocio_id = $1", [x.id]);
  expect(g).toMatchObject({ numero_id: NUMERO, cuenta_id: CUENTA, numero: "+54 9 11 5550-0000", activo: true });
  expect(JSON.stringify(g)).not.toContain(CLAVE);
  expect(descifrar(g.token_cifrado, x.id)).toBe(CLAVE);
  expect(() => descifrar(g.token_cifrado, "otro-negocio")).toThrow();
  // Volver a conectarlo cambia la clave; otro número pide desconectar primero.
  await conectar(x.abrir, DATOS);
  expect((await admin.query("select 1 from canal where negocio_id = $1", [x.id])).rowCount).toBe(1);
  await expect(conectar(x.abrir, { ...DATOS, numeroId: "77777" })).rejects.toThrow("primero desconectalo");
  // Otro negocio no puede quedarse con el mismo número.
  await expect(conectar((await negocio()).abrir, DATOS)).rejects.toThrow("ya está conectado");
  await desarmar(x.id);
});

it("explica qué está mal cuando Meta no acepta, sin guardar nada", async () => {
  const x = await negocio();
  const probar = (d: Partial<typeof DATOS & { pin: string }>) => expect(conectar(x.abrir, { ...DATOS, ...d })).rejects;
  await probar({ numeroId: "+54 11 5550" }).toThrow("No es el teléfono");
  await probar({ cuentaId: "" }).toThrow("id de la cuenta");
  await probar({ clave: "corta" }).toThrow("no parece completa");
  await probar({ clave: `${CLAVE} con espacios` }).toThrow("no parece completa");
  await probar({ pin: "12" }).toThrow("6 números");
  expect(meta.pedidos).toHaveLength(0);
  await probar({ clave: "otra-clave-que-no-sirve-mas" }).toThrow("venció");
  await probar({ numeroId: "99999999" }).toThrow("no encuentra ese número");
  await probar({ cuentaId: "88888888" }).toThrow("no encuentra esa cuenta");
  meta.responder = (p) => (p.ruta.endsWith("phone_numbers") ? { estado: 200, datos: { data: [{ id: "1" }] } } : undefined);
  await probar({}).toThrow("no es de esa cuenta");
  meta.responder = () => ({ estado: 400, datos: { error: { code: 100, message: "Invalid appsecret_proof provided in the API argument" } } });
  await probar({}).toThrow("otra app");
  meta.responder = () => "corta";
  await probar({}).toThrow("no contestó");
  expect(await x.abrir(canalActual)).toBeNull();
});

it("a un número sin registrar le pide un PIN y lo registra", async () => {
  const x = await negocio();
  meta.registrado = false;
  await expect(conectar(x.abrir, DATOS)).rejects.toThrow("Elegí un PIN");
  await conectar(x.abrir, { ...DATOS, pin: "123456" });
  expect(meta.pedidos.find((p) => p.ruta.endsWith("/register"))!.cuerpo).toEqual({ messaging_product: "whatsapp", pin: "123456" });
  await desarmar(x.id);
});

it("solo quien administra conecta y desconecta", async () => {
  const x = await conectado(), equipo = await como(x.id, "equipo"), duenio = await como(x.id, "duenio");
  await expect(conectar(equipo, DATOS)).rejects.toThrow("quien administra");
  await expect(equipo(desconectar)).rejects.toThrow("quien administra");
  expect(meta.pedidos).toHaveLength(0);
  // Aunque se saltee la pantalla, la base tampoco lo deja.
  await equipo((c) => c.q("delete from canal"));
  expect(await x.abrir(canalActual)).not.toBeNull();
  await x.entra(entrante("hola"));
  await duenio(desconectar);
  expect(await x.abrir(canalActual)).toBeNull();
  expect(await x.mensajes()).toHaveLength(1); // los chats quedan
  const { contacto_id } = await x.charla();
  await expect(x.abrir((c) => escribir(c, { contactoId: contacto_id, id: crypto.randomUUID(), texto: "hola" }))).rejects.toThrow("24 horas");
});

it("de las plantillas de Meta elige las que puede completar", async () => {
  const cuerpo = (text: string) => ({ type: "BODY", text });
  meta.plantillas = [
    { name: "a", status: "APPROVED", language: "en", category: "UTILITY", components: [cuerpo("Hi")] },
    { name: "a", status: "APPROVED", language: "es_AR", category: "UTILITY", components: [cuerpo("Hola {{1}}, ¿seguimos? {{1}}")] },
    { name: "b", status: "PENDING", language: "es", category: "UTILITY", components: [cuerpo("x")] },
    { name: "c", status: "APPROVED", language: "es", category: "UTILITY", components: [cuerpo("{{1}} {{2}}")] },
    { name: "d", status: "APPROVED", language: "es", category: "MARKETING", components: [{ type: "HEADER", format: "IMAGE" }, cuerpo("x")] },
    { name: "e", status: "APPROVED", language: "es", category: "MARKETING", components: [cuerpo("x"), { type: "BUTTONS", buttons: [{ url: "https://x.test/{{1}}" }] }] },
  ];
  const ps = await plantillas({ numero_id: NUMERO, cuenta_id: CUENTA, token: CLAVE });
  expect(ps.filter((p) => p.usable).map((p) => `${p.nombre} ${p.idioma}`)).toEqual(["a en", "a es_AR"]);
  expect(elegir(ps, "a")).toMatchObject({ idioma: "es_AR", dato: null, variables: 1 });
  expect(elegir(ps, "b")).toBeUndefined();
});

// Seguimientos
async function conSeguimiento(o: { accion?: "tarea" | "mensaje"; texto?: string; plantilla?: string; dias?: number } = {}) {
  const x = await conectado(), [e1, e2] = await x.abrir(etapas);
  await admin.query("delete from seguimiento where negocio_id = $1", [x.id]);
  await admin.query("insert into seguimiento (negocio_id, etapa_id, dias, accion, texto, plantilla) values ($1, $2, $3, $4, $5, $6)", [x.id, e2.id, o.dias ?? 3, o.accion ?? "tarea", o.texto ?? "Llamar a {nombre}", o.plantilla ?? null]);
  // Una zona donde ahora sean las 12, para que las pruebas no dependan de la hora a la que se corren.
  const h = 12 - new Date().getUTCHours();
  await admin.query("update negocio set zona = $2 where id = $1", [x.id, h === 0 ? "UTC" : `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h)}`]);
  const enEtapa = async (d: { nombre?: string; telefono?: string; dias?: number; acepta_mensajes?: boolean } = {}) => {
    const k = await x.abrir((c) => crearContacto(c, { nombre: d.nombre ?? "Ana Prueba", telefono: "telefono" in d ? d.telefono : "11 5555-0001", etapaId: e2.id, acepta_mensajes: d.acepta_mensajes }));
    await admin.query("update contacto set etapa_desde = now() - make_interval(days => $2) - interval '1 minute' where id = $1", [k.id, d.dias ?? 3]);
    return k.id;
  };
  return { ...x, e1, e2, enEtapa, tareas: () => x.abrir((c) => tareas(c)) };
}

it("crea la tarea una sola vez por paso por la etapa, aunque corran dos a la vez", async () => {
  const x = await conSeguimiento(), id = await x.enEtapa();
  await x.enEtapa({ nombre: "Todavía no", telefono: "11 5555-0002", dias: 2 });
  expect((await Promise.all([seguir(x.id), seguir(x.id), seguir(x.id)])).reduce((a, b) => a + b)).toBe(1);
  expect(await x.tareas()).toMatchObject([{ texto: "Llamar a Ana", origen: "seguimiento", contacto_id: id }]);
  expect(await seguir(x.id)).toBe(0);
  // Sale y vuelve a entrar: es otro paso por la etapa.
  await x.abrir((c) => moverContacto(c, id, x.e1.id)); await x.abrir((c) => moverContacto(c, id, x.e2.id));
  expect(await seguir(x.id)).toBe(0);
  await admin.query("update contacto set etapa_desde = now() - interval '3 days 1 second' where id = $1", [id]);
  expect(await seguir(x.id)).toBe(1);
  expect(await x.tareas()).toHaveLength(2);
});

it("un seguimiento apagado o de otro negocio no hace nada", async () => {
  const x = await conSeguimiento(), y = await conSeguimiento();
  await x.enEtapa(); await y.enEtapa();
  await admin.query("update seguimiento set activo = false where negocio_id = $1", [x.id]);
  expect([await seguir(x.id), await seguir(y.id)]).toEqual([0, 1]);
  expect([(await x.tareas()).length, (await y.tareas()).length]).toEqual([0, 1]);
});

const PLANTILLA = { name: "seguir", status: "APPROVED", language: "es_AR", category: "MARKETING", components: [{ type: "BODY", text: "Hola {{1}}, ¿pudiste verlo?" }] };

it("dentro de las 24 horas manda el texto; después, la plantilla", async () => {
  const x = await conSeguimiento({ accion: "mensaje", texto: "Hola {nombre}, ¿seguimos?", plantilla: "seguir" });
  meta.plantillas = [PLANTILLA];
  await x.enEtapa({ nombre: "Ana Uno", telefono: "11 5555-0001" }); await x.enEtapa({ nombre: "Beto Dos", telefono: "11 5555-0002" });
  await x.entra(entrante("hola", "5491155550001", 4 * 3600));
  await admin.query("update conversacion set responder_desde = null where negocio_id = $1", [x.id]);
  expect(await seguir(x.id)).toBe(2);
  expect(meta.mandados.map((m) => m.text?.body ?? `${m.to} ${m.template.name} ${m.template.components[0].parameters[0].text}`).sort()).toEqual(["+5491155550002 seguir Beto", "Hola Ana, ¿seguimos?"]);
  expect((await x.mensajes()).filter((m) => m.autor === "sistema").map((m) => [m.texto, m.estado]).sort()).toEqual([["Hola Ana, ¿seguimos?", "enviado"], ["Hola Beto, ¿pudiste verlo?", "enviado"]]);
  expect(await x.tareas()).toHaveLength(0);
  // Cuando contesta, es la misma charla y la sigue el agente.
  expect((await x.entra(entrante("sí", "5491155550002"))).contestar).toHaveLength(1);
});

it("lo que no se puede mandar queda como tarea, con el porqué", async () => {
  const porque = async (preparar: (x: Awaited<ReturnType<typeof conSeguimiento>>) => Promise<unknown>, plantilla?: string) => {
    meta.limpiar(); meta.plantillas = [PLANTILLA];
    const x = await conSeguimiento({ accion: "mensaje", texto: "Hola {nombre}", plantilla });
    await preparar(x);
    expect(await seguir(x.id)).toBe(1);
    const ts = await x.tareas();
    expect(ts).toHaveLength(1);
    expect(ts[0].texto).toContain('Escribirle: "Hola Ana"');
    return ts[0].texto;
  };
  expect(await porque((x) => x.enEtapa({ acepta_mensajes: false }), "seguir")).toContain("pidió no recibir");
  expect(await porque((x) => x.enEtapa())).toContain("no tiene una plantilla");
  expect(await porque((x) => x.enEtapa(), "otra")).toContain('"otra" no está aprobada');
  expect(await porque((x) => x.enEtapa({ telefono: undefined }), "seguir")).toContain("no tiene teléfono");
  expect(await porque(async (x) => { await x.enEtapa(); await x.abrir(desconectar); }, "seguir")).toContain("no hay un número");
  expect(await porque(async (x) => { await x.enEtapa(); await admin.query("update canal set token_cifrado = 'roto' where negocio_id = $1", [x.id]); }, "seguir")).toContain("Volvé a cargarla");
  expect(await porque(async (x) => { await x.enEtapa({ telefono: "11 5555-1234" }); await x.entra(entrante("hola", undefined, 4 * 3600)); await admin.query("update conversacion set atiende = 'persona', motivo_persona = 'Reclamo', responder_desde = null where negocio_id = $1", [x.id]); }, "seguir")).toContain("esperando a una persona");
  expect(await porque(async (x) => { await x.enEtapa(); meta.responder = (p) => (p.cuerpo?.type ? { estado: 400, datos: { error: { code: 131026 } } } : undefined); }, "seguir")).toContain("no tenga WhatsApp");
});

it("no manda de noche, ni en medio de una charla, ni con Meta caída", async () => {
  const x = await conSeguimiento({ accion: "mensaje", plantilla: "seguir" });
  meta.plantillas = [PLANTILLA];
  await x.enEtapa({ telefono: "11 5555-1234" });
  const h = 3 - new Date().getUTCHours(), { rows: [{ zona }] } = await admin.query("select zona from negocio where id = $1", [x.id]);
  await admin.query("update negocio set zona = $2 where id = $1", [x.id, h === 0 ? "UTC" : `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h) % 24}`.replace(/GMT\+(1[3-9]|2\d)$/, (_, n) => `GMT-${24 - Number(n)}`)]);
  expect(await seguir(x.id)).toBe(0);
  await admin.query("update negocio set zona = $2 where id = $1", [x.id, zona]);
  await x.entra(entrante("justo te escribo"));
  expect(await seguir(x.id)).toBe(0);
  await admin.query("update conversacion set responder_desde = null, ultimo_en = now() - interval '2 days', ultimo_cliente_en = now() - interval '2 days' where negocio_id = $1", [x.id]);
  meta.responder = (p) => (p.ruta.endsWith("message_templates") ? "corta" : undefined);
  expect(await seguir(x.id)).toBe(0);
  meta.responder = null;
  expect(await seguir(x.id)).toBe(1);
  expect(meta.mandados).toHaveLength(1);
});

// La tarea programada
it("la tarea programada pide la clave", async () => {
  const pedir = (a?: string) => GET(new Request("http://local/api/tareas/pendientes", { headers: a ? { authorization: a } : {} }));
  for (const a of [undefined, "Bearer ", "Bearer otra", "clave-del-reloj-de-prueba"]) expect((await pedir(a)).status).toBe(401);
  const clave = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  for (const a of [undefined, "Bearer undefined", "Bearer "]) expect((await pedir(a)).status).toBe(401);
  process.env.CRON_SECRET = clave;
  const r = await pedir(`Bearer ${clave}`);
  expect([r.status, Object.keys(await r.json())]).toEqual([200, ["contestadas", "sin_confirmar", "seguimientos", "senas_vencidas", "fallas"]]);
});

it("retoma lo que quedó colgado, y lo que falló demasiado lo pasa a una persona", async () => {
  await admin.query("update conversacion set responder_desde = null");
  const x = await conectado(), y = await conectado(), z = await conectado();
  for (const n of [x, y, z]) await n.entra(entrante("¿hola?", undefined, 120));
  const vieja = "responder_desde = now() - interval '2 minutes'";
  await admin.query(`update conversacion set ${vieja}, tomada_hasta = now() - interval '1 minute', intentos = 1 where negocio_id = $1`, [x.id]);
  await admin.query(`update conversacion set ${vieja}, intentos = 5 where negocio_id = $1`, [y.id]);
  await admin.query(`update conversacion set ${vieja}, tomada_hasta = now() + interval '1 minute' where negocio_id = $1`, [z.id]); // la está contestando otro
  const r = await ponerseAlDia({ pensar: async () => ({ tipo: "responder", texto: "Perdón la demora" }) });
  expect(r).toMatchObject({ contestadas: 2, fallas: 0 });
  expect((await x.mensajes()).map((m) => m.texto)).toEqual(["¿hola?", "Perdón la demora"]);
  expect(await y.charla()).toMatchObject({ atiende: "persona", motivo_persona: "El agente no pudo contestar. Lo intentó varias veces." });
  expect(await z.mensajes()).toHaveLength(1);
});

it("lo que quedó a medio mandar no se reenvía: lo ve una persona", async () => {
  const x = await conectado();
  await x.entra(entrante("hola"));
  const { id } = await x.charla();
  await admin.query("update conversacion set responder_desde = null where id = $1", [id]);
  await admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, estado, creado_en) values ($1, $2, 'agente', 'viejo', 'pendiente', now() - interval '11 minutes'), ($1, $2, 'agente', 'recién', 'pendiente', now())", [x.id, id]);
  expect((await ponerseAlDia()).sin_confirmar).toBe(1);
  expect((await ponerseAlDia()).sin_confirmar).toBe(0);
  expect(meta.mandados).toHaveLength(0);
  const ms = await x.mensajes();
  expect(ms.find((m) => m.texto === "viejo")!.error).toContain("No sabemos si salió");
  expect(ms.find((m) => m.texto === "recién")!.error).toBeNull();
  expect((await x.charla()).atiende).toBe("persona");
});
