import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { ErrorNegocio } from "@/lib/errores";
import type { Decision } from "@/lib/ia/atencion";
import { atenderYo, charlas, devolver, marcarLeida, verCharla } from "@/lib/whatsapp/chats";
import { despachar, escribir, escribirPlantilla, guardarSaliente } from "@/lib/whatsapp/enviar";
import { procesar, type Opciones } from "@/lib/whatsapp/procesar";
import { admin, negocio, persona } from "./base";
import { entrante, metaFalsa } from "./meta-falsa.mjs";
import { conectado, conMeta, meta } from "./whatsapp";

conMeta();
const rapido = { junta: 0, juntaMax: 0, reintentos: [10, 10, 10, 10] };
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Un agente que contesta lo que se le diga. */
const agente = (...d: (Decision | (() => Promise<Decision> | Decision) | Error)[]) => vi.fn(async () => { const x = d.length > 1 ? d.shift()! : d[0]; if (x instanceof Error) throw x; return typeof x === "function" ? x() : x; });
const di = (texto: string): Decision => ({ tipo: "responder", texto });
type Negocio = Awaited<ReturnType<typeof conectado>>;
async function conMensaje(texto = "hola") { const x = await conectado(); const { contestar: [{ conversacionId }] } = await x.entra(entrante(texto)); return { ...x, conversacionId }; }
const correr = (x: Negocio & { conversacionId: string }, pensar: Opciones["pensar"], tiempos = {}) => procesar(x.id, x.conversacionId, { pensar, tiempos: { ...rapido, ...tiempos } });

it("contesta, muestra que está escribiendo y deja la charla libre", async () => {
  const x = await conMensaje(), pensar = agente(di("  ¡Hola! ¿En qué te ayudo?  "));
  expect(await correr(x, pensar)).toBe("contestada");
  expect(pensar).toHaveBeenCalledWith(x.id, x.conversacionId);
  const [escribiendo, mensaje] = meta.pedidos;
  expect(escribiendo.cuerpo).toMatchObject({ status: "read", typing_indicator: { type: "text" } });
  const [, m] = await x.mensajes();
  expect(mensaje).toMatchObject({ metodo: "POST", ruta: `/${x.numero}/messages`, cuerpo: { messaging_product: "whatsapp", to: "+5491155551234", type: "text", text: { body: "¡Hola! ¿En qué te ayudo?" }, biz_opaque_callback_data: m.id } });
  expect(m).toMatchObject({ autor: "agente", estado: "enviado", externo_id: expect.stringContaining("wamid.falso") });
  expect(await x.charla()).toMatchObject({ responder_desde: null, tomada_hasta: null, intentos: 0, atiende: "agente" });
  expect(await correr(x, pensar)).toBe("nada");
  expect(pensar).toHaveBeenCalledTimes(1);
});

it("cinco procesos a la vez contestan una sola vez", async () => {
  const x = await conMensaje(), pensar = agente(async () => { await espera(80); return di("una"); });
  const r = await Promise.all([1, 2, 3, 4, 5].map(() => correr(x, pensar)));
  expect(r.sort()).toEqual(["contestada", "nada", "nada", "nada", "nada"]);
  expect(meta.mandados).toHaveLength(1);
});

it("junta los mensajes seguidos antes de pensar", async () => {
  const x = await conMensaje("hola"), pensar = agente(di("todo junto"));
  const p = correr(x, pensar, { junta: 400, juntaMax: 2000 });
  await espera(200); const r = await x.entra(entrante("¿tienen turno?"));
  await Promise.all([p, procesar(x.id, r.contestar[0].conversacionId, { pensar, tiempos: { ...rapido, junta: 400, juntaMax: 2000 } })]);
  expect(pensar).toHaveBeenCalledTimes(1);
  expect(meta.mandados).toHaveLength(1);
});

it("si entra otro mensaje mientras piensa, piensa de nuevo y manda solo la última respuesta", async () => {
  const x = await conMensaje();
  // Llega con una hora anterior: WhatsApp no asegura el orden.
  const pensar = agente(async () => { await x.entra(entrante("mejor el jueves", undefined, 300)); return di("vieja"); }, di("nueva"));
  expect(await correr(x, pensar)).toBe("contestada");
  expect(meta.mandados.map((m) => m.text.body)).toEqual(["nueva"]);
  expect((await x.charla()).responder_desde).toBeNull();
});

