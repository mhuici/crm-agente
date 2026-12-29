import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ajustes from "@/app/n/[negocio]/ajustes/embudo/acciones";
import * as contactos from "@/app/n/[negocio]/contactos/acciones";
import { adivinar, armar, revisarDestinos } from "@/app/n/[negocio]/contactos/importar/columnas";
import { moverA } from "@/app/n/[negocio]/embudo/acciones";
import { mover, type Columna } from "@/app/n/[negocio]/embudo/mover";
import { campos, crearContacto, etapas, notas, verContacto } from "@/lib/dominio/contactos";
import { seguimientos } from "@/lib/dominio/seguimientos";
import { admin, negocio, persona } from "./base";

// Las acciones de verdad, con la sesión de quien se diga. Es lo que alcanza cualquiera que sepa armar el pedido.
const sesion = vi.hoisted(() => ({ id: "" }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (r: string) => { throw new Error(`va a ${r}`); }, notFound: () => { throw new Error("no está"); } }));
beforeEach(() => { sesion.id = ""; });

const form = (d: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(d)) f.set(k, v); return f; };
async function equipo(id: string) { const u = await persona(); await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'equipo')", [id, u]); return u; }

describe("acciones", () => {
  it("la configuración la cambia solo quien administra; el resto lo hace todo el equipo", async () => {
    const a = await negocio();
    const { e, d, r, k } = await a.abrir(async (c) => ({ e: (await etapas(c))[0].id, d: (await campos(c))[0].id, r: (await seguimientos(c))[0].id, k: (await crearContacto(c, { nombre: "Ana" })).id }));
    const configurar = () => [
      ajustes.agregarEtapa(a.id, form({ nombre: "X", tipo: "abierta" })), ajustes.guardarEtapa(a.id, e, form({ nombre: "X", tipo: "abierta" })), ajustes.correr(a.id, e, 1), ajustes.quitarEtapa(a.id, e, form({})),
      ajustes.agregarCampo(a.id, form({ nombre: "X" })), ajustes.guardarCampo(a.id, d, form({ nombre: "X" })), ajustes.quitarCampo(a.id, d),
      ajustes.guardarRegla(a.id, null, form({ etapa: e, dias: "2", accion: "tarea", texto: "x" })), ajustes.quitarRegla(a.id, r),
    ];
    const foto = () => a.abrir(async (c) => [await etapas(c), await campos(c), await seguimientos(c)]);
    const antes = await foto();
    sesion.id = await equipo(a.id);
    expect(await Promise.all(configurar())).toEqual(Array(9).fill({ ok: false, error: "Eso lo cambia quien administra el negocio." }));
    expect((await moverA(a.id, k, (antes[0] as { id: string }[])[1].id)).ok).toBe(true);
    sesion.id = await persona({ implementa: true });
    for (const x of await Promise.all([...configurar(), moverA(a.id, k, e), contactos.crear(a.id, form({ nombre: "X" })), contactos.borrar(a.id, k), contactos.importar(a.id, [{ fila: 1, nombre: "X" }], e, true)])) expect(x).toEqual({ ok: false, error: "No tenés acceso a este negocio." });
    expect(await foto()).toEqual(antes);
    sesion.id = "";
    expect(await moverA(a.id, k, e)).toMatchObject({ ok: false, error: expect.stringContaining("Se cerró tu sesión") });
  });
  it("cada formulario cambia solo lo que trae y explica lo que está mal", async () => {
    const a = await negocio();
    sesion.id = a.usuario;
    const [t] = await a.abrir(campos);
    expect(await contactos.crear(a.id, form({ nombre: " ", telefono: "" }))).toEqual({ ok: false, error: "Falta el nombre." });
    expect(await contactos.crear(a.id, form({ nombre: "Ana", telefono: "11 5555-1234", valor: "38.000", [`dato:${t.id}`]: "Facial" }))).toMatchObject({ ok: true });
    const [{ id }] = await a.abrir((c) => c.q<{ id: string }>("select id from contacto"));
    expect(await contactos.guardar(a.id, id, form({ acepta: "no" }))).toMatchObject({ ok: true });
    expect(await a.abrir((c) => verContacto(c, id))).toMatchObject({ nombre: "Ana", telefono: "5491155551234", valor: 38000, datos: { [t.id]: "Facial" }, acepta_mensajes: false });
    expect(await contactos.guardar(a.id, id, form({ valor: "" }))).toMatchObject({ ok: true });
    expect((await a.abrir((c) => verContacto(c, id))).valor).toBeNull();
    for (const [d, error] of [[{ telefono: "123" }, "código de área"], [{ valor: "mucho" }, "no se entiende"], [{ "dato:x": "1" }, "no existe"], [{ etapa: "x" }, "La etapa no existe"]] as const) expect((await contactos.guardar(a.id, id, form(d))), error).toMatchObject({ ok: false, error: expect.stringContaining(error) });
    for (const vence of ["", "mañana", "2026-13-45T99:99"]) expect(await contactos.agregarTarea(a.id, id, form({ texto: "Llamar", vence })), vence).toMatchObject({ ok: false });
    expect(await contactos.agregarTarea(a.id, id, form({ texto: "Llamar", vence: "2027-01-05T10:00" }))).toMatchObject({ ok: true });
    expect((await a.abrir((c) => c.q<{ vence_en: Date }>("select vence_en from tarea")))[0].vence_en.toISOString()).toBe("2027-01-05T13:00:00.000Z");
    expect(await contactos.agregarNota(a.id, "no-es-un-id", form({ texto: "x" }))).toEqual({ ok: false, error: "El contacto no existe o ya no está." });
    expect(await contactos.tildarTarea(a.id, "x", true)).toMatchObject({ ok: false });
    expect(await a.abrir((c) => notas(c, id))).toEqual([]);
    await expect(contactos.borrar(a.id, id)).rejects.toThrow(`va a /n/${a.id}/contactos`);
    expect(await contactos.borrar(a.id, id)).toMatchObject({ ok: false });
  });
  it("importar no confía en la forma de lo que llega", async () => {
    const a = await negocio();
    sesion.id = a.usuario;
    const [e] = await a.abrir(etapas);
    for (const malo of [null, "x", [null], [{ nombre: "Ana" }], [{ fila: 1, nombre: { $ne: 1 } }], [{ fila: 1, nombre: "A", datos: { x: 1 } }]]) expect(await contactos.importar(a.id, malo as never, e.id, true), JSON.stringify(malo)).toMatchObject({ ok: false });
    expect(await contactos.importar(a.id, [{ fila: 1, nombre: "A" }], undefined as never, true)).toMatchObject({ ok: false });
    expect(await contactos.importar(a.id, [{ fila: 1, nombre: "A" }], e.id, "si" as never)).toMatchObject({ ok: true, valor: { entran: 1 } });
    expect(await a.abrir((c) => c.q("select 1 from contacto"))).toEqual([]);
  });
});

