import { beforeEach, describe, expect, it, vi } from "vitest";
import { guardarAbono, guardarNegocio, sacarMiembro } from "@/app/n/[negocio]/ajustes/acciones";
import { bloquear, guardarSemana, guardarServicioAccion } from "@/app/n/[negocio]/ajustes/agenda/acciones";
import { guardarInfo, probarAgente, tomarExamen } from "@/app/n/[negocio]/ajustes/agente/acciones";
import { conectarCuenta } from "@/app/n/[negocio]/ajustes/cobros/acciones";
import { agregarEtapa } from "@/app/n/[negocio]/ajustes/embudo/acciones";
import { conectarNumero, desconectarNumero } from "@/app/n/[negocio]/ajustes/whatsapp/acciones";
import { marcarTurno, moverTurno } from "@/app/n/[negocio]/agenda/acciones";
import { guardarRapida, mandar } from "@/app/n/[negocio]/chats/acciones";
import { agregarNota, crear } from "@/app/n/[negocio]/contactos/acciones";
import { moverA } from "@/app/n/[negocio]/embudo/acciones";
import { deshacerPedido } from "@/app/n/[negocio]/pedir/acciones";
import { correrEtapa, etapas } from "@/lib/dominio/contactos";
import { PLANTILLAS } from "@/lib/dominio/plantillas";
import { traducir } from "@/lib/errores";
import { negocio, persona } from "./base";

const sesion = vi.hoisted(() => ({ id: "", rehechas: [] as string[] }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: (r: string) => { sesion.rehechas.push(r); } }));
vi.mock("next/navigation", () => ({ redirect: (r: string) => { throw new Error(`va a ${r}`); }, notFound: () => { throw new Error("no está"); } }));
beforeEach(() => { sesion.id = ""; sesion.rehechas = []; });
const form = (d: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(d)) f.set(k, v); return f; };

describe("el abono", () => {
  it("se escribe como se escribe la plata: 90.000 son noventa mil", async () => {
    const quien = await persona({ implementa: true }), a = await negocio("estetica", quien);
    sesion.id = quien;
    const monto = async () => a.abrir(async (c) => (await c.q<{ monto: number }>("select monto::float8 as monto from abono"))[0]?.monto);
    for (const [escrito, queda] of [["90.000", 90000], ["$ 90.500,50", 90500.5], ["85000", 85000], ["0", 0]] as const) { expect(await guardarAbono(a.id, form({ monto: escrito })), escrito).toMatchObject({ ok: true }); expect(await monto(), escrito).toBe(queda); }
    for (const mal of ["noventa", "-5", "1e5", "90.00"]) { expect(await guardarAbono(a.id, form({ monto: mal })), mal).toEqual({ ok: false, error: "No se entiende el monto. Escribilo así: 90.000." }); expect(await monto(), mal).toBe(0); }
    await guardarAbono(a.id, form({ monto: " " })); expect(await monto()).toBeUndefined();
  });
});

describe("con la sesión cerrada", () => {
  it("lo que guarda desde un formulario avisa en el lugar: ni lleva a Entrar ni vuelve a armar la página", async () => {
    process.env.ANTHROPIC_API_KEY ??= "prueba";
    const a = await negocio(), x = crypto.randomUUID(), f = form({ nombre: "X", texto: "x", titulo: "x" });
    const cosas = {
      guardarNegocio: () => guardarNegocio(a.id, f), guardarAbono: () => guardarAbono(a.id, f), sacarMiembro: () => sacarMiembro(a.id, x), guardarServicio: () => guardarServicioAccion(a.id, undefined, f), guardarSemana: () => guardarSemana(a.id, x, []), bloquear: () => bloquear(a.id, f),
      guardarInfo: () => guardarInfo(a.id, f), tomarExamen: () => tomarExamen(a.id), probarAgente: () => probarAgente(a.id, { mensajes: [{ de: "cliente", texto: "hola" }], turnos: [] }), conectarCuenta: () => conectarCuenta(a.id, f), conectarNumero: () => conectarNumero(a.id, f), desconectarNumero: () => desconectarNumero(a.id),
      agregarEtapa: () => agregarEtapa(a.id, f), marcarTurno: () => marcarTurno(a.id, x, "cumplido", { estado: "reservado" }), moverTurno: () => moverTurno(a.id, x, f), mandar: () => mandar(a.id, x, x, "hola"), guardarRapida: () => guardarRapida(a.id, null, f), crear: () => crear(a.id, f), agregarNota: () => agregarNota(a.id, x, f), moverA: () => moverA(a.id, x, x), deshacerPedido: () => deshacerPedido(a.id, x),
    };
    for (const [que, hacer] of Object.entries(cosas)) expect(await hacer().catch((e) => e.message), que).toMatchObject({ ok: false, error: expect.stringContaining("Se cerró tu sesión") });
    expect(sesion.rehechas).toEqual([]);
  });
});

it("los errores que vienen de la base dicen qué hacer", () => {
  const de = (code: string, constraint?: string) => (traducir(Object.assign(new Error("x"), { code, constraint })) as Error).message;
  for (const m of [de("42501"), de("23503"), de("23514"), de("22P02"), de("23P01", "turno_sin_encimar"), de("23505", "canal_numero_id_key")]) expect(m).toMatch(/Pedíselo|Recargá|Revisá|Elegí|desconectalo/);
});
it("un negocio nuevo arranca con el rubro estética", () => { expect(Object.keys(PLANTILLAS)[0]).toBe("estetica"); });

it("varias personas ordenando las etapas a la vez no se traban entre ellas", async () => {
  const a = await negocio(), es = await a.abrir(etapas), mal: string[] = [];
  for (let i = 0; i < 150; i++) for (const r of await Promise.allSettled([...es, ...es].map((e) => a.abrir((c) => correrEtapa(c, e.id, 1))))) if (r.status === "rejected") mal.push(String(r.reason));
  expect(mal).toEqual([]);
  expect((await a.abrir(etapas)).map((e) => e.orden)).toEqual([1, 2, 3, 4]);
});
