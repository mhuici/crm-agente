import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { claveAvisos } from "../base/clave-avisos.mjs";
import { avisosFalsos } from "./avisos-falso.mjs";
import { conMercadoPago } from "./cobros";
import { CLAVE, CUENTA, NUMERO } from "./meta-falsa.mjs";
import { FIRMA, TOKEN } from "./mp-falso.mjs";
import { foto, mundo, type Mundo } from "./roto-mundo";
import { conMeta, meta } from "./whatsapp";

/**
 * Quién puede qué, acción por acción. Se llaman las de verdad con la sesión de cada uno, que es lo que alcanza cualquiera que sepa armar
 * el pedido, y se mira la base entera antes y después. Una acción nueva que no esté en el cuadro hace fallar la primera prueba.
 */
const sesion = vi.hoisted(() => ({ id: "" }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (r: string) => { throw new Error(`va a ${r}`); }, notFound: () => { throw new Error("no está"); } }));
vi.mock("next/server", () => ({ after: () => {} }));
conMeta();
conMercadoPago();
let push: Awaited<ReturnType<typeof avisosFalsos>>;
beforeAll(async () => { push = await avisosFalsos(); process.env.AVISOS_PRUEBA_URL = push.url; process.env.AVISOS_CLAVE = claveAvisos(); process.env.BETTER_AUTH_URL = "http://localhost:3410"; });
afterAll(() => push.cerrar());
beforeEach(() => { sesion.id = ""; vi.spyOn(console, "error").mockImplementation(() => {}); });

type Modulo = Record<string, (...a: never[]) => Promise<unknown>>;
const acciones = import.meta.glob<Modulo>("../src/app/**/acciones.ts", { eager: true });
const rutas = import.meta.glob<Modulo>("../src/app/n/**/route.ts", { eager: true });
const corto = (r: string) => r.replace("../src/app/", "").replace("n/[negocio]/", "").replace(/\/(acciones|route)\.ts$/, "");

const form = (d: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(d)) f.set(k, v); return f; };
const aca = () => new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10);

