export const ZONA = "America/Argentina/Buenos_Aires";

/** "2026-12-29" y "2026-12-29T14:30" en la zona del negocio. */
export function local(d: Date, zona = ZONA): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const dia = (d: Date, zona = ZONA) => local(d, zona).slice(0, 10);

/** Convierte una hora escrita sin zona ("2026-12-29T14:30") en el instante que es en la zona del negocio. */
export function deLocal(s: string, zona = ZONA): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return new Date(NaN);
  const pedido = Date.parse(`${s}:00Z`);
  if (Number.isNaN(pedido)) return new Date(NaN);
  let t = pedido;
  const falta = () => pedido - Date.parse(`${local(new Date(t), zona)}:00Z`);
  for (let i = 0; i < 2; i++) t += falta();
  // Una hora que no existe porque ese día se adelanta el reloj es la que sigue, como en la base. En Chile es la medianoche: el día empezaría el día anterior.
  return new Date(t + Math.max(falta(), 0));
}
export const fechaLarga = (d: Date, zona = ZONA) => new Intl.DateTimeFormat("es-AR", { timeZone: zona, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
export const fechaCorta = (d: Date, zona = ZONA) => new Intl.DateTimeFormat("es-AR", { timeZone: zona, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
export const plata = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
