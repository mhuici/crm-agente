import { describe, expect, it } from "vitest";
import type { Bloqueo, Horario, Turno } from "@/lib/dominio/agenda";
import { deLocal, ZONA } from "@/lib/fechas";
import { diaPedido, lunesDe, nombreSemana, sumarDias } from "@/app/n/[negocio]/agenda/dias";
import { armarVista, enCarriles, loCerrado } from "@/app/n/[negocio]/agenda/vista";

const recursos = [{ id: "ana", nombre: "Ana", activo: true }, { id: "juan", nombre: "Juan", activo: true }, { id: "eva", nombre: "Eva", activo: false }];
let n = 0;
const turno = (recurso_id: string, desde: string, hasta: string, estado: Turno["estado"] = "reservado"): Turno => ({ id: `t${++n}`, titulo: "Corte", inicio: deLocal(desde), fin: deLocal(hasta), estado, origen: "persona", recurso_id, recurso: recursos.find((r) => r.id === recurso_id)!.nombre, contacto_id: "k", contacto: "Clienta", servicio_id: "s" });
const horario = (recurso_id: string, dia: number, desde: string, hasta: string): Horario => ({ id: "h", recurso_id, dia, desde, hasta });
const ver = (d: Partial<Parameters<typeof armarVista>[0]>) => armarVista({ dias: ["2027-01-04"], zona: ZONA, recursos, quien: "", turnos: [], telefonos: new Map(), horarios: [], bloqueos: [], ...d });

describe("fechas de la agenda", () => {
  it("cruza meses y años", () => {
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect([lunesDe("2027-01-03"), lunesDe("2027-01-04")]).toEqual(["2026-12-28", "2027-01-04"]);
    expect(nombreSemana("2026-12-28")).toBe("28 de diciembre al 3 de enero");
  });
  it.each(["2026-02-31", "hoy", "", undefined, ["2026-01-01"], "0001-01-01", "2199-01-01"])("%j no es un día: queda hoy", (d) => expect(diaPedido(d, "2026-12-29")).toBe("2026-12-29"));
  it("acepta uno que sí", () => expect(diaPedido("2027-02-28", "2026-12-29")).toBe("2027-02-28"));
});

describe("dibujo de la agenda", () => {
  it("lo cerrado es lo que queda entre los tramos", () => {
    expect(loCerrado([[960, 1200], [540, 780]])).toEqual([[0, 540], [780, 960], [1200, 1440]]);
    expect(loCerrado([])).toEqual([[0, 1440]]);
    expect(loCerrado([[0, 700], [600, 1440]])).toEqual([]);
  });
  it("lo que se encima va lado a lado, lo que solo se toca no", () => {
    const r = enCarriles([{ desde: 0, hasta: 60 }, { desde: 30, hasta: 90 }, { desde: 60, hasta: 120 }, { desde: 120, hasta: 180 }]);
    expect(r.map((x) => [x.carril, x.carriles])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]]);
  });
  it("de un día, una columna por persona; quien está en pausa aparece solo si tiene turnos", () => {
    expect(ver({}).columnas.map((c) => c.titulo)).toEqual(["Ana", "Juan"]);
    expect(ver({ turnos: [turno("eva", "2027-01-04T10:00", "2027-01-04T11:00")] }).columnas.map((c) => c.titulo)).toEqual(["Ana", "Juan", "Eva"]);
    expect(ver({ quien: "juan", turnos: [turno("ana", "2027-01-04T10:00", "2027-01-04T11:00")] }).dias[0].filas).toEqual([]);
  });
  it("un turno que cruza la medianoche se ve en los dos días", () => {
    const v = ver({ dias: ["2027-01-04", "2027-01-05"], turnos: [turno("ana", "2027-01-04T23:30", "2027-01-05T00:30")] });
    expect(v.columnas.map((c) => c.turnos.map((t) => [t.desde, t.hasta]))).toEqual([[[1410, 1440]], [[0, 30]]]);
    expect(v.dias.map((d) => d.filas.length)).toEqual([1, 1]);
    expect([v.desde, v.hasta]).toEqual([0, 1440]);
  });
  it("los cancelados van aparte y los bloqueos del día entero se dicen así", () => {
    const b: Bloqueo = { id: "b", recurso_id: null, recurso: null, inicio: deLocal("2027-01-04T00:00"), fin: deLocal("2027-01-05T00:00"), motivo: "" };
    const v = ver({ turnos: [turno("ana", "2027-01-04T10:00", "2027-01-04T11:00", "cancelado")], bloqueos: [b], horarios: [horario("ana", 1, "09:00:00", "13:30:00")] });
    expect(v.cancelados).toHaveLength(1);
    expect(v.columnas.every((c) => !c.turnos.length && c.bloqueos.length === 1)).toBe(true);
    expect(v.dias[0].filas).toMatchObject([{ motivo: "Bloqueado", cuando: "Todo el día, todo el negocio" }]);
    expect([v.desde, v.hasta]).toEqual([540, 840]);
  });
});
