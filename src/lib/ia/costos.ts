/** Costo estimado de la IA. Lo que vale es la factura de Anthropic: acá no entran impuestos ni los reintentos con otro modelo. */
interface Precio { entrada: number; salida: number; lectura: number; escritura: number }

/** USD por millón de tokens. Fuente: https://platform.claude.com/docs/en/about-claude/pricing. Escritura de caché: la de 5 minutos, que es la que usa nucleo.ts. */
export const PRECIOS_AL = "29/12/2026";
const PRECIOS: Record<string, Precio & { /** Precio de los pedidos que pasan de esa cantidad de tokens de entrada, contando la caché. */ largo?: Precio & { desde: number } }> = {
  "claude-opus-5-6": { entrada: 4, salida: 20, lectura: 0.2, escritura: 5 },
  "claude-sonnet-5-6": { entrada: 2, salida: 10, lectura: 0.1, escritura: 2.5 },
  "claude-haiku-5-5": { entrada: 0.1, salida: 0.5, lectura: 0.01, escritura: 0.125, largo: { desde: 100_000, entrada: 0.5, salida: 2.5, lectura: 0.05, escritura: 0.625 } },
};

export interface Uso { modelo: string; pedidos: number; entrada: number; salida: number; cache_lectura: number; cache_escritura: number }

/** En dólares, o null si no se conoce el precio de ese modelo: no es lo mismo que cero. */
export function costo(u: Uso): number | null {
  const p = Object.hasOwn(PRECIOS, u.modelo) ? PRECIOS[u.modelo] : null;
  if (!p) return null;
  // Los tokens vienen sumados, no por pedido: se mira el promedio.
  const x = p.largo && (u.entrada + u.cache_lectura + u.cache_escritura) / Math.max(u.pedidos, 1) > p.largo.desde ? p.largo : p;
  return (u.entrada * x.entrada + u.salida * x.salida + u.cache_lectura * x.lectura + u.cache_escritura * x.escritura) / 1e6;
}

/** Suma lo que tiene precio y nombra aparte los modelos que no. `usd` es null si ninguno tiene. */
export function sumar(usos: Uso[]): { usd: number | null; sinPrecio: string[] } {
  const con = usos.map(costo).filter((x) => x !== null), sinPrecio = [...new Set(usos.filter((u) => costo(u) === null).map((u) => u.modelo))];
  return { usd: con.length || !usos.length ? con.reduce((s, x) => s + x, 0) : null, sinPrecio };
}

export const dolares = (n: number) => (n > 0 && n < 0.01 ? "menos de US$ 0,01" : new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD" }).format(n));
export function escribirCosto(usos: Uso[]): string {
  const { usd, sinPrecio } = sumar(usos);
  const falta = sinPrecio.length ? `${sinPrecio.join(", ")}: sin precio conocido` : "";
  return [usd === null ? "" : dolares(usd), falta].filter(Boolean).join(" + ");
}
