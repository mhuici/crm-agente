/** Cuentas con días sueltos ("2026-12-29"), sin horas ni zona. */
const medio = (dia: string) => new Date(`${dia}T12:00:00Z`);
export const sumarDias = (dia: string, n: number) => new Date(medio(dia).getTime() + n * 864e5).toISOString().slice(0, 10);
export const lunesDe = (dia: string) => sumarDias(dia, -((medio(dia).getUTCDay() + 6) % 7));
export const diaSemana = (dia: string) => medio(dia).getUTCDay();
const con = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", ...o }); return (dia: string) => f.format(medio(dia)).replace(",", ""); };
export const nombreDia = con({ weekday: "long", day: "numeric", month: "long" });
export const nombreCorto = con({ weekday: "short", day: "numeric" });
const sinSemana = con({ day: "numeric", month: "long" });
export const nombreSemana = (lunes: string) => `${sinSemana(lunes)} al ${sinSemana(sumarDias(lunes, 6))}`;
export const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** El día pedido en la dirección, o `hoy` si no es un día o queda a más de dos años (los turnos tampoco llegan). */
export function diaPedido(d: unknown, hoy: string): string {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return hoy;
  const t = medio(d).getTime();
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d || Math.abs(t - medio(hoy).getTime()) > 731 * 864e5 ? hoy : d;
}
