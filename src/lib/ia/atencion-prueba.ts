import "server-only";
import type { Ctx } from "../base";
import { huecos } from "../dominio/agenda";
import { verCuenta } from "../dominio/cobros";
import { ErrorNegocio } from "../errores";
import { local } from "../fechas";
import { leerNegocio } from "./atencion";
import { pensar, type Decision, type Manos, type TurnoVisto } from "./atencion-cerebro";
import type { Llamar, SinIA } from "./nucleo";

/** Un turno que "reservó" en la prueba. Vive en el navegador: en la agenda no hay nada. */
export interface TurnoDePrueba { servicioId: string; recursoId: string; inicio: string; cancelado: boolean }
export interface Prueba { mensajes: { de: "cliente" | "negocio"; texto: string }[]; turnos: TurnoDePrueba[] }
type Virtual = TurnoVisto & { servicioId: string; recursoId: string; cancelado: boolean };

/**
 * El mismo agente con un cliente inventado. Lee la información, los precios y los horarios de verdad, y no guarda nada:
 * reservar solo mira que el horario esté libre.
 */
export async function probar(abrir: <T>(fn: (c: Ctx) => Promise<T>) => Promise<T>, d: Prueba, o: { llamar?: Llamar } = {}): Promise<{ decision: Decision; hizo: string[]; turnos: TurnoDePrueba[]; fallo?: SinIA }> {
  const n = await abrir(leerNegocio), espera = (await abrir(verCuenta))?.minutos_espera ?? 60, ahora = new Date();
  /** La seña también se simula: el enlace no lleva a ningún lado y no se le pregunta nada a Mercado Pago. */
  const sena = (servicioId: string, inicio: Date) => {
    const monto = n.servicios.find((s) => s.id === servicioId)?.sena;
    return monto ? { sena: { monto, pagada: false, enlace: "https://ejemplo.test/enlace-de-la-sena", hasta: new Date(Math.min(ahora.getTime() + espera * 6e4, inicio.getTime())) } } : {};
  };
  const turnos = d.turnos.flatMap((t, i): Virtual[] => {
    const s = n.servicios.find((x) => x.id === t.servicioId), r = n.recursos.find((x) => x.id === t.recursoId), inicio = new Date(t.inicio);
    return s && r && inicio > ahora ? [{ ...t, id: `prueba${i}`, servicio: s.nombre, recurso: r.nombre, inicio, fin: new Date(inicio.getTime() + s.duracion_min * 6e4), ...sena(s.id, inicio) }] : [];
  });
  const libres: Manos["horarios"] = async (f) => (await abrir((c) => huecos(c, { ...f, excepto: undefined })))
    .filter((h) => !turnos.some((t) => !t.cancelado && t.id !== f.excepto && t.recursoId === h.recurso_id && t.inicio < h.fin && t.fin > h.inicio));
  const lugar = async (f: { servicioId: string; inicio: Date; recursoId?: string; excepto?: string }) => {
    const dia = local(f.inicio, n.negocio.zona).slice(0, 10);
    const h = (await libres({ ...f, desde: dia, hasta: dia })).find((x) => x.inicio.getTime() === f.inicio.getTime());
    if (!h) throw new ErrorNegocio("turno_no_disponible", "Ese horario no está disponible.");
    return { recursoId: h.recurso_id, recurso: h.recurso, inicio: h.inicio, fin: h.fin };
  };
  const nada = async () => {}, elDe = (id: string) => turnos.find((t) => t.id === id)!;
  const manos: Manos = {
    horarios: libres,
    async reservar(f) {
      const t: Virtual = { ...(await lugar(f)), id: `prueba${d.turnos.length + turnos.length}`, servicioId: f.servicioId, servicio: n.servicios.find((s) => s.id === f.servicioId)!.nombre, cancelado: false, ...sena(f.servicioId, f.inicio) };
      turnos.push(t);
      return t;
    },
    async reprogramar(id, inicio) { const t = elDe(id); return Object.assign(t, await lugar({ servicioId: t.servicioId, inicio, excepto: id })); },
    async cancelar(id) { elDe(id).cancelado = true; },
    anotar: nada, mover: nada, guardar: nada,
  };
  const r = await pensar({
    ...n, contacto: { nombre: "Cliente de prueba", telefono: null, etapaId: n.etapas[0]?.id ?? "", datos: {} },
    turnos: turnos.filter((t) => !t.cancelado), cancelados: turnos.filter((t) => t.cancelado), mensajes: d.mensajes.map((m) => ({ ...m, cuando: ahora })),
  }, manos, o);
  if (r.fallo?.codigo === "ia_sin_clave" || r.fallo?.codigo === "ia_config") throw r.fallo;
  return { decision: r.decision, hizo: r.hizo, fallo: r.fallo, turnos: turnos.map((t) => ({ servicioId: t.servicioId, recursoId: t.recursoId, inicio: t.inicio.toISOString(), cancelado: t.cancelado })) };
}
