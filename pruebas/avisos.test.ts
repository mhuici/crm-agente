import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as cuantas } from "@/app/n/[negocio]/chats/esperando/route";
import * as acciones from "@/app/avisos/acciones";
import { POST } from "@/app/api/whatsapp/route";
import { avisarPendientes, recordar } from "@/lib/avisos/avisar";
import { conNegocio, suelta } from "@/lib/base";
import { deLocal, dia } from "@/lib/fechas";
import { borrarContacto } from "@/lib/dominio/contactos";
import { atenderYo, devolver, marcarLeida } from "@/lib/whatsapp/chats";
import { escribir, pasarAPersona } from "@/lib/whatsapp/enviar";
import { procesar } from "@/lib/whatsapp/procesar";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { claveAvisos } from "../base/clave-avisos.mjs";
import { avisosFalsos } from "./avisos-falso.mjs";
import { admin, persona } from "./base";
import { aviso, entrante, firmar } from "./meta-falsa.mjs";
import { conectado, conMeta } from "./whatsapp";

const sesion = vi.hoisted(() => ({ id: "", despues: [] as Promise<unknown>[] }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (r: string) => { throw new Error(`va a ${r}`); }, notFound: () => { throw new Error("no está"); } }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { sesion.despues.push(fn()); } }));

conMeta();
let push: Awaited<ReturnType<typeof avisosFalsos>>;
const CLAVE = claveAvisos();
beforeAll(async () => { push = await avisosFalsos(); process.env.AVISOS_PRUEBA_URL = push.url; });
afterAll(() => push.cerrar());
beforeEach(async () => { process.env.AVISOS_CLAVE = CLAVE; push.limpiar(); sesion.id = ""; await admin.query("update conversacion set aviso = null, espera_desde = null"); });

type N = Awaited<ReturnType<typeof conectado>>;
type Aparato = ReturnType<typeof push.aparato>;
const como = async <T>(id: string, fn: () => Promise<T>) => { sesion.id = id; try { return await fn(); } finally { sesion.id = ""; } };
const prender = async (usuario: string, a: Aparato, ...ns: string[]) => expect(await como(usuario, () => acciones.guardarAvisos(a, ns))).toEqual({ ok: true, valor: undefined });
async function conAvisos(o: { agente?: boolean } = {}) { const x = await conectado(o), a = push.aparato(); await prender(x.usuario, a, x.id); return { ...x, a }; }
async function equipo(n: N) { const u = await persona(); await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [n.id, u]); return u; }
const filas = async (n: N) => (await admin.query("select usuario_id, direccion from suscripcion where negocio_id = $1 order by creada_en", [n.id])).rows;
const frenar = async (n: N, motivo = "Pide un descuento secreto") => n.sistema(async (c) => pasarAPersona(c, (await n.charla()).id, motivo));
const textos = (a?: Aparato) => push.vistos(a?.ruta).map((v) => v.texto);

