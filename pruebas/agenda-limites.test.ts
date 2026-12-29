import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/base";
import { cambiarEstadoTurno, crearTarea, huecos, marcarTarea, recursos, reprogramar, reservar, tareas, turnosDe, verTurno } from "@/lib/dominio/agenda";
import { crearContacto } from "@/lib/dominio/contactos";
import { deLocal, dia, local } from "@/lib/fechas";
import { negocio } from "./base";

/** El próximo lunes que cae al menos dentro de una semana, y los días que siguen. */
const lunes = (() => { const d = new Date(Date.now() + 7 * 864e5); while (new Date(`${dia(d)}T12:00:00Z`).getUTCDay() !== 1) d.setTime(d.getTime() + 864e5); return dia(d); })();
const mas = (n: number) => new Date(Date.parse(`${lunes}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const martes = mas(1);
const horas = (hs: { inicio: Date }[]) => hs.map((h) => local(h.inicio).slice(11));

type Tramos = [dia: number, desde: string, hasta: string][];
/** Dos agendas, Ana y Juan, con el mismo horario, y un servicio que hacen las dos. */
async function armar(tramos: Tramos = [[1, "10:00", "13:00"]], duracion = 60) {
  const a = await negocio("estetica");
  const d = await a.abrir(async (c) => {
    const [{ id: ana }] = await recursos(c);
    await c.q("update recurso set nombre = 'Ana' where id = $1", [ana]);
    const [{ id: juan }] = await c.q<{ id: string }>("insert into recurso (negocio_id, nombre) values ($1, 'Juan') returning id", [a.id]);
    for (const r of [ana, juan]) for (const t of tramos) await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, $3, $4, $5)", [a.id, r, ...t]);
    const servicio = async (nombre: string, min: number, quienes: string[] = []) => {
      const [{ id }] = await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min) values ($1, $2, $3) returning id", [a.id, nombre, min]);
      for (const r of quienes) await c.q("insert into servicio_recurso (negocio_id, servicio_id, recurso_id) values ($1, $2, $3)", [a.id, id, r]);
      return id;
    };
    return { ana, juan, corte: await servicio("Corte", duracion), soloAna: await servicio("Color", duracion, [ana]), k: (await crearContacto(c, { nombre: "Clienta" })).id };
  });
  const libres = (c: Ctx, desde: string, hasta = desde, o: { servicioId?: string; recursoId?: string; excepto?: string } = {}) => huecos(c, { servicioId: d.corte, recursoId: d.ana, desde, hasta, ...o });
  return { ...a, ...d, libres };
}
const forzar = { origen: "persona", aunqueNoEsteLibre: true } as const;

describe("horarios que se tocan", () => {
  it("dos tramos seguidos son uno: un turno puede empezar en el primero y terminar en el segundo", async () => {
    const e = await armar([[1, "10:00", "11:00"], [1, "11:00", "12:00"]]);
    expect(horas(await e.abrir((c) => e.libres(c, lunes)))).toEqual(["10:00", "10:30", "11:00"]);
  });
  it("con un corte en el medio, no", async () => {
    const e = await armar([[1, "10:00", "11:00"], [1, "11:30", "12:30"]]);
    expect(horas(await e.abrir((c) => e.libres(c, lunes)))).toEqual(["10:00", "11:30"]);
  });
  it("dos tramos pisados no repiten horarios", async () => {
    const e = await armar([[1, "10:00", "12:00"], [1, "11:00", "13:00"]]);
    expect(horas(await e.abrir((c) => e.libres(c, lunes)))).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00"]);
  });
  it("cruza la medianoche solo si al día siguiente también atiende", async () => {
    const e = await armar([[1, "22:00", "24:00"], [2, "00:00", "01:00"], [3, "23:00", "24:00"]]);
    await e.abrir(async (c) => {
      expect(horas(await e.libres(c, lunes))).toEqual(["22:00", "22:30", "23:00", "23:30"]);
      expect(horas(await e.libres(c, martes))).toEqual(["00:00"]);
      expect(horas(await e.libres(c, mas(2)))).toEqual(["23:00"]);
      // Pedir los dos días juntos da lo mismo que pedirlos por separado.
      expect(await e.libres(c, lunes, martes)).toHaveLength(5);
      const t = await reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T23:30`), recursoId: e.ana, origen: "atencion" });
      expect(local(t.fin)).toBe(`${martes}T00:30`);
      expect(horas(await e.libres(c, lunes, martes))).toEqual(["22:00", "22:30"]);
    });
  });
  it("un servicio más largo que el día no entra", async () => {
    const e = await armar([[1, "10:00", "13:00"]], 240);
    expect(await e.abrir((c) => e.libres(c, lunes))).toEqual([]);
  });
});

