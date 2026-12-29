import { beforeEach, describe, expect, it, vi } from "vitest";
import { escribirPrecio, leerPrecio } from "@/app/n/[negocio]/ajustes/agenda/precio";
import { cambiarEstadoTurno, guardarServicio } from "@/lib/dominio/agenda";
import { cobrarAMano } from "@/lib/dominio/cobros";
import { crearContacto } from "@/lib/dominio/contactos";
import { resumen } from "@/lib/dominio/resumen";
import { ZONA } from "@/lib/fechas";
import { sumarDias, lunesDe } from "@/app/n/[negocio]/agenda/dias";
import { dia } from "@/lib/fechas";
import { admin } from "./base";
import { conMercadoPago, conSenas, mp } from "./cobros";
import { conMeta, meta } from "./whatsapp";

const despues: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
const termino = async () => { await Promise.all(despues.splice(0)); };
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

const conPrecio = async (precio: number | null, sena: number) => {
  const x = await conSenas();
  await x.abrir((c) => guardarServicio(c, { id: x.servicioId, nombre: "Limpieza", duracionMin: 60, precio, sena, detalle: "", recursos: [] }));
  return x;
};
describe("montos", () => {
  it("lo que se escribe vuelve igual, con centavos y con más de un millón", () => {
    for (const n of [0.5, 10000.1, 1234567.89, 25_000_000, 999_999.99]) expect(leerPrecio(escribirPrecio(n)), String(n)).toBe(n);
  });
  it.each([1234567.89, 0.01, 33333.33, 999_999_999, 10000.1, 1.15])("una seña de %s se pide, se paga y se cuenta sin perder un centavo", async (sena) => {
    const x = await conPrecio(null, sena);
    await x.retener();
    expect(mp.preferencias.at(-1).items[0].unit_price).toBe(sena);
    expect(await x.aviso(mp.paga((await x.cobro()).id, sena).id)).toBe(200); await termino();
    expect([(await x.turno()).estado, (await x.cobro()).monto]).toEqual(["reservado", sena]);
    const r = await x.abrir((c) => resumen(c, lunesDe(dia(new Date())), ZONA));
    expect(r.semana.senas).toEqual({ n: 1, plata: sena });
  });
  it("pagada en tres partes que no suman justo en decimales de computadora", async () => {
    const x = await conPrecio(null, 0.3); await x.retener(); const b = await x.cobro();
    const p = [0.1, 0.1, 0.1].map((m) => mp.paga(b.id, m));
    expect(await x.aviso(p[0].id)).toBe(200); await termino();
    expect((await x.cobro()).estado).toBe("pagado");
  });
  it("si el precio y la seña cambian entre que se pidió y se pagó, vale lo que se pidió", async () => {
    const x = await conSenas(); await x.retener(); const b = await x.cobro();
    await x.abrir((c) => guardarServicio(c, { id: x.servicioId, nombre: "Limpieza", duracionMin: 60, precio: 8000, sena: 8000, detalle: "", recursos: [] }));
    await x.aviso(mp.paga(b.id, 10000).id); await termino();
    expect([(await x.turno()).estado, (await x.cobro()).estado, (await x.cobro()).monto]).toEqual(["reservado", "pagado", 10000]);
    await expect(x.abrir((c) => guardarServicio(c, { id: x.servicioId, nombre: "Limpieza", duracionMin: 60, precio: 5000, detalle: "", recursos: [] }))).rejects.toMatchObject({ codigo: "dato_invalido" });
    expect(meta.mandados.at(-1)!.text.body).toMatch(/seña de \$\s10\.000/);
  });
});
it("el total de señas del resumen es la suma de lo que quedó cobrado: ni devueltas, ni anuladas, ni las de otro mes", async () => {
  const x = await conSenas(), bea = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
  await x.retener("10:00"); await x.aviso(mp.paga((await x.cobro()).id, 10000).id);
  await x.retener("11:00", bea); await x.abrir(async (c) => cobrarAMano(c, (await x.turno()).id));
  await x.retener("12:00"); const d = await x.cobro(); const p = mp.paga(d.id, 10000); await x.aviso(p.id);
  Object.assign(p, { status: "refunded", transaction_amount_refunded: 10000 }); await x.aviso(p.id);
  await x.retener("13:00", bea); await x.abrir(async (c) => cambiarEstadoTurno(c, (await x.turno()).id, "cancelado"));
  await termino();
  const hoy = lunesDe(dia(new Date())), una = async (l: string) => (await x.abrir((c) => resumen(c, l, ZONA))).semana.senas;
  const { rows: [s] } = await admin.query("select count(*)::int as n, sum(monto) as plata from cobro where negocio_id = $1 and estado = 'pagado'", [x.id]);
  expect(await una(hoy)).toEqual({ n: s.n, plata: Number(s.plata) }); expect(s.n).toBe(2);
  await admin.query("update cobro set pagado_en = pagado_en - interval '7 days', creado_en = creado_en - interval '15 days' where negocio_id = $1", [x.id]);
  await admin.query("update cuenta_cobro set creado_en = creado_en - interval '15 days' where negocio_id = $1", [x.id]);
  expect((await una(sumarDias(hoy, -7)))?.n).toBe(2); expect(await una(hoy)).toEqual({ n: 0, plata: 0 });
});
