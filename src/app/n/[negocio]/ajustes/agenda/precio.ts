/** Lee un precio como se escribe acá: "38.000", "$ 38.000,50" y "38000" son lo mismo que se ve. NaN si no se entiende. */
export function leerPrecio(s: string): number | null {
  const t = s.replace(/[$\s]/g, "");
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t) || /^\d+(,\d{1,2})?$/.test(t)) return Number(t.replaceAll(".", "").replace(",", "."));
  return NaN;
}
export const escribirPrecio = (n: number | null) => (n === null ? "" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n));
