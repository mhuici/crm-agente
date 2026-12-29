/**
 * Deja un teléfono como lo usa WhatsApp: solo dígitos, con código de país.
 * Sin código de país se toma como argentino: 11 5555-1234, 011 15 5555-1234 y +54 9 11 5555-1234 dan 5491155551234.
 */
export function normalizarTelefono(t: string): string | null {
  const conMas = t.trim().startsWith("+") || t.trim().startsWith("00");
  let d = t.replace(/\D/g, "").replace(/^00/, "");
  const nacional = (x: string): string | null => {
    let n = x.replace(/^0/, "").replace(/^9(?=\d{10}$)/, "");
    // "15" va después del código de área, que tiene de 2 a 4 dígitos.
    if (n.length === 12) for (const a of [2, 3, 4]) if (n.slice(a, a + 2) === "15") { n = n.slice(0, a) + n.slice(a + 2); break; }
    return /^(11\d{8}|[23]\d{9})$/.test(n) ? `549${n}` : null;
  };
  if (d.startsWith("54") && (conMas || d.length >= 12)) return nacional(d.slice(2));
  if (conMas) return /^[1-9]\d{6,14}$/.test(d) ? d : null;
  d = d.replace(/^0+(?=\d)/, "");
  return nacional(d);
}
export const mostrarTelefono = (t: string) => /^549\d{10}$/.test(t) ? `+54 9 ${t.slice(3, t.startsWith("54911") ? 5 : 6)} ${t.slice(t.startsWith("54911") ? 5 : 6, -4)}-${t.slice(-4)}` : `+${t}`;