describe("cuándo avisa", () => {
  it("cuando el agente frena: una vez, con el negocio y sin nada del cliente", async () => {
    const n = await conAvisos();
    await n.entra(entrante("Quiero un descuento, soy Mirta"));
    expect(await avisarPendientes()).toBe(0); // lo está atendiendo el agente
    await procesar(n.id, (await n.charla()).id, { pensar: async () => ({ tipo: "persona", motivo: "Pide un descuento", texto: "Ya te paso con alguien." }), tiempos: { junta: 0 } });
    expect((await Promise.all([avisarPendientes(), avisarPendientes(), avisarPendientes()])).reduce((a, b) => a + b)).toBe(1);
    expect(await avisarPendientes()).toBe(0);
    const { contacto_id } = await n.charla(), [{ nombre }] = (await admin.query("select nombre from negocio where id = $1", [n.id])).rows;
    expect(push.vistos()).toEqual([{ titulo: nombre, texto: "El agente frenó. Alguien espera que le conteste una persona.", ir: `/n/${n.id}/chats?contacto=${contacto_id}`, tema: contacto_id }]);
    const [{ cabeza, cuerpo }] = push.recibidos;
    expect(cabeza).toMatchObject({ "content-encoding": "aes128gcm", ttl: "14400", urgency: "high", topic: contacto_id.replaceAll("-", "") });
    expect(cabeza.topic!.length).toBe(32);
    expect(cuerpo.toString("latin1")).not.toMatch(/Negocio|espera/); // cifrado
    expect(JSON.stringify(push.vistos())).not.toMatch(/descuento|Mirta|Clienta|5555/);
    // Volver a frenar por otro motivo sin que nadie haya atendido no es novedad.
    await frenar(n, "Otro motivo"); expect(await avisarPendientes()).toBe(0);
  });

  it("llega solo desde el aviso de WhatsApp, y también si se manda dos veces", async () => {
    const n = await conAvisos({ agente: false });
    const cuerpo = JSON.stringify(aviso({ mensajes: [entrante("Hola, tengo una duda")], numero: n.numero }));
    const mandar = () => POST(new Request("http://local/api/whatsapp", { method: "POST", body: cuerpo, headers: { "x-hub-signature-256": firmar(cuerpo) } }));
    expect((await Promise.all([mandar(), mandar()])).map((r) => r.status)).toEqual([200, 200]);
    await mandar(); await Promise.all(sesion.despues);
    expect(textos()).toEqual(["Te escribieron. Alguien espera tu respuesta."]);
  });

  it("cuando vuelve a escribir en una charla que lleva una persona: por el primero sin leer, no por cada uno", async () => {
    const n = await conAvisos();
    await n.entra(entrante("Hola")); await n.abrir(async (c) => atenderYo(c, (await n.charla()).contacto_id)); await n.abrir(async (c) => marcarLeida(c, (await n.charla()).contacto_id));
    expect(await avisarPendientes()).toBe(0); // la tomó una persona: no hace falta avisarle a nadie
    for (const t of ["¿Estás?", "¿Hola?", "???"]) { await n.entra(entrante(t)); await avisarPendientes(); }
    expect(textos()).toHaveLength(1);
    await n.entra(entrante({ type: "reaction", reaction: { emoji: "👍", message_id: "x" } })); await avisarPendientes();
    expect(textos()).toHaveLength(1);
    await n.abrir(async (c) => marcarLeida(c, (await n.charla()).contacto_id));
    await n.entra(entrante("Bueno, vuelvo a preguntar")); await avisarPendientes();
    expect(textos()).toHaveLength(2);
  });

  it("si alguien la leyó antes de que salga, no avisa", async () => {
    const n = await conAvisos({ agente: false });
    await n.entra(entrante("Hola")); await n.abrir(async (c) => marcarLeida(c, (await n.charla()).contacto_id));
    expect(await avisarPendientes()).toBe(0);
  });

  it("lo que quedó pendiente de hace horas no sale de golpe al configurar la clave", async () => {
    const n = await conAvisos({ agente: false });
    delete process.env.AVISOS_CLAVE;
    await n.entra(entrante("Hola")); expect(await avisarPendientes()).toBe(0);
    await admin.query("update conversacion set aviso_en = now() - interval '2 hours' where negocio_id = $1", [n.id]);
    process.env.AVISOS_CLAVE = CLAVE;
    expect([await avisarPendientes(), (await n.charla()).aviso]).toEqual([0, null]);
  });
});

describe("el recordatorio", () => {
  const alas = (h: number) => deLocal(`${dia(new Date())}T${String(h).padStart(2, "0")}:30`);
  const esperando = (n: N, minutos: number) => admin.query("update conversacion set espera_desde = now() - make_interval(mins => $2), aviso = null where negocio_id = $1", [n.id, minutos]);

  it("junta todo en uno, una sola vez, de día", async () => {
    const n = await conAvisos({ agente: false });
    for (const t of ["5491155550001", "5491155550002", "5491155550003"]) await n.entra(entrante("Hola", t));
    await esperando(n, 20); expect(await recordar(alas(12))).toBe(0);
    await esperando(n, 40);
    for (const h of [3, 8, 21, 23]) expect(await recordar(alas(h)), `a las ${h}`).toBe(0);
    expect((await Promise.all([recordar(alas(12)), recordar(alas(12))])).sort()).toEqual([0, 1]);
    expect(push.vistos()).toMatchObject([{ texto: "3 personas esperan respuesta hace más de media hora.", ir: `/n/${n.id}/chats` }]);
    expect(await recordar(alas(12))).toBe(0);
    // Otra que empieza a esperar no agrega un recordatorio hasta que pase una hora del anterior.
    await n.entra(entrante("Hola", "5491155550004")); await admin.query("update conversacion set espera_desde = now() - interval '35 minutes' where negocio_id = $1 and wa_numero = '5491155550004'", [n.id]);
    expect(await recordar(alas(12))).toBe(0);
    await admin.query("update conversacion set recordada_en = recordada_en - interval '61 minutes', espera_desde = espera_desde - interval '61 minutes' where negocio_id = $1", [n.id]);
    expect(await recordar(alas(12))).toBe(1);
    expect(push.vistos().at(-1)).toMatchObject({ texto: "Alguien espera respuesta hace más de media hora." });
    expect(push.vistos().at(-1).ir).toContain("?contacto=");
  });

  it("no recuerda lo que alguien ya vio, contestó o volvió al agente, ni lo de hace días", async () => {
    const n = await conAvisos();
    await n.entra(entrante("Hola")); await frenar(n);
    const k = (await n.charla()).contacto_id, espera = async () => (await n.charla()).espera_desde !== null;
    expect(await espera()).toBe(true);
    await n.abrir((c) => marcarLeida(c, k)); expect(await espera()).toBe(true); // el agente frenó: leerla no alcanza
    await n.abrir((c) => escribir(c, { contactoId: k, id: crypto.randomUUID(), texto: "Hola, soy Sol" })); expect(await espera()).toBe(false);
    await n.entra(entrante("Gracias")); expect(await espera()).toBe(true);
    await n.abrir((c) => marcarLeida(c, k)); expect(await espera()).toBe(false);
    await frenar(n); await n.abrir((c) => devolver(c, k)); expect(await espera()).toBe(false);
    await frenar(n); await esperando(n, 3 * 24 * 60); expect(await recordar(alas(12))).toBe(0);
    await esperando(n, 40); expect(await recordar(alas(12))).toBe(1);
  });

  it("lo manda la tarea programada", async () => {
    const n = await conAvisos();
    await n.entra(entrante("Hola")); await frenar(n);
    expect((await ponerseAlDia()).fallas).toBe(0);
    expect(textos(n.a)).toEqual(["El agente frenó. Alguien espera que le conteste una persona."]); // lo que no se avisó en su momento sale ahora
    await esperando(n, 40);
    vi.useFakeTimers({ now: alas(12), toFake: ["Date"] });
    try { await ponerseAlDia(); } finally { vi.useRealTimers(); }
    expect(textos(n.a)).toHaveLength(2);
  });
});