/** "todos" son los del negocio. Los ids salen de `m`: en la prueba de ids ajenos es otro negocio que el abierto. */
type Fila = { quien: "todos" | "administra" | "implementa"; llama: (f: (...a: never[]) => Promise<unknown>, id: string, m: Mundo) => Promise<unknown>; /** No usa ningún id de adentro del negocio. */ sinIds?: true; /** No cambia nada aunque salga bien. */ mira?: true };
const f = (quien: Fila["quien"], args: (m: Mundo) => unknown[], o: Partial<Fila> = {}): Fila => ({ quien, llama: (fn, id, m) => (fn as (...a: unknown[]) => Promise<unknown>)(id, ...args(m)), ...o });
const CUADRO: Record<string, Fila> = {
  "ajustes guardarNegocio": f("administra", () => [form({ nombre: "Otro", rubro: "x" })], { sinIds: true }),
  "ajustes guardarAbono": f("implementa", () => [form({ monto: "5" })], { sinIds: true }),
  "ajustes crearInvitacion": f("administra", () => ["equipo"], { sinIds: true }),
  "ajustes sacarMiembro": f("administra", (m) => [m.equipo]),
  "ajustes/agenda guardarServicioAccion": f("administra", (m) => [m.servicio, form({ nombre: "Otro", duracion: "30", precio: "1", sena: "", detalle: "" })]),
  "ajustes/agenda guardarRecursoAccion": f("administra", (m) => [m.recurso, form({ nombre: "Otra" })]),
  "ajustes/agenda pausarAccion": f("administra", (m) => ["servicio", m.servicio, false]),
  "ajustes/agenda guardarSemana": f("administra", (m) => [m.recurso, [{ dia: 1, desde: "10:00", hasta: "12:00" }]]),
  "ajustes/agenda bloquear": f("administra", (m) => [form({ desde: aca(), entero: "si", recurso: m.recurso })]),
  "ajustes/agenda desbloquear": f("administra", (m) => [m.bloqueo]),
  "ajustes/agenda guardarRitmoAccion": f("administra", () => [form({ paso: "20", anticipacion: "0" })], { sinIds: true }),
  "ajustes/agente prender": f("administra", () => [true, form({ entiendo: "si" })], { sinIds: true }),
  "ajustes/agente guardarInfo": f("administra", () => [form({ info: "Calle 1" })], { sinIds: true }),
  "ajustes/agente guardarTope": f("administra", () => [form({ tope: "5" })], { sinIds: true }),
  "ajustes/agente ensenar": f("administra", (m) => [{ id: m.saber }, form({ pregunta: "¿Hay wifi?", respuesta: "Sí" })]),
  "ajustes/agente noHaceFalta": f("administra", (m) => [m.duda]),
  "ajustes/agente usarSaber": f("administra", (m) => [m.saber, false]),
  "ajustes/agente olvidar": f("administra", (m) => [m.saber]),
  "ajustes/agente tomarExamen": f("administra", () => [], { sinIds: true }),
  "ajustes/agente probarAgente": f("administra", () => [{ mensajes: [{ de: "cliente", texto: "Quiero hablar con una persona" }], turnos: [] }], { sinIds: true, mira: true }),
  "ajustes/cobros conectarCuenta": f("administra", () => [form({ token: TOKEN, firma: FIRMA })], { sinIds: true }),
  "ajustes/cobros desconectarCuenta": f("administra", () => [], { sinIds: true }),
  "ajustes/cobros cambiarEspera": f("administra", () => [form({ minutos: "30" })], { sinIds: true }),
  "ajustes/embudo agregarEtapa": f("administra", (m) => [form({ nombre: "Nueva", tipo: "abierta", despues: m.etapa })]),
  "ajustes/embudo guardarEtapa": f("administra", (m) => [m.etapa, form({ nombre: "Otra", tipo: "abierta" })]),
  "ajustes/embudo correr": f("administra", (m) => [m.etapa, 1]),
  "ajustes/embudo quitarEtapa": f("administra", (m) => [m.etapa, form({ pasarA: m.otra })]),
  "ajustes/embudo agregarCampo": f("administra", () => [form({ nombre: "Nuevo" })], { sinIds: true }),
  "ajustes/embudo guardarCampo": f("administra", (m) => [m.campo, form({ nombre: "Otro" })]),
  "ajustes/embudo quitarCampo": f("administra", (m) => [m.campo]),
  "ajustes/embudo guardarRegla": f("administra", (m) => [m.regla, form({ etapa: m.etapa, dias: "3", accion: "tarea", texto: "x", activo: "si" })]),
  "ajustes/embudo quitarRegla": f("administra", (m) => [m.regla]),
  "ajustes/whatsapp conectarNumero": f("administra", () => [form({ numero_id: NUMERO, cuenta_id: CUENTA, clave: CLAVE })], { sinIds: true }),
  "ajustes/whatsapp desconectarNumero": f("administra", () => [], { sinIds: true }),
  "agenda buscar": f("todos", () => ["Secreta"], { sinIds: true, mira: true }),
  "agenda horariosLibres": f("todos", (m) => [{ servicioId: m.servicio, dia: aca(), recursoId: m.recurso }], { mira: true }),
  "agenda sacarTurno": f("todos", (m) => [form({ servicio: m.servicio, contacto: m.contacto, dia: aca(), hora: "10:00", igual: "si" })]),
  "agenda moverTurno": f("todos", (m) => [m.turno, form({ dia: aca(), hora: "12:00", igual: "si" })]),
  "agenda marcarTurno": f("todos", (m) => [m.turno, "cancelado", { estado: "reservado" }]),
  "agenda cobradaAMano": f("todos", (m) => [m.turno]),
  "agenda agregarTarea": f("todos", (m) => [form({ texto: "Algo", vence: `${aca()}T10:00`, contacto: m.contacto })]),
  "agenda marcarHecha": f("todos", (m) => [m.tarea, true]),
  "chats mandar": f("todos", (m) => [m.contacto, randomUUID(), "Hola"]),
  "chats verPlantillas": f("todos", () => [], { sinIds: true, mira: true }),
  "chats mandarPlantilla": f("todos", (m) => [m.contacto, randomUUID(), { nombre: "hola", idioma: "es_AR" }]),
  "chats atender": f("todos", (m) => [m.contacto]),
  "chats devolverAlAgente": f("todos", (m) => [m.contacto]),
  "chats leida": f("todos", (m) => [m.contacto]),
  "chats guardarRapida": f("administra", (m) => [m.rapida, form({ titulo: "Otro", texto: "Otro" })]),
  "chats borrarRapida": f("administra", (m) => [m.rapida]),
  "contactos crear": f("todos", (m) => [form({ nombre: "Nueva", etapa: m.etapa, [`dato:${m.campo}`]: "x" })]),
  "contactos guardar": f("todos", (m) => [m.contacto, form({ nombre: "Cambiada" })]),
  "contactos agregarNota": f("todos", (m) => [m.contacto, form({ texto: "Nota" })]),
  "contactos agregarTarea": f("todos", (m) => [m.contacto, form({ texto: "Tarea", vence: `${aca()}T10:00` })]),
  "contactos tildarTarea": f("todos", (m) => [m.tarea, true]),
  "contactos borrar": f("administra", (m) => [m.contacto]),
  "contactos importar": f("todos", (m) => [[{ fila: 1, nombre: "Nueva", datos: { [m.campo]: "x" } }], m.etapa, true]),
  "embudo moverA": f("todos", (m) => [m.contacto, m.otra]),
  "pedir deshacerPedido": f("todos", (m) => [m.pedido]),
};
/** Las que no son de un negocio: la persona elige solo lo suyo. */
const PROPIAS = ["avisos guardarAvisos", "avisos probar", "avisos verAvisos"];
const todas = new Map<string, Modulo[string]>(Object.entries(acciones).flatMap(([r, m]) => Object.entries(m).filter(([, x]) => typeof x === "function").map(([n, x]) => [`${corto(r)} ${n}`, x] as const)));
const casos = Object.entries(CUADRO);
type Salida = { valor?: unknown; error?: string };
/** Lo que contesta la acción a esa persona. Lo que lanza queda en `error`: ir a otra página es la forma normal de terminar de algunas. */
async function como(quien: string, fn: () => Promise<unknown>): Promise<Salida> {
  sesion.id = quien;
  try { return { valor: await fn() }; } catch (e) { return { error: (e as Error).message }; } finally { sesion.id = ""; }
}
const llamar = (cual: string, quien: string, id: string, m: Mundo) => como(quien, () => CUADRO[cual].llama(todas.get(cual)!, id, m));
const negada = (r: Salida) => (r.valor as { ok?: boolean } | undefined)?.ok !== true;
beforeEach(async () => {
  meta.plantillas = [{ name: "hola", status: "APPROVED", language: "es_AR", category: "UTILITY", components: [{ type: "BODY", text: "Hola {{1}}" }] }];
  // Con clave, para que no corte antes de mirar quién llama; y a un puerto donde no hay nadie, para que no salga de esta máquina.
  process.env.ANTHROPIC_API_KEY = "prueba"; process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
});

