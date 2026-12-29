import type { Ctx } from "../../src/lib/base";
import type { Charla } from "../../src/lib/ia/atencion-cerebro";
import { PLANTILLAS } from "../../src/lib/dominio/plantillas";
import { cierre, type Tramo } from "../../src/lib/dominio/tramos";

/** Lo que se carga en la página. Queda en el navegador de quien la usa. */
export interface Ficha {
  nombre: string; rubro: string; info: string;
  servicios: { nombre: string; duracion: number; precio: number | null; sena: number | null; detalle: string }[];
  /** Un lugar por día, de domingo a sábado. */
  dias: Tramo[][];
  saber: { pregunta: string; respuesta: string }[];
}
export type Leido = Pick<Charla, "negocio" | "servicios" | "recursos" | "horarios" | "etapas" | "campos" | "saber">;

/** La ficha con la forma que el agente recibe en el CRM. */
export function leer(f: Ficha): Leido {
  // Las mismas plantillas del CRM; un rubro que no tiene la suya arranca con la general.
  const p = Object.values(PLANTILLAS).find((x) => x.rubro && x.rubro === f.rubro) ?? PLANTILLAS.vacia;
  return {
    negocio: { id: "prueba", nombre: f.nombre, rubro: f.rubro, info: f.info, zona: "America/Argentina/Buenos_Aires", agente_activo: true, tope_respuestas: 1000, paso_turnos_min: 30, anticipacion_min: 60 },
    servicios: f.servicios.filter((s) => s.nombre.trim()).map((s, i) => ({ id: `s${i}`, nombre: s.nombre.trim(), duracion_min: s.duracion, precio: s.precio, sena: s.sena, detalle: s.detalle, activo: true, recursos: [] })),
    recursos: [{ id: "agenda", nombre: "Agenda", activo: true }],
    horarios: f.dias.flatMap((ts, dia) => ts.map((t, i) => ({ id: `${dia}-${i}`, recurso_id: "agenda", dia, desde: `${t.desde}:00`, hasta: `${cierre(t.hasta)}:00` }))),
    etapas: p.etapas.map((e, i) => ({ id: `e${i}`, nombre: e.nombre, orden: i + 1, tipo: e.tipo ?? "abierta" }) as Leido["etapas"][number]),
    campos: p.campos.map((nombre, i) => ({ id: `c${i}`, nombre, orden: i + 1 }) as Leido["campos"][number]),
    saber: f.saber.filter((s) => s.pregunta.trim() && s.respuesta.trim()),
  };
}

/** En el CRM esto abre una transacción. Acá "la base" es lo que se cargó en la página. */
export const abrirCon = (n: Leido) => <T,>(fn: (c: Ctx) => Promise<T>): Promise<T> => fn({ rol: "implementador", negocioId: "prueba", leido: n } as unknown as Ctx);
export const leidoDe = (c: Ctx) => (c as unknown as { leido: Leido }).leido;
