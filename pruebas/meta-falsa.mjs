// Servidor que hace de WhatsApp, para probar sin internet. Contesta como la API de Meta y guarda lo que le mandan.
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

export const SECRETO = "secreto-de-prueba", CLAVE = "clave-de-prueba-de-whatsapp", NUMERO = "10000000001", CUENTA = "20000000001";

/** @typedef {{ metodo: string, ruta: string, buscar: Record<string, string>, clave: string, cuerpo: any }} Pedido */
/** `responder`: lo que contesta a un pedido en lugar de lo normal. `corta`: recibe y corta la conexión sin contestar. */
export async function metaFalsa(puerto = 0) {
  let n = 0;
  const meta = {
    url: "", registrado: true,
    /** @type {Pedido[]} */ pedidos: [],
    /** @type {any[]} */ plantillas: [],
    /** Archivos que mandaron los clientes, por id. `tramos`: si entrega por partes. `dice`: el tamaño que informa, si no es el de verdad. @type {Record<string, { datos: Buffer, tramos?: boolean, dice?: number, numero?: string }>} */ archivos: {},
    /** @type {null | ((p: Pedido) => undefined | "corta" | { estado: number, datos: any } | Promise<undefined | "corta" | { estado: number, datos: any }>)} */ responder: null,
    /** Los mensajes mandados, sin contar los "escribiendo…". */
    get mandados() { return this.pedidos.filter((p) => p.ruta.endsWith("/messages") && p.cuerpo?.type).map((p) => p.cuerpo); },
    limpiar() { this.pedidos = []; this.responder = null; this.plantillas = []; this.archivos = {}; this.registrado = true; },
    cerrar: () => new Promise((r) => { servidor.close(r); servidor.closeAllConnections(); }),
  };
  /** @param {Pedido} p */
  const normal = (p) => {
    if (p.clave !== CLAVE) return { estado: 401, datos: { error: { code: 190, message: "Error validating access token" } } };
    const [id, que] = p.ruta.slice(1).split("/");
    if (p.metodo === "POST" && que === "messages") return { estado: 200, datos: p.cuerpo.status === "read" ? { success: true } : { messaging_product: "whatsapp", contacts: [{ input: p.cuerpo.to, wa_id: p.cuerpo.to }], messages: [{ id: `wamid.falso.${Date.now()}.${++n}` }] } };
    if (que === "register") { meta.registrado = true; return { estado: 200, datos: { success: true } }; }
    if (que === "subscribed_apps") return { estado: 200, datos: { success: true } };
    if (que === "message_templates") return { estado: 200, datos: { data: meta.plantillas } };
    if (meta.archivos[id] && !que && (p.buscar.phone_number_id ?? "") === (meta.archivos[id].numero ?? p.buscar.phone_number_id ?? "")) return { estado: 200, datos: { messaging_product: "whatsapp", url: `${meta.url}/bajar/${id}`, mime_type: "x/lo-que-sea", file_size: String(meta.archivos[id].dice ?? meta.archivos[id].datos.length), id } };
    if (id === CUENTA && que === "phone_numbers") return { estado: 200, datos: { data: [{ id: NUMERO }] } };
    if (id === NUMERO && !que) return { estado: 200, datos: { id, display_phone_number: "+54 9 11 5550-0000", verified_name: "Negocio de prueba", status: meta.registrado ? "CONNECTED" : "PENDING" } };
    return { estado: 400, datos: { error: { code: 100, message: "Unsupported get request" } } };
  };
  const servidor = createServer(async (r, s) => {
    let cuerpo = "";
    for await (const x of r) cuerpo += x;
    const u = new URL(r.url ?? "/", "http://falsa");
    const p = { metodo: r.method ?? "GET", ruta: u.pathname, buscar: Object.fromEntries(u.searchParams), clave: (r.headers.authorization ?? "").replace("Bearer ", ""), cuerpo: cuerpo ? JSON.parse(cuerpo) : null };
    meta.pedidos.push(p);
    const archivo = p.ruta.startsWith("/bajar/") && p.clave === CLAVE ? meta.archivos[p.ruta.slice(7)] : undefined;
    if (archivo) {
      const m = archivo.tramos ? /^bytes=(\d+)-(\d*)$/.exec(r.headers.range ?? "") : null, total = archivo.datos.length, desde = Number(m?.[1] ?? 0), hasta = m?.[2] ? Math.min(+m[2], total - 1) : total - 1;
      s.writeHead(m ? 206 : 200, { "Content-Type": "text/html", "Content-Length": hasta - desde + 1, ...(m && { "Content-Range": `bytes ${desde}-${hasta}/${total}` }) });
      return void s.end(archivo.datos.subarray(desde, hasta + 1));
    }
    const x = (await meta.responder?.(p)) ?? normal(p);
    if (x === "corta") return void r.socket.destroy();
    s.writeHead(x.estado, { "Content-Type": "application/json" }).end(JSON.stringify(x.datos));
  });
  await new Promise((r) => servidor.listen(puerto, "127.0.0.1", () => r(null)));
  meta.url = `http://127.0.0.1:${/** @type {any} */ (servidor.address()).port}`;
  return meta;
}

export const firmar = (/** @type {string} */ cuerpo, secreto = SECRETO) => `sha256=${createHmac("sha256", secreto).update(cuerpo).digest("hex")}`;

let k = 0;
/** Un aviso como los de Meta. `mensajes` y `estados` van con lo que traiga cada prueba. */
export function aviso(/** @type {{ mensajes?: any[], estados?: any[], numero?: string, nombre?: string }} */ { mensajes = [], estados = [], numero = NUMERO, nombre = "Clienta de prueba" }) {
  const personas = [...new Map(mensajes.map((m) => [m.from_user_id ?? m.from, m])).values()];
  return { object: "whatsapp_business_account", entry: [{ id: CUENTA, changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "5491155500000", phone_number_id: numero },
    ...(mensajes.length && { contacts: personas.map((m) => ({ profile: { name: nombre }, wa_id: m.from, user_id: m.from_user_id })), messages: mensajes }), ...(estados.length && { statuses: estados }),
  } }] }] };
}
/** Un mensaje entrante. Por defecto, de texto y recién mandado. */
export const entrante = (/** @type {string | Record<string, any>} */ que, de = "5491155551234", hace = 0) => ({
  from: de, from_user_id: `AR.${de}`, id: `wamid.entra.${Date.now()}.${++k}`, timestamp: String(Math.floor(Date.now() / 1000) - hace), ...(typeof que === "string" ? { type: "text", text: { body: que } } : que),
});