describe("las acciones", () => {
  it("están todas en el cuadro", () => {
    expect([...todas.keys()].sort()).toEqual([...Object.keys(CUADRO), ...PROPIAS].sort());
  });

  it("sin sesión, desde otro negocio o con menos permiso del que piden, no hacen nada", async () => {
    const a = await mundo(), b = await mundo(), antes = await foto(a.id);
    for (const [cual, { quien }] of casos) {
      // "leida" no contesta nada: que no hizo nada lo dice la foto de abajo.
      expect((await llamar(cual, "", a.id, a)).valor, cual).toEqual(cual === "chats leida" ? undefined : { ok: false, error: expect.stringContaining("Se cerró tu sesión") });
      const roles = { ajeno: b.implementador, ...(quien !== "todos" && { equipo: a.equipo }), ...(quien === "implementa" && { duenio: a.duenio }) };
      for (const [rol, id] of Object.entries(roles)) expect(negada(await llamar(cual, id, a.id, a)), `${cual}, ${rol}`).toBe(true);
    }
    expect(await foto(a.id)).toEqual(antes);
    expect(meta.pedidos).toEqual([]);
  });

  it("con el permiso justo, andan: el no de arriba es por quién llama y no por cómo se la llama", async () => {
    const NO_ACA = ["agenda cobradaAMano", "ajustes/cobros conectarCuenta", "ajustes/whatsapp conectarNumero"]; // piden otro estado del negocio
    for (const [cual, { quien, mira }] of casos) {
      const m = await mundo(), antes = await foto(m.id);
      const r = await llamar(cual, m[quien === "todos" ? "equipo" : quien === "administra" ? "duenio" : "implementador"], m.id, m);
      if (NO_ACA.includes(cual)) { expect((r.valor as { error: string }).error, cual).not.toMatch(/quien administra|acceso/); continue; }
      expect(r.error?.replace(/^va a .*/, "") || (r.valor as { ok?: boolean } | undefined)?.ok === false, cual).toBe(false);
      if (!mira && cual !== "chats devolverAlAgente") expect(await foto(m.id), cual).not.toEqual(antes);
    }
  }, 60_000);

  it("en el negocio propio, con ids de otro, no tocan ninguno de los dos", async () => {
    const a = await mundo(), b = await mundo(), antes = [await foto(a.id), await foto(b.id)];
    for (const [cual, { sinIds }] of casos) if (!sinIds) {
      const r = await llamar(cual, a.implementador, a.id, b);
      expect(JSON.stringify(r), cual).not.toContain("Secreta");
      if (cual !== "ajustes sacarMiembro") expect(negada(r), cual).toBe(true);
    }
    expect([await foto(a.id), await foto(b.id)]).toEqual(antes);
  }, 30_000);

  it("un carácter nulo en cualquier campo se avisa o se saca: no rompe la página", async () => {
    const m = await mundo();
    for (const [cual, x] of casos) {
      let args: unknown[] = [];
      await x.llama(((...a: unknown[]) => { args = a; return Promise.resolve(); }) as never, m.id, m);
      for (const [i, a] of args.entries()) for (const k of a instanceof FormData ? [...new Set(a.keys())] : typeof a === "string" ? [""] : []) {
        const sucio = a instanceof FormData ? form({ ...Object.fromEntries(a) as Record<string, string>, [k]: "a\0b" }) : "a\0b";
        const r = await como(m.implementador, () => (todas.get(cual) as unknown as (...z: unknown[]) => Promise<unknown>)(...args.map((v, j) => (j === i ? sucio : v))));
        expect(r.error?.replace(/^va a .*/, "") || undefined, `${cual}, ${k || i}`).toBeUndefined();
      }
    }
  }, 30_000);
});

