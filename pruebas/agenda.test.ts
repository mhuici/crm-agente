import { describe, expect, it } from "vitest";
import { cambiarEstadoTurno, huecos, recursos, reprogramar, reservar, turnosDe } from "@/lib/dominio/agenda";
import { crearContacto } from "@/lib/dominio/contactos";
import { deLocal, dia, local } from "@/lib/fechas";
import { negocio } from "./base";

/** El próximo lunes que cae al menos dentro de una semana. */
const lunes = (() => { const d = new Date(Date.now() + 7 * 864e5); while (new Date(`${dia(d)}T12:00:00Z`).getUTCDay() !== 1) d.setTime(d.getTime() + 864e5); return dia(d); })();

async function estetica() {
  const a = await negocio("estetica");
  return { ...a, ...(await a.abrir(async (c) => {
    const [r] = await recursos(c);
    await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, 1, '10:00', '13:00')", [a.id, r.id]);
    const [s] = await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000) returning id", [a.id]);
    return { recursoId: r.id, servicioId: s.id, ana: (await crearContacto(c, { nombre: "Ana" })).id, bea: (await crearContacto(c, { nombre: "Bea" })).id };
  })) };
}
const horas = (hs: { inicio: Date }[]) => hs.map((h) => local(h.inicio).slice(11));

describe("agenda", () => {
  it("ofrece solo lo que entra en el horario, en hora argentina", async () => {
    const e = await estetica();
    const hs = await e.abrir((c) => huecos(c, { servicioId: e.servicioId, desde: lunes, hasta: lunes }));
    expect(horas(hs)).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00"]);
    expect(hs[0].inicio.toISOString()).toBe(`${lunes}T13:00:00.000Z`);
  });

  it("no ofrece lo ocupado ni lo bloqueado, y un cancelado libera el lugar", async () => {
    const e = await estetica();
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.servicioId, contactoId: e.ana, inicio: deLocal(`${lunes}T10:00`), origen: "persona" });
      const ver = async () => horas(await huecos(c, { servicioId: e.servicioId, desde: lunes, hasta: lunes }));
      expect(await ver()).toEqual(["11:00", "11:30", "12:00"]);
      await c.q("insert into bloqueo (negocio_id, inicio, fin) values ($1, $2, $3)", [e.id, deLocal(`${lunes}T12:00`), deLocal(`${lunes}T12:30`)]);
      expect(await ver()).toEqual(["11:00"]);
      await cambiarEstadoTurno(c, t.id, "cancelado");
      expect(await ver()).toEqual(["10:00", "10:30", "11:00"]);
    });
  });

  it("el error de la demo: dos personas piden el mismo turno y solo una lo consigue", async () => {
    const e = await estetica();
    const pedir = (contactoId: string) => e.abrir((c) => reservar(c, { servicioId: e.servicioId, contactoId, inicio: deLocal(`${lunes}T10:00`), origen: "atencion" }));
    await pedir(e.ana);
    await expect(pedir(e.bea)).rejects.toMatchObject({ codigo: "turno_no_disponible" });
  });

  it("aunque lo pidan en el mismo instante", async () => {
    const e = await estetica();
    const inicio = deLocal(`${lunes}T11:00`);
    const r = await Promise.allSettled([e.ana, e.bea, e.ana, e.bea].map((contactoId) => e.abrir((c) => reservar(c, { servicioId: e.servicioId, contactoId, inicio, origen: "atencion" }))));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of r) if (x.status === "rejected") expect(["turno_ocupado", "turno_no_disponible"]).toContain(x.reason.codigo);
  });

  it("ni forzando desde la pantalla se encima, y el resto de la operación sigue viva", async () => {
    const e = await estetica();
    await e.abrir(async (c) => {
      const d = { servicioId: e.servicioId, inicio: deLocal(`${lunes}T20:00`), origen: "persona", aunqueNoEsteLibre: true } as const;
      await reservar(c, { ...d, contactoId: e.ana });
      await expect(reservar(c, { ...d, contactoId: e.bea, inicio: deLocal(`${lunes}T20:30`) })).rejects.toMatchObject({ codigo: "turno_ocupado" });
      expect(await turnosDe(c, e.ana)).toHaveLength(1);
    });
  });

  it("reprograma sobre su propio horario y rechaza uno fuera de hora", async () => {
    const e = await estetica();
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.servicioId, contactoId: e.ana, inicio: deLocal(`${lunes}T10:00`), origen: "persona" });
      const n = await reprogramar(c, t.id, deLocal(`${lunes}T10:30`));
      expect([local(n.inicio), local(n.fin)]).toEqual([`${lunes}T10:30`, `${lunes}T11:30`]);
      await expect(reprogramar(c, t.id, deLocal(`${lunes}T22:00`))).rejects.toMatchObject({ codigo: "turno_no_disponible" });
    });
  });
});