it("con alguien que no para de escribir igual termina contestando todo", async () => {
  const x = await conMensaje();
  let n = 0;
  const pensar = agente(async () => { if (++n <= 5) await x.entra(entrante(`otro ${n}`)); return di(`r${n}`); });
  expect(await correr(x, pensar)).toBe("contestada");
  expect(meta.mandados.map((m) => m.text.body)).toEqual(["r4", "r6"]);
  expect((await x.charla()).responder_desde).toBeNull();
});

it("si una persona toma la charla mientras piensa, no manda", async () => {
  const x = await conMensaje(), { contacto_id } = await x.charla();
  expect(await correr(x, agente(async () => { await x.abrir((c) => atenderYo(c, contacto_id)); return di("tarde"); }))).toBe("nada");
  expect(meta.mandados).toHaveLength(0);
  expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: null, responder_desde: null, tomada_hasta: null });
});

it("si se apaga el agente o la persona pide BAJA mientras piensa, no manda", async () => {
  const x = await conMensaje();
  expect(await correr(x, agente(async () => { await admin.query("update negocio set agente_activo = false where id = $1", [x.id]); return di("x"); }))).toBe("nada");
  const y = await conMensaje();
  expect(await correr(y, agente(async () => { await y.entra(entrante("BAJA")); return di("x"); }))).toBe("nada");
  expect(meta.mandados).toHaveLength(0);
});

it("si se le vence la reserva y la toma otro, el primero no manda", async () => {
  const x = await conMensaje();
  const lento = agente(async () => { await admin.query("update conversacion set tomada_hasta = now() - interval '1 second' where id = $1", [x.conversacionId]); expect(await correr(x, agente(di("la buena")))).toBe("contestada"); return di("la vieja"); });
  expect(await correr(x, lento)).toBe("nada");
  expect(meta.mandados.map((m) => m.text.body)).toEqual(["la buena"]);
});

it("cuando el agente frena manda lo que dijo y deja el motivo", async () => {
  const x = await conMensaje();
  expect(await correr(x, agente({ tipo: "persona", motivo: "Pide un descuento", texto: "Lo consulto y te digo." }))).toBe("persona");
  expect(meta.mandados.map((m) => m.text.body)).toEqual(["Lo consulto y te digo."]);
  expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: "Pide un descuento", responder_desde: null });
  const y = await conMensaje();
  await correr(y, agente({ tipo: "persona", motivo: "No sabe" }));
  expect(await y.mensajes()).toHaveLength(1);
});

it("reintenta si falla y a la quinta la pasa a una persona", async () => {
  const x = await conMensaje();
  expect(await correr(x, agente(new Error("se cortó"), new ErrorNegocio("ia_caida", "La IA no contesta."), di("al fin")))).toBe("contestada");
  expect((await x.charla()).intentos).toBe(0);
  const y = await conMensaje(), pensar = agente(new ErrorNegocio("ia_caida", "La IA no contesta."));
  expect(await correr(y, pensar)).toBe("persona");
  expect(pensar).toHaveBeenCalledTimes(5);
  expect(await y.charla()).toMatchObject({ atiende: "persona", motivo_persona: "El agente no pudo contestar. La IA no contesta.", responder_desde: null });
  expect(meta.mandados).toHaveLength(1);
});

it("sin clave de IA no insiste", async () => {
  const x = await conMensaje(), pensar = agente(new ErrorNegocio("ia_sin_clave", "Falta la clave de la IA."));
  expect(await correr(x, pensar)).toBe("persona");
  expect(pensar).toHaveBeenCalledTimes(1);
});

it("si no le alcanza el tiempo, deja la charla para la próxima", async () => {
  const x = await conMensaje();
  expect(await correr(x, agente(new Error("x")), { reintentos: [60_000], limite: 1000 })).toBe("despues");
  const v = await x.charla();
  expect(v).toMatchObject({ atiende: "agente", intentos: 1 });
  expect(v.responder_desde).not.toBeNull();
  expect(v.tomada_hasta.getTime()).toBeGreaterThan(Date.now() + 50_000);
});

it("si pasaron las 24 horas no gasta en pensar", async () => {
  const x = await conMensaje(), pensar = agente(di("x"));
  await admin.query("update conversacion set ultimo_cliente_en = now() - interval '25 hours' where id = $1", [x.conversacionId]);
  expect(await correr(x, pensar)).toBe("persona");
  expect(pensar).not.toHaveBeenCalled();
  expect((await x.charla()).motivo_persona).toContain("24 horas");
});