describe("las páginas de un negocio", () => {
  type Pagina = { default: (p: object) => Promise<unknown> };
  const paginas = Object.entries(import.meta.glob<Pagina>("../src/app/n/**/page.tsx", { eager: true }));
  const ver = (p: Pagina, quien: string, m: Mundo) => como(quien, () => p.default({ params: Promise.resolve({ negocio: m.id, contacto: m.contacto }), searchParams: Promise.resolve({ contacto: m.contacto }) }));

  // El marco y la página se arman a la vez: que el marco diga "no encontrado" no frena lo que la página ya mandó.
  it("cada una de Ajustes le dice que no al equipo por su cuenta, sin confiar en el marco", async () => {
    const m = await mundo(), ajustes = paginas.filter(([r]) => r.includes("/ajustes/"));
    expect(ajustes.length).toBeGreaterThan(5);
    for (const [r, p] of ajustes) {
      expect((await ver(p, m.equipo, m)).error, r).toBe("no está");
      expect((await ver(p, m.duenio, m)).error, r).toBeUndefined();
    }
  });
  it("ninguna se abre sin sesión ni desde otro negocio", async () => {
    const a = await mundo(), b = await mundo();
    for (const [r, p] of paginas) if (!r.endsWith("[negocio]/page.tsx")) {
      expect((await ver(p, "", a)).error, r).toBe("va a /entrar");
      expect((await ver(p, b.implementador, a)).error, r).toBe("no está");
    }
  });
});

describe("las rutas de un negocio", () => {
  it("sin sesión, desde otro negocio o con ids de otro, no dan nada", async () => {
    const a = await mundo(), b = await mundo(), antes = [await foto(a.id), await foto(b.id)];
    expect(Object.keys(rutas).map(corto).sort()).toEqual(["chats/adjunto/[mensaje]", "chats/esperando", "contactos/exportar", "pedir"]);
    const pedir = (quien: string, negocio: string, mensaje: string) => Promise.all(Object.entries(rutas).flatMap(([r, m]) => Object.entries(m).filter(([x]) => /^(GET|POST)$/.test(x)).map(async ([metodo, fn]) => {
      const req = new Request("http://localhost:3410/x", { method: metodo, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, ...(metodo === "POST" && { body: JSON.stringify({ pedido: "Hola", previos: [] }) }) });
      const x = await como(quien, () => (fn as unknown as (r: Request, c: object) => Promise<Response>)(req, { params: Promise.resolve({ negocio, mensaje }) }));
      return [corto(r), x.error ?? (x.valor as Response).status, x.valor instanceof Response ? (await x.valor.text()).slice(0, 200) : ""] as const;
    })));
    for (const [r, que, texto] of [...await pedir("", a.id, a.mensaje), ...await pedir(b.implementador, a.id, a.mensaje)]) { expect([r, String(que)].join(" "), texto).toMatch(/va a \/entrar|no está|40[14]$|^pedir 200$/); expect(texto).not.toContain("Secreta"); }
    expect([await foto(a.id), await foto(b.id)]).toEqual(antes);
    expect((await pedir(a.implementador, a.id, b.mensaje)).find(([r]) => r.startsWith("chats/adjunto"))![1]).toBe(404);
  });
});
