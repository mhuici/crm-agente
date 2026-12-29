/** Horario de atención de un día, "HH:MM". Se usa igual en la pantalla (avisa mientras se escribe) y en el servidor (rechaza). */
export interface Tramo { desde: string; hasta: string }
export const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Las 00:00 como cierre son el final del día, no el principio. */
export const cierre = (h: string) => (h === "00:00" ? "24:00" : h);

/** Qué hay que corregir en los tramos de un día, o null si están bien. Uno que empieza justo cuando termina el otro no se pisa. */
export function revisarTramos(ts: Tramo[]): string | null {
  for (const t of ts) {
    if (!HORA.test(t.desde) || !(HORA.test(t.hasta) || t.hasta === "24:00")) return "Falta completar una hora.";
    if (cierre(t.hasta) <= t.desde) return `De ${t.desde} a ${t.hasta} no va: tiene que terminar después de empezar. Si pasa la medianoche, poné hasta las 00:00 y el resto cargalo en el día siguiente.`;
  }
  const o = [...ts].sort((a, b) => a.desde.localeCompare(b.desde));
  const i = o.findIndex((t, n) => n > 0 && t.desde < cierre(o[n - 1].hasta));
  return i < 0 ? null : `De ${o[i - 1].desde} a ${o[i - 1].hasta} se pisa con de ${o[i].desde} a ${o[i].hasta}. Corregí uno de los dos.`;
}