it("si WhatsApp está frenado reintenta; si rechaza el mensaje, lo ve una persona", async () => {
  const x = await conMensaje();
  let n = 0;
  meta.responder = (p) => (p.cuerpo.type && ++n === 1 ? { estado: 429, datos: { error: { code: 130429, message: "Rate limit hit" } } } : undefined);
  expect(await correr(x, agente(di("llega")))).toBe("contestada");
  expect((await x.mensajes())[1].estado).toBe("enviado");
  const y = await conMensaje();
  meta.responder = (p) => (p.cuerpo.type ? { estado: 400, datos: { error: { code: 131026, message: "Message undeliverable" } } } : undefined);
  expect(await correr(y, agente(di("no llega")))).toBe("persona");
  expect((await y.mensajes())[1]).toMatchObject({ estado: "fallido", error: "No se pudo entregar. Puede que ese número no tenga WhatsApp." });
  expect(await y.charla()).toMatchObject({ atiende: "persona", motivo_persona: expect.stringContaining("El último mensaje automático no salió.") });
});

it("si no se sabe si salió, no lo manda dos veces, y el aviso de Meta lo aclara", async () => {
  for (const que of ["corta" as const, { estado: 500, datos: { error: { code: 1, message: "unknown" } } }, { estado: 200, datos: {} }]) {
    const x = await conMensaje();
    meta.limpiar(); meta.responder = (p) => (p.cuerpo.type ? que : undefined);
    expect(await correr(x, agente(di("quizás")))).toBe("persona");
    expect(meta.mandados).toHaveLength(1);
    const m = (await x.mensajes())[1];
    expect(m).toMatchObject({ estado: "pendiente", error: "WhatsApp no confirmó si salió. Puede haber llegado.", externo_id: null });
    await x.estados({ id: "wamid.real", status: "delivered", biz_opaque_callback_data: m.id });
    expect((await x.mensajes())[1]).toMatchObject({ estado: "entregado", error: null, externo_id: "wamid.real" });
    await admin.query("update mensaje set externo_id = null where id = $1", [m.id]);
  }
});

it("el aviso de entregado que llega antes que la respuesta no se pisa", async () => {
  const x = await conMensaje();
  meta.responder = async (p) => { if (!p.cuerpo.type) return; await x.estados({ id: "wamid.rapido", status: "delivered", biz_opaque_callback_data: p.cuerpo.biz_opaque_callback_data }); return { estado: 200, datos: { messages: [{ id: "wamid.rapido" }] } }; };
  await correr(x, agente(di("hola")));
  expect((await x.mensajes())[1]).toMatchObject({ estado: "entregado", externo_id: "wamid.rapido" });
});

it("si no hay conexión con Meta avisa que no salió", async () => {
  const x = await conMensaje(), antes = process.env.WHATSAPP_API_URL;
  const cerrada = await metaFalsa(); await cerrada.cerrar(); process.env.WHATSAPP_API_URL = cerrada.url;
  try {
    const id = (await x.abrir((c) => guardarSaliente(c, { conversacionId: x.conversacionId, autor: "persona", texto: "hola" })))!;
    expect(await despachar(x.id, id)).toEqual({ estado: "fallido", error: "No pudimos conectarnos con WhatsApp. Probá de nuevo en un rato." });
  } finally { process.env.WHATSAPP_API_URL = antes; }
}, 20_000);

it("a quien esconde su número le escribe por su usuario", async () => {
  const x = await conectado();
  const { contestar: [{ conversacionId }] } = await x.entra({ ...entrante("hola"), from: undefined, from_user_id: "AR.oculta" });
  await correr({ ...x, conversacionId }, agente(di("hola")));
  expect(meta.mandados[0].recipient).toBe("AR.oculta");
  expect(meta.mandados[0].to).toBeUndefined();
});

it("escribir como persona frena al agente y no se duplica si el pedido llega dos veces", async () => {
  const x = await conMensaje(), { contacto_id } = await x.charla(), id = randomUUID();
  const equipo = await persona();
  await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [x.id, equipo]);
  const { conNegocio } = await import("@/lib/base");
  const mandar = () => conNegocio(equipo, x.id, (c) => escribir(c, { contactoId: contacto_id, id, texto: " Hola, soy del equipo " }));
  const r = await Promise.all([mandar(), mandar()]);
  expect(r.filter(Boolean)).toEqual([id]);
  await despachar(x.id, id);
  expect(meta.mandados.map((m) => m.text.body)).toEqual(["Hola, soy del equipo"]);
  expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: null, responder_desde: null });
  expect((await x.mensajes())[1]).toMatchObject({ autor: "persona", usuario_id: equipo });
  await expect(despachar(x.id, id)).rejects.toThrow("ya no está"); // ya salió: no sale de nuevo
  expect(meta.mandados).toHaveLength(1);
  expect((await x.mensajes())[1]).toMatchObject({ estado: "enviado", error: null });
});