describe("a quién le llega", () => {
  it("a cada uno, solo de los negocios que eligió y en los que está", async () => {
    const x = await conectado({ agente: false }), y = await conectado({ agente: false }), ana = await equipo(x), a = push.aparato(), b = push.aparato();
    await prender(ana, a, x.id, y.id); // de y no es
    await prender(y.usuario, b, y.id);
    expect(await como(ana, () => acciones.verAvisos(a.direccion))).toEqual([x.id]);
    await x.entra(entrante("Hola")); await y.entra(entrante("Hola")); await avisarPendientes();
    expect(push.vistos(a.ruta).map((v) => v.ir.split("/")[2])).toEqual([x.id]);
    expect(push.vistos(b.ruta).map((v) => v.ir.split("/")[2])).toEqual([y.id]);
    await prender(ana, a); // ninguno
    expect(await filas(x)).toEqual([]);
  });

  it("al sacar a alguien del negocio deja de recibir en el momento", async () => {
    const x = await conAvisos({ agente: false }), ana = await equipo(x), a = push.aparato();
    await prender(ana, a, x.id); expect(await filas(x)).toHaveLength(2);
    await x.abrir((c) => c.q("delete from miembro where usuario_id = $1", [ana]));
    expect((await filas(x)).map((f) => f.usuario_id)).toEqual([x.usuario]);
    await x.entra(entrante("Hola")); await avisarPendientes();
    expect([textos(a).length, textos(x.a).length]).toEqual([0, 1]);
    await prender(ana, a, x.id); expect(await filas(x)).toHaveLength(1); // no se puede volver a anotar
  });

  it("si en el mismo aparato entra otra cuenta y los prende, dejan de llegar los de la anterior", async () => {
    const x = await conectado({ agente: false }), y = await conectado({ agente: false }), a = push.aparato();
    await prender(x.usuario, a, x.id); await prender(y.usuario, a, y.id);
    expect([await filas(x), (await filas(y)).length]).toEqual([[], 1]);
    expect(await como(x.usuario, () => acciones.verAvisos(a.direccion))).toEqual([]);
  });

  it("borra el aparato que ya no existe, y una falla del servicio no", async () => {
    const x = await conAvisos({ agente: false }), [b, c, d, e] = [1, 2, 3, 4].map(() => push.aparato());
    for (const z of [b, c, d, e]) await prender(x.usuario, z, x.id);
    push.estados = { [b.ruta]: 410, [c.ruta]: 404, [d.ruta]: 503, [e.ruta]: 403 };
    await x.entra(entrante("Hola"));
    expect(await avisarPendientes()).toBe(1);
    expect((await filas(x)).map((f) => f.direccion).sort()).toEqual([x.a, d, e].map((z) => z.direccion).sort());
    expect(push.recibidos.filter((r) => r.ruta === d.ruta)).toHaveLength(2); // el que estaba caído se prueba una vez más
    expect(push.recibidos.filter((r) => r.ruta === e.ruta)).toHaveLength(1);
  });

  it("que se caiga el servicio de avisos no rompe la atención", async () => {
    const x = await conAvisos({ agente: false });
    push.estados[x.a.ruta] = 0;
    await x.entra(entrante("Hola"));
    expect(await avisarPendientes()).toBe(0);
    expect(await x.mensajes()).toHaveLength(1);
    vi.stubEnv("DATABASE_URL", "postgres://nadie:x@127.0.0.1:1/x");
    try { expect(await avisarPendientes()).toBe(0); } finally { vi.unstubAllEnvs(); }
  });

  it("no pasa de diez aparatos por persona", async () => {
    const x = await conectado();
    for (let i = 0; i < 12; i++) await prender(x.usuario, push.aparato(), x.id);
    expect(await filas(x)).toHaveLength(10);
  });

  it("borrar a un contacto con avisos pendientes no deja nada", async () => {
    const x = await conAvisos({ agente: false });
    await x.entra(entrante("Hola"));
    await x.abrir(async (c) => borrarContacto(c, (await x.charla()).contacto_id));
    expect(await avisarPendientes()).toBe(0);
  });
});

