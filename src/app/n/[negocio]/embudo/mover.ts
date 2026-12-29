export interface Tarjeta { id: string; nombre: string; valor: number | null; hace: string; proximo: { texto: string; vencio: boolean } | null }
export interface Columna { id: string; nombre: string; tipo: "abierta" | "ganada" | "perdida"; cantidad: number; suma: number; cantidadTotal: number; sumaTotal: number; tarjetas: Tarjeta[]; verMas: string | null }

export const hace = (dias: number) => dias < 1 ? "Desde hoy" : dias === 1 ? "Desde ayer" : `Hace ${dias} días`;

/** Cómo queda el tablero al pasar una tarjeta. Repetirlo no cambia nada: puede volver a aplicarse sobre lo que ya contestó el servidor. */
export function mover(cols: Columna[], { id, a }: { id: string; a: string }): Columna[] {
  const de = cols.find((c) => c.tarjetas.some((t) => t.id === id)), t = de?.tarjetas.find((x) => x.id === id);
  if (!de || !t || de.id === a || !cols.some((c) => c.id === a)) return cols;
  const contar = (c: Columna, n: 1 | -1) => ({ cantidad: c.cantidad + n, cantidadTotal: c.cantidadTotal + n, suma: c.suma + n * (t.valor ?? 0), sumaTotal: c.sumaTotal + n * (t.valor ?? 0) });
  return cols.map((c) => c === de ? { ...c, ...contar(c, -1), tarjetas: c.tarjetas.filter((x) => x !== t) } : c.id === a ? { ...c, ...contar(c, 1), tarjetas: [{ ...t, hace: hace(0) }, ...c.tarjetas] } : c);
}
