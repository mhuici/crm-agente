import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conNegocio } from "@/lib/base";
import { bloqueos, crearBloqueo, guardarHorarios, guardarRecurso, guardarRitmo, guardarServicio, horarios, huecos, pausar, quitarBloqueo, recursos, reservar, servicios } from "@/lib/dominio/agenda";
import { crearContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar, verNegocio } from "@/lib/dominio/negocios";
import { revisarTramos } from "@/lib/dominio/tramos";
import { deLocal, dia, local } from "@/lib/fechas";
import { cuando } from "@/app/n/[negocio]/ajustes/agenda/cuando";
import { escribirPrecio, leerPrecio } from "@/app/n/[negocio]/ajustes/agenda/precio";
import { negocio, persona } from "./base";

const lunes = (() => { const d = new Date(Date.now() + 7 * 864e5); while (new Date(`${dia(d)}T12:00:00Z`).getUTCDay() !== 1) d.setTime(d.getTime() + 864e5); return dia(d); })();
const corte = { nombre: "Corte", duracionMin: 60, precio: 12000, detalle: "", recursos: [] as string[] };

describe("tramos de un día", () => {
  it.each([
    [["09:00", "13:00"], ["16:00", "20:00"], null], [["16:00", "20:00"], ["09:00", "16:00"], null], [["20:00", "00:00"], ["00:00", "02:00"], null],
    [["09:00", "13:00"], ["12:59", "20:00"], "se pisa"], [["09:00", "20:00"], ["10:00", "11:00"], "se pisa"], [["22:00", "00:00"], ["23:00", "24:00"], "se pisa"],
    [["22:00", "02:00"], ["09:00", "10:00"], "medianoche"], [["09:00", "09:00"], ["10:00", "11:00"], "terminar después"], [["09:00", ""], ["10:00", "11:00"], "Falta"], [["9:00", "25:00"], ["10:00", "11:00"], "Falta"],
  ])("%j y %j: %s", (a, b, esperado) => {
    const r = revisarTramos([a, b].map(([desde, hasta]) => ({ desde, hasta })));
    if (esperado) expect(r).toContain(esperado); else expect(r).toBeNull();
  });
});

describe("precio escrito a mano", () => {
  it.each([["38.000", 38000], ["$ 38.000,50", 38000.5], ["38000", 38000], ["1.250.000", 1250000], ["0", 0], ["", null], ["38.5", NaN], ["3.80.00", NaN], ["-5", NaN], ["gratis", NaN]])("%s", (a, b) => expect(leerPrecio(a)).toEqual(b));
  it("vuelve a leer lo que muestra", () => { for (const n of [38000, 9500.5, null]) expect(leerPrecio(escribirPrecio(n))).toBe(n); });
});