describe("fuera de paso", () => {
  it("no toma un horario que no ofreció, y una persona sí puede ponerlo", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const d = { servicioId: e.corte, contactoId: e.k, recursoId: e.ana, inicio: deLocal(`${lunes}T10:10`) };
      await expect(reservar(c, { ...d, origen: "atencion" })).rejects.toMatchObject({ codigo: "turno_no_disponible" });
      await reservar(c, { ...d, ...forzar });
      // Quedó ocupado de 10:10 a 11:10: lo primero que sigue entrando es 11:30.
      expect(horas(await e.libres(c, lunes))).toEqual(["11:30", "12:00"]);
    });
  });
  it("los segundos no tapan el turno de al lado", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.corte, contactoId: e.k, recursoId: e.ana, inicio: new Date(deLocal(`${lunes}T10:00`).getTime() + 30_500), ...forzar });
      expect(t.inicio).toEqual(deLocal(`${lunes}T10:00`));
      expect(horas(await e.libres(c, lunes))[0]).toBe("11:00");
    });
  });
  it("rechaza fechas que no son, sin romper la operación", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      for (const mala of ["2027-02-31", "31/12/2026", "0000-01-01", ""]) await expect(e.libres(c, mala)).rejects.toMatchObject({ codigo: "dato_invalido" });
      const t = await reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T10:00`), origen: "persona" });
      for (const mala of [new Date(NaN), new Date("2206-01-05T13:00:00Z")]) {
        await expect(reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: mala, ...forzar })).rejects.toMatchObject({ codigo: "dato_invalido" });
        await expect(reprogramar(c, t.id, mala, { aunqueNoEsteLibre: true })).rejects.toMatchObject({ codigo: "dato_invalido" });
      }
      expect(await e.libres(c, martes, lunes)).toEqual([]);
      expect(await turnosDe(c, e.k)).toHaveLength(1);
    });
  });
});

describe("quién atiende", () => {
  it("una agenda en pausa no ofrece ni toma turnos, tampoco forzando", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T10:00`), recursoId: e.juan, origen: "persona" });
      await c.q("update recurso set activo = false where id = $1", [e.ana]);
      expect(await e.libres(c, lunes)).toEqual([]);
      const d = { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T11:00`) };
      await expect(reservar(c, { ...d, recursoId: e.ana, origen: "atencion" })).rejects.toMatchObject({ codigo: "turno_no_disponible" });
      await expect(reservar(c, { ...d, recursoId: e.ana, ...forzar })).rejects.toMatchObject({ codigo: "turno_no_disponible", message: expect.stringContaining("Ana está en pausa") });
      await expect(reprogramar(c, t.id, d.inicio, { recursoId: e.ana, aunqueNoEsteLibre: true })).rejects.toMatchObject({ codigo: "turno_no_disponible" });
      expect((await reservar(c, { ...d, ...forzar })).recurso).toBe("Juan");
    });
  });
  it("no pasa un turno a alguien que no hace ese servicio, tampoco forzando", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.soloAna, contactoId: e.k, inicio: deLocal(`${lunes}T10:00`), origen: "persona" });
      expect(t.recurso).toBe("Ana");
      for (const aunqueNoEsteLibre of [false, true]) await expect(reprogramar(c, t.id, deLocal(`${lunes}T11:00`), { recursoId: e.juan, aunqueNoEsteLibre })).rejects.toMatchObject({ codigo: "turno_no_disponible", message: expect.stringContaining("Juan no hace") });
      await expect(reservar(c, { servicioId: e.soloAna, contactoId: e.k, recursoId: e.juan, inicio: deLocal(`${lunes}T20:00`), ...forzar })).rejects.toMatchObject({ codigo: "turno_no_disponible" });
      expect(await verTurno(c, t.id)).toMatchObject({ recurso: "Ana", inicio: deLocal(`${lunes}T10:00`) });
    });
  });
  it("sin elegir a nadie, busca una agenda desocupada, también forzando", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const d = { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T21:00`), ...forzar };
      expect([(await reservar(c, d)).recurso, (await reservar(c, d)).recurso]).toEqual(["Ana", "Juan"]);
      await expect(reservar(c, d)).rejects.toMatchObject({ codigo: "turno_ocupado" });
    });
  });
});