describe("mover en pantalla", () => {
  const t = (id: string, valor: number | null) => ({ id, nombre: id, valor, hace: "Hace 3 días", proximo: null });
  const col = (id: string, tarjetas: Columna["tarjetas"], de_mas = 0): Columna => { const suma = tarjetas.reduce((n, x) => n + (x.valor ?? 0), 0); return { id, nombre: id, tipo: "abierta", cantidad: tarjetas.length + de_mas, suma, cantidadTotal: tarjetas.length + de_mas, sumaTotal: suma, tarjetas, verMas: null }; };
  it("pasa la tarjeta arriba, ajusta los totales y repetirlo no cambia nada", () => {
    const antes = [col("a", [t("x", 100), t("y", null)], 60), col("b", [t("z", 5)])];
    const d = mover(antes, { id: "x", a: "b" });
    expect(d[0]).toMatchObject({ cantidad: 61, suma: 0, tarjetas: [{ id: "y" }] });
    expect(d[1]).toMatchObject({ cantidad: 2, suma: 105, sumaTotal: 105, tarjetas: [{ id: "x", hace: "Desde hoy" }, { id: "z" }] });
    expect(mover(d, { id: "x", a: "b" })).toBe(d);
    expect(mover(d, { id: "nadie", a: "b" })).toBe(d);
    expect(mover(d, { id: "x", a: "borrada" })).toBe(d);
    expect(antes[0].tarjetas).toHaveLength(2);
  });
});

describe("columnas del archivo", () => {
  const cs = [{ id: "1", nombre: "Estado" }, { id: "2", nombre: "Instagram" }];
  it("adivina por el título; un dato propio gana y nada se repite", () => {
    expect(adivinar(["Nombre y Apellido", "Tel. fijo", "Celular", "E-mail", "ESTADO", "instagram", "Hotel", "", "Observaciones", "Comentarios"], cs)).toEqual(["nombre", "telefono", "", "correo", "dato:1", "dato:2", "", "", "nota", "nota"]);
  });
  it("arma las filas con su número en la planilla y junta nombre y apellido", () => {
    expect(armar([[""], ["Nombre", "Apellido", "IG"], ["Ana", "Paz", "@ana"], ["", "", ""], ["Bea", "", ""]], ["nombre", "nombre", "dato:2"], 1)).toEqual([{ fila: 3, nombre: "Ana Paz", datos: { "2": "@ana" } }, { fila: 5, nombre: "Bea" }]);
  });
  it("pide el nombre y no deja dos teléfonos", () => {
    const n = (d: string) => d;
    expect(revisarDestinos(["telefono"], n)).toContain("nombre");
    expect(revisarDestinos(["nombre", "telefono", "telefono"], n)).toContain("telefono");
    expect(revisarDestinos(["nombre", "nombre", "", ""], n)).toBe("");
  });
});
