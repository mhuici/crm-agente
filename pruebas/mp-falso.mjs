// Servidor que hace de Mercado Pago, para probar sin internet. Contesta como su API y guarda lo que le piden.
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

export const TOKEN = "APP_USR-1111111111111111-010101-de-mentira-para-probar-222222222", FIRMA = "clave-secreta-de-mentira-para-los-avisos", CUENTA_MP = "333444555";

/** @typedef {{ metodo: string, ruta: string, buscar: Record<string, string>, clave: string, cuerpo: any }} Pedido */
/** `responder`: lo que contesta a un pedido en lugar de lo normal. "corta": recibe y corta la conexión sin contestar. */
export async function mercadoFalso(puerto = 0) {
  let n = 1000;
  const mp = {
    url: "",
    /** @type {Pedido[]} */ pedidos: [],
    /** @type {any[]} */ preferencias: [],
    /** @type {any[]} */ pagos: [],
    /** @type {null | ((p: Pedido) => undefined | "corta" | { estado: number, datos: any } | Promise<undefined | "corta" | { estado: number, datos: any }>)} */ responder: null,
    limpiar() { this.pedidos = []; this.preferencias = []; this.pagos = []; this.responder = null; },
    /** Alguien paga: queda en la cuenta, como si lo hubiera hecho desde el enlace. */
    paga(/** @type {string} */ referencia, /** @type {number} */ monto, /** @type {Record<string, unknown>} */ otros = {}) {
      const p = { id: ++n, status: "approved", status_detail: "accredited", external_reference: referencia, transaction_amount: monto, transaction_amount_refunded: 0, currency_id: "ARS", ...otros };
      this.pagos.push(p);
      return p;
    },
    cerrar: () => new Promise((r) => { servidor.close(r); servidor.closeAllConnections(); }),
  };
  /** @param {Pedido} p */
  const normal = (p) => {
    if (p.clave !== TOKEN) return { estado: 401, datos: { message: "invalid access token", error: "unauthorized", status: 401 } };
    if (p.ruta === "/users/me") return { estado: 200, datos: { id: Number(CUENTA_MP), nickname: "ESTETICA.PRUEBA", first_name: "Negocio", last_name: "De Prueba", site_id: "MLA", tags: ["normal"], email: "cuenta@ejemplo.test" } };
    if (p.ruta === "/checkout/preferences" && p.metodo === "POST") {
      const id = `${CUENTA_MP}-${randomUUID()}`, pref = { ...p.cuerpo, id, init_point: `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=${id}` };
      mp.preferencias.push(pref);
      return { estado: 201, datos: pref };
    }
    const [, cual] = /^\/checkout\/preferences\/(.+)$/.exec(p.ruta) ?? [];
    if (cual && p.metodo === "PUT") { const x = mp.preferencias.find((y) => y.id === cual); return x ? { estado: 200, datos: Object.assign(x, p.cuerpo) } : { estado: 404, datos: { message: "not found" } }; }
    if (p.ruta === "/v1/payments/search") { const r = mp.pagos.filter((x) => x.external_reference === p.buscar.external_reference); return { estado: 200, datos: { paging: { total: r.length, limit: 30, offset: 0 }, results: r } }; }
    const pago = mp.pagos.find((x) => p.ruta === `/v1/payments/${x.id}`);
    return pago ? { estado: 200, datos: pago } : { estado: 404, datos: { message: "Payment not found", error: "not_found", status: 404 } };
  };
  const servidor = createServer(async (r, s) => {
    let cuerpo = "";
    for await (const x of r) cuerpo += x;
    const u = new URL(r.url ?? "/", "http://falso");
    const p = { metodo: r.method ?? "GET", ruta: u.pathname, buscar: Object.fromEntries(u.searchParams), clave: (r.headers.authorization ?? "").replace("Bearer ", ""), cuerpo: cuerpo ? JSON.parse(cuerpo) : null };
    mp.pedidos.push(p);
    const x = (await mp.responder?.(p)) ?? normal(p);
    if (x === "corta") return void r.socket.destroy();
    s.writeHead(x.estado, { "Content-Type": "application/json" }).end(JSON.stringify(x.datos));
  });
  await new Promise((r) => servidor.listen(puerto, "127.0.0.1", () => r(null)));
  mp.url = `http://127.0.0.1:${/** @type {any} */ (servidor.address()).port}`;
  return mp;
}

/** Un aviso como los de Mercado Pago, firmado como dice su documentación. Devuelve lo que hay que pasarle a `fetch` o a `Request`. */
export function avisoDePago(/** @type {string} */ base, /** @type {string} */ negocio, /** @type {string | number} */ pagoId, /** @type {{ firma?: string, tipo?: string, cuerpo?: any, ts?: string, dataId?: string }} */ o = {}) {
  const pedido = randomUUID(), ts = o.ts ?? String(Date.now()), dataId = o.dataId ?? String(pagoId), tipo = o.tipo ?? "payment";
  const v1 = createHmac("sha256", o.firma ?? FIRMA).update(`id:${dataId};request-id:${pedido};ts:${ts};`).digest("hex");
  return {
    url: `${base}/api/mercadopago/${negocio}?data.id=${dataId}&type=${tipo}`,
    opciones: { method: "POST", headers: { "Content-Type": "application/json", "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": pedido }, body: JSON.stringify(o.cuerpo ?? { action: "payment.updated", api_version: "v1", data: { id: String(pagoId) }, date_created: new Date().toISOString(), id: 123456, live_mode: true, type: tipo, user_id: Number(CUENTA_MP) }) },
  };
}
