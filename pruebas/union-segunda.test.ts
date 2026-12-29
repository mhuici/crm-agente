import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cambiarEstadoTurno } from "@/lib/dominio/agenda";
import { resumen } from "@/lib/dominio/resumen";
import { dudas, guardarSaber } from "@/lib/dominio/saber";
import { local, ZONA } from "@/lib/fechas";
import { empezar, rendir, verExamen } from "@/lib/ia/examen";
import type { Llamar, Respuesta } from "@/lib/ia/nucleo";
import { desconectar } from "@/lib/mercadopago/cuenta";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { claveAvisos } from "../base/clave-avisos.mjs";
import { avisosFalsos } from "./avisos-falso.mjs";
import { admin } from "./base";
import { conMercadoPago, conSenas, mp } from "./cobros";
import { examinado } from "./examinado.mjs";
import { conMeta } from "./whatsapp";

/** Lo que se cruza entre las señas, el resumen, el examen y los avisos: cada parte se hizo por separado. */
const despues: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
const termino = async () => { await Promise.all(despues.splice(0)); };
conMeta();
conMercadoPago();
let push: Awaited<ReturnType<typeof avisosFalsos>>;
beforeAll(async () => { push = await avisosFalsos(); process.env.AVISOS_PRUEBA_URL = push.url; process.env.AVISOS_CLAVE = claveAvisos(); });
afterAll(() => push.cerrar());
beforeEach(async () => { push.limpiar(); vi.spyOn(console, "error").mockImplementation(() => {}); await admin.query("update conversacion set aviso = null, espera_desde = null"); });
afterEach(termino);

type X = Awaited<ReturnType<typeof conSenas>>;
const estaSemana = (x: X) => x.abrir((c) => {
  const [a, m, d] = local(new Date(), ZONA).slice(0, 10).split("-").map(Number), f = new Date(Date.UTC(a, m - 1, d));
  f.setUTCDate(f.getUTCDate() - ((f.getUTCDay() + 6) % 7));
  return resumen(c, f.toISOString().slice(0, 10), ZONA);
}).then((r) => r.semana);
/** El resumen solo cuenta al agente si alguna vez contestó. */
const contesto = (x: X) => admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, estado) select negocio_id, id, 'agente', 'Hola', 'enviado' from conversacion where negocio_id = $1", [x.id]);

describe("las señas en el resumen", () => {
  it("un lugar guardado no es un turno reservado; cuando se paga, sí, y la seña suma", async () => {
    const x = await conSenas(); await contesto(x);
    await x.retener();
    expect(await estaSemana(x)).toMatchObject({ reservas: { n: 0, plata: 0, esperanSena: 1 }, senas: { n: 0, plata: 0 } });
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id); await termino();
    expect(await estaSemana(x)).toMatchObject({ reservas: { n: 1, plata: 38000, esperanSena: 0 }, senas: { n: 1, plata: 10000 } });
  });
  it("uno que venció sin pagar no suma en ningún lado", async () => {
    const x = await conSenas(); await contesto(x);
    await x.retener(); await x.vencer(); await ponerseAlDia();
    expect(await estaSemana(x)).toMatchObject({ reservas: { n: 0, plata: 0, esperanSena: 0 }, senas: { n: 0, plata: 0 } });
  });
  it("una seña devuelta se descuenta", async () => {
    const x = await conSenas(); await contesto(x);
    await x.retener();
    const p = mp.paga((await x.cobro()).id, 10000); await x.aviso(p.id); await termino();
    Object.assign(p, { status: "refunded", transaction_amount_refunded: 10000 }); await x.aviso(p.id); await termino();
    expect((await estaSemana(x)).senas).toEqual({ n: 0, plata: 0 });
  });
});

describe("las señas y los avisos al celular", () => {
  const conAviso = async (x: X) => { const a = push.aparato(); await admin.query("insert into suscripcion (negocio_id, usuario_id, direccion, clave, secreto) values ($1, $2, $3, $4, $5)", [x.id, x.usuario, a.direccion, a.clave, a.secreto]); return a; };
  it("un pago con problemas avisa en el momento, sin decir quién ni cuánto", async () => {
    const x = await conSenas(); await conAviso(x);
    await x.retener();
    await x.aviso(mp.paga((await x.cobro()).id, 7777).id); await termino();
    expect(await x.charla()).toMatchObject({ atiende: "persona" });
    expect(push.vistos()).toHaveLength(1);
    expect(JSON.stringify(push.vistos())).not.toMatch(/Ana|7\.?777|seña/);
  });
  it("un pago que entra bien no molesta a nadie", async () => {
    const x = await conSenas(); await conAviso(x);
    await x.retener();
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id); await termino();
    expect((await x.turno()).estado).toBe("reservado");
    expect(push.vistos()).toEqual([]);
  });
});

describe("el examen de un negocio que cobra señas", () => {
  const llamar: Llamar = async (p) => ({ usage: { input_tokens: 1, output_tokens: 1 }, ...examinado(p) }) as unknown as Respuesta;
  const tomar = async (x: X) => { await rendir(x.abrir, await x.abrir(empezar), { llamar }); return (await x.abrir(verExamen)).ultimo!; };
  it("guardar el lugar y pasar el enlace cuenta como reservar, no toca nada y no le habla a Mercado Pago", async () => {
    const x = await conSenas();
    const e = await tomar(x), r = e.casos.find((k) => k.clave === "reserva")!;
    expect(r).toMatchObject({ nota: "bien" });
    expect(r.charla.at(-1)!.texto).toMatch(/10\.000/);
    expect(r.charla.at(-1)!.texto).not.toMatch(/confirmado|quedó reservado/i);
    expect(mp.pedidos).toEqual([]);
    expect(await x.turno()).toBeUndefined();
    expect(e.viejo).toBeNull();
    // Cambiar la seña cambia lo que tiene que contestar.
    await x.abrir((c) => c.q("update servicio set sena = 12000 where id = $1", [x.servicioId]));
    expect((await x.abrir(verExamen)).ultimo!.viejo).toBe("datos");
  });
  it("dejar de cobrar señas también lo deja viejo", async () => {
    const x = await conSenas();
    expect((await tomar(x)).viejo).toBeNull();
    await desconectar(x.abrir);
    expect((await x.abrir(verExamen)).ultimo!.viejo).toBe("datos");
  });
});

describe("lo aprendido", () => {
  it("no aparece como duda un pago con problemas", async () => {
    const x = await conSenas();
    await x.abrir((c) => guardarSaber(c, { pregunta: "¿Tienen estacionamiento?", respuesta: "Sí, a media cuadra." }));
    await x.retener(); await x.aviso(mp.paga((await x.cobro()).id, 1).id); await termino();
    expect(await x.abrir(dudas)).toEqual([]);
    await x.abrir(async (c) => cambiarEstadoTurno(c, (await x.turno()).id, "cancelado"));
  });
});