describe("permisos", () => {
  it("cada uno ve y borra solo lo suyo, y nadie se anota por afuera", async () => {
    const x = await conAvisos(), ana = await equipo(x);
    expect(await conNegocio(ana, x.id, (c) => c.q("select * from suscripcion"))).toEqual([]);
    expect(await conNegocio(ana, x.id, (c) => c.q("delete from suscripcion returning id"))).toEqual([]);
    expect(await x.abrir((c) => c.q("select 1 from suscripcion"))).toHaveLength(1);
    for (const sql of ["insert into suscripcion (negocio_id, usuario_id, direccion, clave, secreto) values ($1, $2, 'https://malo.test', 'x', 'x')", "update suscripcion set direccion = 'https://malo.test' where negocio_id = $1 and usuario_id = $2"])
      await expect(conNegocio(ana, x.id, (c) => c.q(sql, [x.id, x.usuario]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    expect(await suelta("select * from suscripcion")).toEqual([]);
  });

  it("sin sesión no se puede nada, y no acepta direcciones ni claves raras", async () => {
    const a = push.aparato(), x = await conectado();
    await expect(acciones.verAvisos(a.direccion)).rejects.toThrow("va a /entrar");
    for (const f of [() => acciones.guardarAvisos(a, [x.id]), () => acciones.probar(a.direccion)]) expect(await f()).toMatchObject({ ok: false, error: expect.stringContaining("Se cerró tu sesión") });
    await como(x.usuario, async () => {
      for (const malo of [{ ...a, direccion: "http://127.0.0.1:5432/" }, { ...a, direccion: "https://malo.test/x" }, { ...a, clave: "x" }, null, "x", {}]) expect(await acciones.guardarAvisos(malo as never, [x.id]), JSON.stringify(malo)).toMatchObject({ ok: false });
      expect(await acciones.guardarAvisos(a, ["x", null, "' or 1=1", x.id] as never)).toMatchObject({ ok: true });
      expect(await acciones.guardarAvisos(a, "x" as never)).toMatchObject({ ok: true });
    });
    expect(await filas(x)).toEqual([]);
  });

  it("el de prueba va solo al aparato propio", async () => {
    const x = await conAvisos(), ana = await equipo(x);
    expect(await como(ana, () => acciones.probar(x.a.direccion))).toMatchObject({ ok: false, error: "Los avisos no están prendidos en este aparato." });
    expect(await como(x.usuario, () => acciones.probar(x.a.direccion))).toEqual({ ok: true, valor: undefined });
    expect(push.vistos()).toMatchObject([{ titulo: "Aviso de prueba", ir: "/avisos" }]);
    push.estados[x.a.ruta] = 410;
    expect(await como(x.usuario, () => acciones.probar(x.a.direccion))).toMatchObject({ ok: false, error: expect.stringContaining("volvé a prenderlos") });
    expect(await filas(x)).toEqual([]);
  });

  it("el número de la solapa lo ve solo quien está en el negocio", async () => {
    const x = await conectado({ agente: false }), pedir = async (u: string) => { const r = await como(u, () => cuantas(new Request("http://x"), { params: Promise.resolve({ negocio: x.id }) })); return [r.status, await r.json()]; };
    await x.entra(entrante("Hola", "5491155550001")); await x.entra(entrante("Hola", "5491155550002"));
    expect(await pedir(x.usuario)).toEqual([200, { esperan: 2 }]);
    expect(await pedir(await equipo(x))).toEqual([200, { esperan: 2 }]);
    expect((await pedir(await persona()))[0]).toBe(404);
    expect((await pedir(""))[0]).toBe(401);
    await admin.query("update negocio set agente_activo = true where id = $1", [x.id]); // ahora las lleva el agente
    expect(await pedir(x.usuario)).toEqual([200, { esperan: 0 }]);
  });
});
