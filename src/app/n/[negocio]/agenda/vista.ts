import type { Bloqueo, Horario, Recurso, Sena, Turno } from "@/lib/dominio/agenda";
import { fechaCorta, local, plata } from "@/lib/fechas";
import { diaSemana, mayuscula, nombreCorto, nombreDia } from "./dias";

export interface TurnoV {
  id: string; contactoId: string; contacto: string; telefono: string | null; titulo: string; servicioId: string | null; recursoId: string; recurso: string;
  estado: Turno["estado"]; origen: Turno["origen"]; dia: string; hora: string; horaFin: string; cuando: string;
  /** Cómo está la seña, si se pidió. `espera`: el lugar sigue guardado, venció, o algo del pago lo tiene que mirar una persona. */
  sena?: { monto: string; estado: Sena["estado"]; aMano: boolean; enlace: string | null; revisar: string; espera: "guardado" | "vencio" | "revisar" | null; hasta: string } | null;
}
/** Minutos desde las 0 de ese día. Lo que se encima en una misma columna va en carriles. */
interface Lugar { desde: number; hasta: number; carril: number; carriles: number }
export interface Columna {
  clave: string; titulo: string; dia: string; recursoId: string | null; cerrado: [number, number][];
  /** `fondo`: vale para toda la columna. Si no, es de una sola persona y ocupa su carril. */
  bloqueos: (Lugar & { id: string; motivo: string; fondo: boolean })[]; turnos: (Lugar & { turno: TurnoV })[];
}
export interface DiaV { dia: string; titulo: string; filas: ({ tipo: "turno"; turno: TurnoV } | { tipo: "bloqueo"; id: string; motivo: string; cuando: string })[] }
export interface Vista { columnas: Columna[]; dias: DiaV[]; cancelados: TurnoV[]; desde: number; hasta: number; altoHora: number }

const FIN = 1440;
const reloj = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const aMinutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

/** Junta los tramos y devuelve lo que queda afuera. */
export function loCerrado(tramos: [number, number][]): [number, number][] {
  const r: [number, number][] = [];
  let fin = 0;
  for (const [a, b] of [...tramos].sort((x, y) => x[0] - y[0])) { if (a > fin) r.push([fin, a]); fin = Math.max(fin, b); }
  if (fin < FIN) r.push([fin, FIN]);
  return r;
}
/** Reparte en carriles lo que se encima. Lo que no se toca con nada usa todo el ancho. */
export function enCarriles<T extends { desde: number; hasta: number }>(xs: T[]): (T & Lugar)[] {
  const r: (T & Lugar)[] = [];
  let grupo: (T & Lugar)[] = [], fines: number[] = [];
  const cerrar = () => { for (const x of grupo) x.carriles = fines.length; r.push(...grupo); grupo = []; fines = []; };
  for (const x of [...xs].sort((a, b) => a.desde - b.desde || b.hasta - a.hasta)) {
    if (fines.every((f) => f <= x.desde)) cerrar();
    const libre = fines.findIndex((f) => f <= x.desde), carril = libre < 0 ? fines.length : libre;
    fines[carril] = x.hasta;
    grupo.push({ ...x, carril, carriles: 1 });
  }
  cerrar();
  return r;
}

/** `ahora` lo pasa la página para que todo lo que se ve sea del mismo momento. */
function senaDe(t: Turno, zona: string, ahora: Date): TurnoV["sena"] {
  if (!t.sena) return null;
  const { monto, estado, medio, enlace, revisar } = t.sena, vence = t.vence_en;
  return {
    monto: plata(monto), estado, aMano: medio === "manual", enlace, revisar, hasta: vence ? (local(vence, zona).slice(0, 10) === local(ahora, zona).slice(0, 10) ? `hoy ${local(vence, zona).slice(11)}` : fechaCorta(vence, zona)) : "",
    espera: t.estado !== "retenido" ? null : revisar ? "revisar" : vence && vence > ahora ? "guardado" : "vencio",
  };
}

