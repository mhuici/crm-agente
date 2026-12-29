import "server-only";
import type { Pago } from "../dominio/cobros";
import { ErrorNegocio } from "../errores";

// La variable sirve para probar contra un servidor de mentira.
const base = () => (process.env.MERCADOPAGO_API_URL || "https://api.mercadopago.com").replace(/\/+$/, "");
// La documentación muestra /users/me en este otro dominio.
const baseCuenta = () => (process.env.MERCADOPAGO_API_URL || "https://api.mercadolibre.com").replace(/\/+$/, "");

/** `estado`: lo que contestó Mercado Pago. Null si no contestó. */
export class ErrorMercadoPago extends ErrorNegocio {
  constructor(public estado: number | null) {
    super("mercadopago", estado === 401 || estado === 403 ? "La clave de Mercado Pago ya no sirve. Cargá una nueva en Ajustes, Cobros."
      : estado === null || estado >= 500 || estado === 429 ? "Mercado Pago no está contestando. Probá de nuevo en un rato." : `Mercado Pago no lo aceptó (código ${estado}). Si se repite, avisale a quien te instaló el CRM.`);
  }
}

async function pedir<T>(url: string, token: string, o: { metodo?: "POST" | "PUT"; cuerpo?: object } = {}): Promise<T> {
  let r: Response, datos: unknown;
  try {
    r = await fetch(url, {
      method: o.metodo ?? "GET", headers: { Authorization: `Bearer ${token}`, ...(o.cuerpo && { "Content-Type": "application/json" }) },
      // Hay que contestarle el aviso a Mercado Pago en menos de 22 segundos.
      body: o.cuerpo && JSON.stringify(o.cuerpo), signal: AbortSignal.timeout(8_000), redirect: "error", cache: "no-store",
    });
    datos = await r.json();
  } catch { throw new ErrorMercadoPago(null); }
  if (r.ok) return datos as T;
  // Solo el número: el texto puede repetir datos del pedido.
  console.error("Mercado Pago respondió con un error:", r.status);
  throw new ErrorMercadoPago(r.status);
}

/** De quién es la clave. */
export async function verCuentaDe(token: string): Promise<{ id: string; nombre: string; pais: string; prueba: boolean }> {
  const u = await pedir<{ id?: unknown; nickname?: unknown; first_name?: unknown; last_name?: unknown; site_id?: unknown; tags?: unknown }>(`${baseCuenta()}/users/me`, token);
  const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  if (!/^\d{1,30}$/.test(String(u.id))) throw new ErrorMercadoPago(502);
  const persona = [s(u.first_name), s(u.last_name)].filter(Boolean).join(" ");
  return { id: String(u.id), nombre: (persona && s(u.nickname) ? `${persona} (${s(u.nickname)})` : persona || s(u.nickname) || `Cuenta ${u.id}`).slice(0, 120), pais: s(u.site_id), prueba: Array.isArray(u.tags) && u.tags.includes("test_user") };
}

/** Como lo pide Mercado Pago: con milésimas y el huso, no con "Z". */
const fecha = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().replace("Z", "-03:00");

/** Crea el enlace para pagar una sola cosa, hasta `vence`. Solo con medios que se acreditan en el momento. */
export async function crearEnlace(token: string, d: { cobroId: string; titulo: string; monto: number; vence: Date }): Promise<{ id: string; enlace: string }> {
  const r = await pedir<{ id?: unknown; init_point?: unknown }>(`${base()}/checkout/preferences`, token, {
    metodo: "POST",
    cuerpo: {
      items: [{ id: d.cobroId, title: d.titulo.slice(0, 120), quantity: 1, currency_id: "ARS", unit_price: d.monto }], external_reference: d.cobroId,
      expires: true, expiration_date_from: fecha(new Date(Date.now() - 60_000)), expiration_date_to: fecha(d.vence),
      // `ticket` es Rapipago y Pago Fácil. Con binary_mode, lo que no se aprueba en el momento se rechaza: nunca queda pendiente.
      payment_methods: { excluded_payment_types: [{ id: "ticket" }] }, binary_mode: true,
    },
  });
  if (typeof r.id !== "string" || typeof r.init_point !== "string" || !/^https:\/\/[^\s"<>]{1,1900}$/.test(r.init_point)) throw new ErrorMercadoPago(502);
  return { id: r.id, enlace: r.init_point };
}
/** El enlace deja de servir ya mismo. */
export const vencerEnlace = (token: string, preferenciaId: string) =>
  pedir(`${base()}/checkout/preferences/${encodeURIComponent(preferenciaId)}`, token, { metodo: "PUT", cuerpo: { expires: true, expiration_date_to: fecha(new Date()) } });

interface PagoCrudo { id?: unknown; status?: unknown; external_reference?: unknown; transaction_amount?: unknown; transaction_amount_refunded?: unknown; currency_id?: unknown }
const leer = (p: PagoCrudo): Pago => ({
  id: String(p.id), estado: String(p.status), referencia: String(p.external_reference ?? ""), moneda: String(p.currency_id),
  // Los ejemplos de la documentación traen el monto a veces como número y a veces como texto.
  monto: Number(p.transaction_amount) || 0, devuelto: Number(p.transaction_amount_refunded) || 0,
});
/** Null si en esta cuenta no hay un pago con ese número. */
export async function verPago(token: string, id: string): Promise<Pago | null> {
  try { return leer(await pedir<PagoCrudo>(`${base()}/v1/payments/${encodeURIComponent(id)}`, token)); }
  catch (e) { if (e instanceof ErrorMercadoPago && e.estado === 404) return null; throw e; }
}
/** Todos los pagos de un cobro: puede haber uno rechazado y otro aprobado, o dos que suman. */
export async function buscarPagos(token: string, cobroId: string): Promise<Pago[]> {
  const q = new URLSearchParams({ external_reference: cobroId, sort: "date_created", criteria: "desc", range: "date_created", begin_date: "NOW-90DAYS", end_date: "NOW" });
  const { results } = await pedir<{ results?: PagoCrudo[] }>(`${base()}/v1/payments/search?${q}`, token);
  return (results ?? []).map(leer).filter((p) => p.referencia === cobroId);
}
