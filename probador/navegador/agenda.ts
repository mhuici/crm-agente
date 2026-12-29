import type { Ctx } from "../../src/lib/base";
import type { Hueco } from "../../src/lib/dominio/agenda";
import { ErrorNegocio, noEsta } from "../../src/lib/errores";
import { deLocal } from "../../src/lib/fechas";
import { leidoDe } from "./negocio";

const DIA = 864e5, mas = (f: string, n: number) => new Date(Date.parse(`${f}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const nada = (): never => { throw new Error("Eso no existe en la página de prueba"); };
export { nada as crearTarea };

/**
 * Los horarios libres, con las mismas reglas que `huecos` en src/lib/dominio/agenda.ts. Acá no hay turnos ni bloqueos.
 * pruebas/probador.test.ts compara las dos: si cambia una, tiene que cambiar la otra.
 */
export async function huecos(c: Ctx, f: { servicioId: string; desde: string; hasta: string; recursoId?: string; limite?: number; excepto?: string }): Promise<Hueco[]> {
  const n = leidoDe(c), { zona, paso_turnos_min: paso, anticipacion_min: antes } = n.negocio, s = n.servicios.find((x) => x.id === f.servicioId);
  if (!/^2\d{3}-\d{2}-\d{2}$/.test(f.desde) || !/^2\d{3}-\d{2}-\d{2}$/.test(f.hasta)) throw new ErrorNegocio("dato_invalido", "Las fechas van como AAAA-MM-DD.");
  if (!s) throw noEsta("El servicio");
  const hasta = f.hasta < mas(f.desde, 62) ? f.hasta : mas(f.desde, 62), dura = s.duracion_min * 6e4, desdeYa = Date.now() + antes * 6e4, r: Hueco[] = [];
  for (const recurso of n.recursos) {
    if (!recurso.activo || (f.recursoId !== undefined && recurso.id !== f.recursoId) || (s.recursos.length && !s.recursos.includes(recurso.id))) continue;
    const tramos: { d: string; abre: number; cierra: number }[] = [];
    // Un día de más: un turno puede empezar en un tramo y terminar en el del día siguiente.
    for (let d = f.desde; d <= mas(hasta, 1); d = mas(d, 1)) {
      const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
      for (const h of n.horarios) if (h.recurso_id === recurso.id && h.dia === dia) tramos.push({ d, abre: deLocal(`${d}T${h.desde.slice(0, 5)}`, zona).getTime(), cierra: deLocal(`${d}T${h.hasta.slice(0, 5)}`, zona).getTime() });
    }
    tramos.sort((a, b) => a.abre - b.abre);
    const juntos: [number, number][] = [];
    for (const { abre, cierra } of tramos) { const u = juntos.at(-1); if (u && abre <= u[1]) u[1] = Math.max(u[1], cierra); else juntos.push([abre, cierra]); }
    const empiezan = new Set(tramos.filter((t) => t.d <= hasta).flatMap((t) => { const xs: number[] = []; for (let i = t.abre; i < t.cierra; i += paso * 6e4) xs.push(i); return xs; }));
    for (const i of empiezan) if (i >= desdeYa && juntos.some(([a, b]) => a <= i && i + dura <= b)) r.push({ inicio: new Date(i), fin: new Date(i + dura), recurso_id: recurso.id, recurso: recurso.nombre });
  }
  return r.sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || a.recurso.toLowerCase().localeCompare(b.recurso.toLowerCase())).slice(0, f.limite ?? 500);
}