describe("mover un turno que ya está", () => {
  it("conserva lo que duraba aunque el servicio haya cambiado o esté en pausa", async () => {
    const e = await armar([[1, "10:00", "13:00"]], 90);
    await e.abrir(async (c) => {
      const t = await reservar(c, { servicioId: e.corte, contactoId: e.k, recursoId: e.ana, inicio: deLocal(`${lunes}T10:00`), origen: "persona" });
      await c.q("update servicio set duracion_min = 30, activo = false where id = $1", [e.corte]);
      await expect(e.libres(c, lunes)).rejects.toMatchObject({ codigo: "no_esta" });
      expect(horas(await e.libres(c, lunes, lunes, { excepto: t.id }))).toEqual(["10:00", "10:30", "11:00", "11:30"]);
      await expect(reprogramar(c, t.id, deLocal(`${lunes}T12:00`))).rejects.toMatchObject({ codigo: "turno_no_disponible" });
      expect(local((await reprogramar(c, t.id, deLocal(`${lunes}T11:30`))).fin)).toBe(`${lunes}T13:00`);
      // Decir que es "excepto" un turno de otro servicio no saltea la pausa.
      await expect(e.libres(c, lunes, lunes, { servicioId: e.corte, excepto: randomUUID() })).rejects.toMatchObject({ codigo: "no_esta" });
    });
  });
  it("un cancelado no se mueve, y vuelve solo si su lugar sigue libre", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const d = { servicioId: e.corte, contactoId: e.k, recursoId: e.ana, inicio: deLocal(`${lunes}T10:00`), origen: "persona" } as const;
      const t = await reservar(c, d);
      await cambiarEstadoTurno(c, t.id, "cancelado");
      await expect(reprogramar(c, t.id, deLocal(`${lunes}T11:00`))).rejects.toMatchObject({ codigo: "turno_cerrado" });
      const otro = await reservar(c, d);
      await expect(cambiarEstadoTurno(c, t.id, "reservado")).rejects.toMatchObject({ codigo: "turno_ocupado" });
      await cambiarEstadoTurno(c, otro.id, "cancelado");
      expect((await cambiarEstadoTurno(c, t.id, "reservado")).estado).toBe("reservado");
      await expect(cambiarEstadoTurno(c, t.id, "inventado" as never)).rejects.toMatchObject({ codigo: "dato_invalido" });
    });
  });
});

