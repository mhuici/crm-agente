import { local, ZONA } from "@/lib/fechas";

const fecha = (d: Date, zona: string) => new Intl.DateTimeFormat("es-AR", { timeZone: zona, weekday: "short", day: "numeric", month: "short", year: local(d, zona).slice(0, 4) === local(new Date(), zona).slice(0, 4) ? undefined : "numeric" }).format(d);

/** "jue, 1 ene" · "jue, 1 ene al vie, 9 ene" · "jue, 1 ene, 14:00 a 16:00". */
export function cuando(inicio: Date, fin: Date, zona = ZONA): string {
  const [a, b] = [local(inicio, zona), local(fin, zona)];
  if (a.endsWith("T00:00") && b.endsWith("T00:00")) {
    const [x, y] = [fecha(inicio, zona), fecha(new Date(fin.getTime() - 1), zona)];
    return x === y ? `${x}, todo el día` : `${x} al ${y}`;
  }
  const [ha, hb] = [a.slice(11), b.slice(11)];
  return a.slice(0, 10) === b.slice(0, 10) ? `${fecha(inicio, zona)}, ${ha} a ${hb}` : `${fecha(inicio, zona)} ${ha} al ${fecha(fin, zona)} ${hb}`;
}