export function armarVista(d: { dias: string[]; zona: string; recursos: Recurso[]; quien: string; turnos: Turno[]; telefonos: Map<string, string | null>; horarios: Horario[]; bloqueos: Bloqueo[]; ahora?: Date }): Vista {
  const suyo = (id: string | null) => !d.quien || id === null || id === d.quien;
  const enElDia = (dia: string, x: { inicio: Date; fin: Date }) => {
    const [a, b] = [local(x.inicio, d.zona), local(x.fin, d.zona)];
    const desde = a.slice(0, 10) < dia ? 0 : a.slice(0, 10) > dia ? FIN : aMinutos(a.slice(11)), hasta = b.slice(0, 10) > dia ? FIN : b.slice(0, 10) < dia ? 0 : aMinutos(b.slice(11));
    return hasta > desde ? { desde, hasta } : null;
  };
  const turnos = d.turnos.filter((t) => suyo(t.recurso_id)).map((t) => {
    const [a, b] = [local(t.inicio, d.zona), local(t.fin, d.zona)], dia = a.slice(0, 10);
    const turno: TurnoV = {
      id: t.id, contactoId: t.contacto_id, contacto: t.contacto, telefono: d.telefonos.get(t.contacto_id) ?? null, titulo: t.titulo, servicioId: t.servicio_id, recursoId: t.recurso_id, recurso: t.recurso, estado: t.estado, origen: t.origen, sena: senaDe(t, d.zona, d.ahora ?? new Date()),
      dia, hora: a.slice(11), horaFin: b.slice(11), cuando: `${mayuscula(nombreDia(dia))}, de ${a.slice(11)} a ${b.slice(11)}`,
    };
    return { turno, inicio: t.inicio, fin: t.fin };
  });
  const vivos = turnos.filter((t) => t.turno.estado !== "cancelado"), bloqueos = d.bloqueos.filter((b) => suyo(b.recurso_id));
  // De un día se ve una columna por persona; de la semana, una por día.
  const usados = new Set(vivos.map((t) => t.turno.recursoId));
  const quienes = d.recursos.filter((r) => suyo(r.id) && (r.activo || usados.has(r.id) || r.id === d.quien));
  const columna = (dia: string, titulo: string, rs: Recurso[], recursoId: string | null): Columna => {
    const ids = new Set(rs.map((r) => r.id)), varios = rs.length > 1;
    const bs = bloqueos.filter((b) => b.recurso_id === null || ids.has(b.recurso_id)).flatMap((b) => {
      const l = enElDia(dia, b), fondo = !varios || b.recurso_id === null, motivo = b.motivo || "Bloqueado";
      return l ? [{ ...l, id: b.id, fondo, motivo: fondo ? motivo : `${b.recurso}: ${motivo}` }] : [];
    });
    const ts = vivos.filter((t) => ids.has(t.turno.recursoId)).flatMap((t) => { const l = enElDia(dia, t); return l ? [{ ...l, turno: t.turno }] : []; });
    const repartido = enCarriles([...bs.filter((b) => !b.fondo), ...ts]);
    return {
      clave: `${dia}${recursoId ?? ""}`, titulo, dia, recursoId, turnos: repartido.filter((x) => "turno" in x),
      bloqueos: [...bs.filter((b) => b.fondo).map((b) => ({ ...b, carril: 0, carriles: 1 })), ...repartido.filter((x) => "motivo" in x)],
      cerrado: loCerrado(d.horarios.filter((h) => h.dia === diaSemana(dia) && ids.has(h.recurso_id)).map((h) => [aMinutos(h.desde), aMinutos(h.hasta)])),
    };
  };
  const columnas = d.dias.length === 1
    ? quienes.map((r) => columna(d.dias[0], r.nombre, [r], r.id))
    : d.dias.map((dia) => columna(dia, mayuscula(nombreCorto(dia)), quienes, quienes.length === 1 ? quienes[0].id : null));

  const lista: DiaV[] = d.dias.map((dia) => ({
    dia, titulo: mayuscula(nombreDia(dia)),
    filas: [
      ...vivos.flatMap((t) => { const l = enElDia(dia, t); return l ? [{ desde: l.desde, tipo: "turno" as const, turno: t.turno }] : []; }),
      ...bloqueos.flatMap((b) => {
        const l = enElDia(dia, b);
        return l ? [{ desde: l.desde, tipo: "bloqueo" as const, id: b.id, motivo: b.motivo || "Bloqueado", cuando: [l.desde === 0 && l.hasta === FIN ? "Todo el día" : `${reloj(l.desde)} a ${reloj(l.hasta % FIN)}`, b.recurso ?? "todo el negocio"].join(", ") }] : [];
      }),
    ].sort((a, b) => a.desde - b.desde || (a.tipo === "bloqueo" ? -1 : 1)),
  }));

  // Se dibuja desde la primera hasta la última hora que importa, y más alto si hay turnos cortos.
  const puntas = columnas.flatMap((c) => [...loCerrado(c.cerrado), ...c.turnos.map((t): [number, number] => [t.desde, t.hasta])]);
  const [desde, hasta] = puntas.length ? [Math.min(...puntas.map((p) => p[0])), Math.max(...puntas.map((p) => p[1]))] : [540, 1080];
  const corto = Math.min(60, ...columnas.flatMap((c) => c.turnos.map((t) => t.hasta - t.desde)));
  return {
    columnas, dias: lista, cancelados: turnos.filter((t) => t.turno.estado === "cancelado").map((t) => t.turno),
    desde: Math.floor(desde / 60) * 60, hasta: Math.ceil(hasta / 60) * 60, altoHora: Math.round(Math.min(Math.max(64, (60 / corto) * 24), 240)),
  };
}