describe("cosas de otro negocio", () => {
  it("no reserva, no mueve ni anota con nada ajeno", async () => {
    const e = await armar(), x = await armar();
    const ajeno = await x.abrir((c) => reservar(c, { servicioId: x.corte, contactoId: x.k, inicio: deLocal(`${lunes}T10:00`), origen: "persona" }));
    await e.abrir(async (c) => {
      const d = { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T10:00`) };
      for (const o of [forzar, { origen: "atencion" } as const]) for (const id of ["1", randomUUID()]) {
        await expect(reservar(c, { ...d, ...o, contactoId: id })).rejects.toMatchObject({ codigo: "no_esta" });
      }
      for (const o of [forzar, { origen: "atencion" } as const]) {
        await expect(reservar(c, { ...d, ...o, contactoId: x.k })).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(reservar(c, { ...d, ...o, recursoId: x.ana })).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(reservar(c, { ...d, ...o, recursoId: "Ana" })).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(reservar(c, { ...d, ...o, servicioId: x.corte })).rejects.toMatchObject({ codigo: "no_esta" });
      }
      const t = await reservar(c, { ...d, origen: "persona" });
      await expect(reprogramar(c, t.id, deLocal(`${lunes}T11:00`), { recursoId: x.ana, aunqueNoEsteLibre: true })).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(reprogramar(c, ajeno.id, deLocal(`${lunes}T11:00`))).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(cambiarEstadoTurno(c, ajeno.id, "cancelado")).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(e.libres(c, lunes, lunes, { servicioId: x.corte, excepto: ajeno.id })).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(crearTarea(c, { texto: "Llamar", vence: new Date(), contactoId: x.k, origen: "interno" })).rejects.toMatchObject({ codigo: "no_esta" });
      expect(await turnosDe(c, e.k)).toHaveLength(1);
    });
    expect((await x.abrir((c) => verTurno(c, ajeno.id))).estado).toBe("reservado");
  });
});

describe("todo a la vez", () => {
  const contar = (r: PromiseSettledResult<unknown>[]) => {
    for (const x of r) if (x.status === "rejected") expect(["turno_ocupado", "turno_no_disponible"], String(x.reason)).toContain(x.reason.codigo);
    return r.filter((x) => x.status === "fulfilled").length;
  };
  it.each([{ aunqueNoEsteLibre: false }, { aunqueNoEsteLibre: true }])("20 reservas simultáneas entran una por agenda ($aunqueNoEsteLibre)", async (o) => {
    const e = await armar();
    const pedir = () => e.abrir((c) => reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T10:00`), origen: "persona", ...o }));
    expect(contar(await Promise.allSettled(Array.from({ length: 20 }, pedir)))).toBe(2);
    expect((await e.abrir((c) => turnosDe(c, e.k))).map((t) => t.recurso).sort()).toEqual(["Ana", "Juan"]);
  });
  it("20 a la misma agenda, corridas media hora, no se enciman", async () => {
    const e = await armar();
    const pedir = (_: unknown, i: number) => e.abrir((c) => reservar(c, { servicioId: e.corte, contactoId: e.k, recursoId: e.ana, inicio: deLocal(`${lunes}T1${i % 2}:${i % 4 < 2 ? "00" : "30"}`), ...forzar }));
    expect(contar(await Promise.allSettled(Array.from({ length: 20 }, pedir)))).toBeGreaterThanOrEqual(1);
    const ts = (await e.abrir((c) => turnosDe(c, e.k))).reverse();
    for (let i = 1; i < ts.length; i++) expect(ts[i].inicio.getTime()).toBeGreaterThanOrEqual(ts[i - 1].fin.getTime());
  });
  it("cruzar dos turnos y reservar encima mientras tanto no traba nada", async () => {
    const e = await armar();
    const [a, b] = await e.abrir(async (c) => {
      const r = (recursoId: string, h: string) => reservar(c, { servicioId: e.corte, contactoId: e.k, recursoId, inicio: deLocal(`${lunes}T${h}`), origen: "persona" });
      return [await r(e.ana, "10:00"), await r(e.juan, "11:00")];
    });
    const r = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => e.abrir((c): Promise<unknown> => {
      if (i % 3 === 2) return reservar(c, { servicioId: e.corte, contactoId: e.k, inicio: deLocal(`${lunes}T10:30`), ...forzar });
      const [t, recursoId, h] = i % 2 ? [a, e.juan, "11:00"] : [b, e.ana, "10:00"];
      return reprogramar(c, t.id, deLocal(`${lunes}T${h}`), { recursoId, aunqueNoEsteLibre: true });
    })));
    contar(r);
  });
});

describe("tareas", () => {
  it("se marcan, se vuelven atrás y lo último hecho va primero", async () => {
    const e = await armar();
    await e.abrir(async (c) => {
      const t = (texto: string, h: number) => crearTarea(c, { texto, vence: new Date(Date.now() + h * 36e5), origen: "persona" });
      const [uno, dos, tres] = [await t("Uno", 3), await t("Dos", 1), await t("Tres", 2)];
      await c.q("update tarea set hecha_en = now() - interval '1 day' where id = $1", [uno]);
      await marcarTarea(c, dos, true);
      expect((await tareas(c, { conHechas: true })).map((x) => x.texto)).toEqual(["Tres", "Dos", "Uno"]);
      await marcarTarea(c, dos, false);
      expect((await tareas(c)).map((x) => x.id)).toEqual([dos, tres]);
      for (const id of ["1", randomUUID()]) await expect(marcarTarea(c, id, true)).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(crearTarea(c, { texto: "  ", vence: new Date(), origen: "persona" })).rejects.toMatchObject({ codigo: "dato_invalido" });
    });
  });
});