it("no deja escribir vacío, muy largo, fuera de las 24 horas ni a contactos de otro negocio", async () => {
  const x = await conMensaje(), y = await negocio(), { contacto_id } = await x.charla();
  const mandar = (texto: string, abrir = x.abrir) => abrir((c) => escribir(c, { contactoId: contacto_id, id: randomUUID(), texto }));
  await expect(mandar("  ")).rejects.toThrow("Escribí un mensaje");
  await expect(mandar("a".repeat(4097))).rejects.toThrow("muy largo");
  await expect(mandar("hola", y.abrir)).rejects.toThrow("no existe");
  await admin.query("update conversacion set ultimo_cliente_en = now() - interval '24 hours 1 minute' where id = $1", [x.conversacionId]);
  await expect(mandar("hola")).rejects.toThrow("24 horas");
  expect(await x.mensajes()).toHaveLength(1);
});

it("fuera de las 24 horas manda una plantilla con el nombre", async () => {
  const x = await conMensaje(), { contacto_id } = await x.charla();
  const plantilla = { nombre: "aviso", idioma: "es_AR", texto: "Hola {{nombre}}, tenemos novedades.", categoria: "UTILITY", dato: "nombre", variables: 1, usable: true };
  const r = await x.abrir((c) => escribirPlantilla(c, { contactoId: contacto_id, id: randomUUID(), plantilla }));
  await despachar(x.id, r.mensajeId!, { plantilla, nombre: r.nombre });
  expect(meta.mandados[0]).toMatchObject({ type: "template", template: { name: "aviso", language: { code: "es_AR" }, components: [{ type: "body", parameters: [{ type: "text", text: "Clienta", parameter_name: "nombre" }] }] } });
  expect((await x.mensajes())[1]).toMatchObject({ tipo: "plantilla", texto: "Hola Clienta, tenemos novedades." });
  await x.entra(entrante("BAJA"));
  await expect(x.abrir((c) => escribirPlantilla(c, { contactoId: contacto_id, id: randomUUID(), plantilla: { ...plantilla, categoria: "MARKETING" } }))).rejects.toThrow("no recibir más mensajes");
});

it("devolver al agente contesta lo que quedó sin responder", async () => {
  const x = await conMensaje(), { contacto_id } = await x.charla();
  await x.abrir((c) => atenderYo(c, contacto_id));
  expect(await x.abrir((c) => devolver(c, contacto_id))).toEqual({ conversacionId: x.conversacionId, contestar: true });
  await correr(x, agente(di("acá estoy")));
  await x.abrir((c) => atenderYo(c, contacto_id));
  expect((await x.abrir((c) => devolver(c, contacto_id))).contestar).toBe(false); // lo último lo dijo el agente
  const y = await negocio();
  await expect(y.abrir((c) => devolver(c, contacto_id))).rejects.toThrow("no existe");
  await expect(y.abrir((c) => atenderYo(c, contacto_id))).rejects.toThrow("no existe");
});

it("la lista pone primero lo que espera a una persona, y abrir una charla la marca leída", async () => {
  const x = await conMensaje("la primera");
  await correr(x, agente({ tipo: "persona", motivo: "Reclamo" }));
  await x.entra(entrante("la segunda", "5491155550002"));
  const [a, b] = await x.abrir(charlas);
  expect([a.motivo_persona, a.sin_leer, a.texto, b.texto]).toEqual(["Reclamo", 1, "la primera", "la segunda"]);
  await x.abrir((c) => marcarLeida(c, a.contacto_id));
  const v = (await x.abrir((c) => verCharla(c, a.contacto_id)))!;
  expect([v.sin_leer, v.abierta, v.mensajes.length]).toEqual([0, true, 1]);
  const y = await negocio();
  expect(await y.abrir((c) => verCharla(c, a.contacto_id))).toBeNull();
  expect(await y.abrir(charlas)).toHaveLength(0);
});
