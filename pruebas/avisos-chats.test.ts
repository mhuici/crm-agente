import { beforeEach, describe, expect, it, vi } from "vitest";
import { borrarRapida, guardarRapida } from "@/app/n/[negocio]/chats/acciones";
import { completar, insertar } from "@/app/n/[negocio]/chats/rapidas";
import { charlas } from "@/lib/whatsapp/chats";
import { respuestas, TOPE_RESPUESTAS } from "@/lib/whatsapp/respuestas";
import { admin, negocio, persona } from "./base";
import { entrante } from "./meta-falsa.mjs";
import { conectado, conMeta } from "./whatsapp";

const sesion = vi.hoisted(() => ({ id: "" }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (r: string) => { throw new Error(`va a ${r}`); }, notFound: () => { throw new Error("no está"); } }));
conMeta();
beforeEach(() => { sesion.id = ""; });
const form = (titulo: string, texto: string) => { const f = new FormData(); f.set("titulo", titulo); f.set("texto", texto); return f; };

describe("respuestas rápidas", () => {
  it("las usa todo el equipo, las cambia quien administra, y no se ven desde otro negocio", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario), ana = await persona();
    await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [a.id, ana]);
    sesion.id = a.usuario;
    expect(await guardarRapida(a.id, null, form(" Dirección ", "Hola {nombre}, estamos en Calle 1."))).toEqual({ ok: true, valor: undefined });
    const [r] = await a.abrir(respuestas);
    expect(r).toMatchObject({ titulo: "Dirección", texto: "Hola {nombre}, estamos en Calle 1." });
    expect((await guardarRapida(b.id, r.id, form("X", "X"))).ok).toBe(false); // está en otro negocio
    expect((await borrarRapida(b.id, r.id)).ok).toBe(false);
    expect(await b.abrir(respuestas)).toEqual([]);
    sesion.id = ana;
    for (const x of [guardarRapida(a.id, null, form("X", "X")), guardarRapida(a.id, r.id, form("X", "X")), borrarRapida(a.id, r.id)]) expect(await x).toEqual({ ok: false, error: "Las respuestas rápidas las cambia quien administra el negocio." });
    // Tampoco salteando la pantalla: lo frena la base.
    const { conNegocio } = await import("@/lib/base");
    expect(await conNegocio(ana, a.id, respuestas)).toHaveLength(1);
    expect(await conNegocio(ana, a.id, (c) => c.q("delete from respuesta returning id"))).toEqual([]);
    await expect(conNegocio(ana, a.id, (c) => c.q("insert into respuesta (negocio_id, titulo, texto) values ($1, 'x', 'x')", [a.id]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    sesion.id = await persona();
    expect(await guardarRapida(a.id, null, form("X", "X"))).toEqual({ ok: false, error: "No tenés acceso a este negocio." });
    sesion.id = a.usuario;
    expect(await a.abrir(respuestas)).toEqual([r]);
    expect((await guardarRapida(a.id, r.id, form("Lugar", "Calle 2"))).ok).toBe(true);
    expect((await a.abrir(respuestas))[0]).toEqual({ id: r.id, titulo: "Lugar", texto: "Calle 2" });
    expect((await borrarRapida(a.id, r.id)).ok).toBe(true);
    expect((await borrarRapida(a.id, r.id)).ok).toBe(false);
  });
  it("valida lo que llega y tiene un tope", async () => {
    const a = await negocio(); sesion.id = a.usuario;
    for (const [t, x] of [["", "x"], ["x", ""], ["  ", "x"], ["\0", "x"]]) expect((await guardarRapida(a.id, null, form(t, x))).ok).toBe(false);
    expect((await guardarRapida(a.id, "no-es-un-id", form("x", "x"))).ok).toBe(false);
    expect((await guardarRapida(a.id, null, new FormData())).ok).toBe(false);
    expect((await guardarRapida(a.id, null, form("a".repeat(500), "b".repeat(5000)))).ok).toBe(true);
    expect((await a.abrir(respuestas))[0]).toMatchObject({ titulo: "a".repeat(40), texto: "b".repeat(1000) });
    await admin.query("insert into respuesta (negocio_id, titulo, texto) select $1, 'x', 'x' from generate_series(1, $2)", [a.id, TOPE_RESPUESTAS - 1]);
    expect(await guardarRapida(a.id, null, form("x", "x"))).toMatchObject({ ok: false, error: expect.stringContaining("30") });
  });
  it("completa el nombre sin hacer lío", () => {
    expect(completar("Hola {nombre}, ¿cómo estás {NOMBRE}?", "Ana María Pérez")).toBe("Hola Ana, ¿cómo estás Ana?");
    expect(completar("Hola {nombre}, ¿cómo va?", "+54 9 11 5555-1234")).toBe("Hola, ¿cómo va?");
    expect(completar("{nombre} hola", "")).toBe("hola");
    expect(completar("Hola {nombre}", "$& $1")).toBe("Hola");
    expect(completar("Hola {nombre}", "Ña$&")).toBe("Hola Ña$&");
    expect(insertar("", 0, 0, "Hola")).toBe("Hola");
    expect(insertar("Buenas.", 7, 7, "Hola")).toBe("Buenas. Hola");
    expect(insertar("uno dos", 3, 3, "y")).toBe("uno y dos");
    expect(insertar("borrar esto", 0, 6, "dejar")).toBe("dejar esto");
  });
});

describe("buscar una charla", () => {
  it("por nombre o teléfono, sin importar acentos, y solo en este negocio", async () => {
    const x = await conectado({ agente: false }), y = await conectado({ agente: false });
    for (const [de, nombre] of [["5491155551234", "Mónica Gómez"], ["5491166667777", "Raúl"]] as const) { await x.entra(entrante("Hola", de)); await admin.query("update contacto set nombre = $2 where negocio_id = $1 and telefono = $3", [x.id, nombre, de]); }
    await y.entra(entrante("Hola", "5491155551234"));
    const buscar = async (t?: string) => (await x.abrir((c) => charlas(c, t))).map((k) => k.nombre).sort();
    expect(await buscar()).toEqual(["Mónica Gómez", "Raúl"]);
    expect(await buscar("gomez")).toEqual(["Mónica Gómez"]);
    expect(await buscar("MÓNICA")).toEqual(["Mónica Gómez"]);
    expect(await buscar("11 5555-1234")).toEqual(["Mónica Gómez"]);
    expect(await buscar("66667777")).toEqual(["Raúl"]);
    for (const raro of ["%", "_", "'", "nadie", "\0"]) expect(await buscar(raro), raro).toEqual(raro === "\0" ? ["Mónica Gómez", "Raúl"] : []);
  });
});