describe("ajustes de la agenda", () => {
  it("arma una agenda desde cero y ofrece lo que corresponde", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [{ id: agenda }] = await recursos(c);
      const juan = await guardarRecurso(c, { nombre: " Juan " });
      const id = await guardarServicio(c, { ...corte, recursos: [juan, juan] });
      await guardarHorarios(c, juan, [{ dia: 1, desde: "16:00", hasta: "18:00" }, { dia: 1, desde: "09:00", hasta: "11:00" }, { dia: 2, desde: "22:00", hasta: "00:00" }]);
      await guardarHorarios(c, agenda, [{ dia: 1, desde: "09:00", hasta: "20:00" }]);
      await guardarRitmo(c, { paso: 60, anticipacion: 0 });
      const ver = async () => (await huecos(c, { servicioId: id, desde: lunes, hasta: lunes })).map((h) => `${h.recurso} ${local(h.inicio).slice(11)}`);
      expect(await ver()).toEqual(["Juan 09:00", "Juan 10:00", "Juan 16:00", "Juan 17:00"]);
      expect((await horarios(c)).find((h) => h.dia === 2)?.hasta).toBe("24:00:00");
      // Guardar de nuevo reemplaza, no suma. Sin nadie marcado, lo hace cualquiera.
      await guardarHorarios(c, juan, [{ dia: 1, desde: "09:00", hasta: "10:00" }]);
      await guardarServicio(c, { ...corte, id, duracionMin: 600 });
      expect(await ver()).toEqual(["Agenda 09:00", "Agenda 10:00"]);
      expect(await servicios(c)).toMatchObject([{ id, duracion_min: 600, recursos: [] }]);
    });
  });
  it("rechaza lo que no va y no deja nada a medias", async () => {
    const a = await negocio(), b = await negocio();
    const ajeno = await b.abrir(async (c) => ({ servicio: await guardarServicio(c, corte), recurso: (await recursos(c))[0].id }));
    await a.abrir(async (c) => {
      const [{ id: r }] = await recursos(c);
      const id = await guardarServicio(c, corte);
      await guardarHorarios(c, r, [{ dia: 1, desde: "09:00", hasta: "13:00" }]);
      for (const mal of [{ nombre: " " }, { duracionMin: 0 }, { duracionMin: 30.5 }, { duracionMin: NaN }, { precio: -1 }, { precio: NaN }]) await expect(guardarServicio(c, { ...corte, nombre: "Otro", ...mal }), JSON.stringify(mal)).rejects.toMatchObject({ codigo: "dato_invalido" });
      await expect(guardarServicio(c, { ...corte, nombre: "CORTE" })).rejects.toMatchObject({ codigo: "nombre_repetido" });
      await expect(guardarRecurso(c, { nombre: "agenda" })).rejects.toMatchObject({ codigo: "nombre_repetido" });
      await expect(guardarHorarios(c, r, [{ dia: 1, desde: "09:00", hasta: "13:00" }, { dia: 1, desde: "12:00", hasta: "15:00" }])).rejects.toMatchObject({ codigo: "dato_invalido", message: expect.stringMatching(/^Lunes: .*se pisa/) });
      await expect(guardarHorarios(c, r, [{ dia: 7, desde: "09:00", hasta: "13:00" }])).rejects.toMatchObject({ codigo: "dato_invalido" });
      for (const mal of [{ paso: 0, anticipacion: 0 }, { paso: 30, anticipacion: -1 }, { paso: NaN, anticipacion: 0 }]) await expect(guardarRitmo(c, mal)).rejects.toMatchObject({ codigo: "dato_invalido" });
      // De otro negocio, o que no existe
      for (const x of [ajeno.recurso, randomUUID(), "1"]) {
        await expect(guardarServicio(c, { ...corte, id, recursos: [x] })).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(guardarRecurso(c, { id: x, nombre: "Mío" })).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(guardarHorarios(c, x, [])).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(pausar(c, "recurso", x, false)).rejects.toMatchObject({ codigo: "no_esta" });
        await expect(crearBloqueo(c, { recursoId: x, inicio: new Date(), fin: new Date(Date.now() + 1000), motivo: "" })).rejects.toMatchObject({ codigo: "no_esta" });
      }
      await expect(guardarServicio(c, { ...corte, nombre: "Mío", id: ajeno.servicio })).rejects.toMatchObject({ codigo: "no_esta" });
      expect(await horarios(c)).toHaveLength(1);
      expect(await servicios(c)).toHaveLength(1);
    });
    await b.abrir(async (c) => { expect((await recursos(c))[0]).toMatchObject({ nombre: "Agenda", activo: true }); expect((await servicios(c))[0].nombre).toBe("Corte"); });
  });
  it("bloquear y pausar avisan cuántos turnos quedan, y no los tocan", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [{ id: r }] = await recursos(c), otro = await guardarRecurso(c, { nombre: "Juan" });
      const id = await guardarServicio(c, corte), k = await crearContacto(c, { nombre: "Ana" });
      await reservar(c, { servicioId: id, contactoId: k.id, recursoId: r, inicio: deLocal(`${lunes}T10:00`), origen: "persona", aunqueNoEsteLibre: true });
      const d = { inicio: deLocal(`${lunes}T00:00`), fin: new Date(deLocal(`${lunes}T00:00`).getTime() + 864e5), motivo: "Feriado" };
      expect((await crearBloqueo(c, { ...d, recursoId: otro })).turnos).toBe(0);
      const b = await crearBloqueo(c, d);
      expect(b.turnos).toBe(1);
      expect((await bloqueos(c, { desde: d.inicio, hasta: d.fin })).map((x) => x.recurso).sort()).toEqual(["Juan", null]);
      expect(await bloqueos(c, { desde: d.fin })).toEqual([]);
      await quitarBloqueo(c, b.id);
      await expect(quitarBloqueo(c, b.id)).rejects.toMatchObject({ codigo: "no_esta" });
      for (const mal of [{ fin: d.inicio }, { inicio: new Date(NaN) }, { fin: new Date(d.inicio.getTime() + 400 * 864e5) }]) await expect(crearBloqueo(c, { ...d, ...mal })).rejects.toMatchObject({ codigo: "dato_invalido" });
      expect(await pausar(c, "recurso", r, false)).toBe(1);
      expect(await pausar(c, "servicio", id, false)).toBe(1);
      expect(await servicios(c)).toEqual([]);
    });
  });
  it("el equipo no cambia nada de esto", async () => {
    const a = await negocio(), e = await persona();
    await aceptarInvitacion(e, await a.abrir((c) => invitar(c, "equipo")));
    const { r, s } = await a.abrir(async (c) => ({ r: (await recursos(c))[0].id, s: await guardarServicio(c, corte) }));
    await conNegocio(e, a.id, async (c) => {
      const ahora = new Date(), fin = new Date(Date.now() + 36e5);
      const b = (await a.abrir((x) => crearBloqueo(x, { inicio: ahora, fin, motivo: "" }))).id;
      for (const f of [() => guardarServicio(c, corte), () => guardarRecurso(c, { nombre: "X" }), () => pausar(c, "recurso", r, false), () => pausar(c, "servicio", s, false), () => guardarHorarios(c, r, []), () => crearBloqueo(c, { inicio: ahora, fin, motivo: "" }), () => quitarBloqueo(c, b), () => guardarRitmo(c, { paso: 15, anticipacion: 0 })])
        await expect(f(), String(f)).rejects.toMatchObject({ codigo: "sin_permiso" });
      expect((await verNegocio(c)).paso_turnos_min).toBe(30);
    });
  });
});

describe("cómo se lee un bloqueo", () => {
  const anio = Number(dia(new Date()).slice(0, 4)), d = (s: string) => deLocal(`${anio}-${s}`);
  it("día entero, varios días y un rato", () => {
    expect(cuando(d("03-10T00:00"), d("03-11T00:00"))).toMatch(/10 mar, todo el día$/);
    expect(cuando(d("03-10T00:00"), d("03-13T00:00"))).toMatch(/10 mar al .*12 mar$/);
    expect(cuando(d("03-10T09:00"), d("03-10T13:00"))).toMatch(/10 mar, 09:00 a 13:00$/);
    expect(cuando(d("03-10T09:00"), d("03-11T13:00"))).toMatch(/10 mar 09:00 al .*11 mar 13:00$/);
  });
});
