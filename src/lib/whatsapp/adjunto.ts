import "server-only";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio } from "../errores";
import { abrirCanal, canalActual } from "./canal";
import { ErrorMeta, verArchivo, type Canal } from "./meta";
import { nombreSeguro, tratar, type Adjunto } from "./tipos";

export const MAXIMO_ARCHIVO = 100 * 1024 * 1024; // el tope de WhatsApp
const YA_NO_ESTA = "Este archivo ya no está. WhatsApp los guarda 7 días.";

/** Busca el adjunto de un mensaje del negocio abierto, con lo que hace falta para pedirlo. Sin la base tomada se baja después. */
export async function buscarAdjunto(c: Ctx, mensajeId: string): Promise<{ tipo: string; adjunto: Adjunto; canal: Canal }> {
  const [m] = esUuid(mensajeId) ? await c.q<{ tipo: string; adjunto: Adjunto }>("select tipo, adjunto from mensaje where id = $1 and autor = 'cliente' and adjunto is not null", [mensajeId]) : [];
  if (!m) throw new ErrorNegocio("no_esta", "Ese archivo no existe o ya no está.");
  const g = await canalActual(c);
  if (!g) throw new ErrorNegocio("whatsapp", "Para abrir el archivo hace falta el número de WhatsApp conectado.");
  return { ...m, canal: abrirCanal(g) };
}

/** Un solo tramo de bytes, como lo piden los reproductores. Null: no pide tramo, o uno que no entendemos, y va entero. */
export function leerTramo(pedido: string | null, total: number | null): { desde: number; hasta: number } | "fuera" | null {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(pedido?.trim() ?? "");
  if (!m || (!m[1] && !m[2]) || total === null) return null;
  const desde = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2])), hasta = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  if (m[1] && m[2] && Number(m[2]) < desde) return null;
  return desde >= total || (!m[1] && !Number(m[2])) ? "fuera" : { desde, hasta };
}

/** Deja pasar solo esos bytes, a medida que llegan: nunca está el archivo entero en memoria. Corta si se pasa del tope. */
const recortar = (saltar: number, largo: number) => {
  let visto = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(x, k) {
      const a = Math.max(0, saltar - visto), b = Math.min(x.length, saltar + largo - visto);
      visto += x.length;
      if (visto > MAXIMO_ARCHIVO + 1) return k.error(new Error("El archivo es demasiado grande"));
      if (b > a) k.enqueue(x.subarray(a, b));
      if (visto >= saltar + largo) k.terminate();
    },
  });
};

/** Se lo pide a WhatsApp en el momento y lo va pasando. El tipo sale de nuestra lista, nunca de lo que diga el archivo. */
export async function entregarAdjunto(d: { tipo: string; adjunto: Adjunto; canal: Canal }, o: { tramo: string | null; bajar: boolean; corte: AbortSignal }): Promise<Response> {
  const info = await verArchivo(d.canal, d.adjunto.id).catch((e) => {
    if (e instanceof ErrorMeta && (e.numero === 100 || e.numero === 33)) throw new ErrorNegocio("ya_no_esta", YA_NO_ESTA);
    if (e instanceof ErrorMeta && !e.seguro) throw new ErrorNegocio("whatsapp", "WhatsApp no contestó. Probá de nuevo en un rato.");
    throw e;
  });
  const prueba = process.env.WHATSAPP_API_URL, url = info.url && URL.canParse(info.url) ? new URL(info.url) : null;
  // La clave viaja en este pedido: solo cifrada, salvo contra el servidor de mentira.
  if (!url || (url.protocol !== "https:" && url.origin !== (prueba && new URL(prueba).origin))) throw new ErrorNegocio("whatsapp", "WhatsApp no contestó. Probá de nuevo en un rato.");
  const grande = () => new ErrorNegocio("muy_grande", "Es demasiado grande para abrirlo desde acá. Miralo en el teléfono.");
  if (Number(info.file_size) > MAXIMO_ARCHIVO) throw grande();

  const tramo = /^bytes=(\d+-\d*|-\d+)$/.test(o.tramo ?? "") ? o.tramo! : null;
  const paciencia = new AbortController(), reloj = setTimeout(() => paciencia.abort(), 20_000);
  let r: Response;
  try {
    r = await fetch(url, { headers: { Authorization: `Bearer ${d.canal.token}`, "User-Agent": "crm", "Accept-Encoding": "identity", ...(tramo && { Range: tramo }) }, signal: AbortSignal.any([paciencia.signal, o.corte]), cache: "no-store" });
  } catch { throw new ErrorNegocio("whatsapp", "WhatsApp no contestó. Probá de nuevo en un rato."); } finally { clearTimeout(reloj); }
  if (!r.body || ![200, 206, 416].includes(r.status)) {
    await r.body?.cancel();
    throw r.status === 404 || r.status === 410 ? new ErrorNegocio("ya_no_esta", YA_NO_ESTA) : new ErrorNegocio("whatsapp", "WhatsApp no entregó el archivo. Probá de nuevo en un rato.");
  }

  const largo = r.headers.has("content-length") && !r.headers.get("content-encoding") ? Number(r.headers.get("content-length")) : null;
  const t = tratar(d.tipo, d.adjunto), nombre = nombreSeguro(d.adjunto.nombre, d.tipo, d.adjunto), dispone = o.bajar || t.clase === "archivo" ? "attachment" : "inline";
  const cabeza = new Headers({
    "Content-Type": t.mime, "Accept-Ranges": "bytes",
    "Content-Disposition": `${dispone}; filename="${nombre.normalize("NFD").replace(/[^\x20-\x7e]|["\\%]/g, "") || "archivo"}"; filename*=UTF-8''${encodeURIComponent(nombre).replace(/['()*!]/g, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    // Nadie adivina el tipo ni lo usa desde otro sitio. La que le impide correr código está en next.config.ts.
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
    // Un rato en este navegador, para no pedirlo de nuevo cada vez que se abre la charla. Con otra sesión no vale.
    "Cache-Control": "private, max-age=3600, no-transform", Vary: "Cookie",
  });
  const fuera = async (total: number | string) => { await r.body?.cancel(); return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}`, "Cache-Control": "no-store" } }); };
  if (r.status === 416) return fuera(Number(info.file_size) || "*");
  // WhatsApp no promete entregar por tramos: si lo hace se pasa tal cual; si no, se recorta acá.
  const suyo = r.status === 206 ? /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") ?? "") : null;
  if (r.status === 206 && !suyo) { await r.body.cancel(); throw new ErrorNegocio("whatsapp", "WhatsApp no entregó el archivo. Probá de nuevo en un rato."); }
  if (suyo) {
    if (Number(suyo[3]) > MAXIMO_ARCHIVO) { await r.body.cancel(); throw grande(); }
    cabeza.set("Content-Range", suyo[0]);
    const n = Number(suyo[2]) - Number(suyo[1]) + 1;
    cabeza.set("Content-Length", String(n));
    return new Response(r.body.pipeThrough(recortar(0, n)), { status: 206, headers: cabeza });
  }
  const total = largo ?? (Number(info.file_size) || null);
  if (total !== null && total > MAXIMO_ARCHIVO) { await r.body.cancel(); throw grande(); }
  const x = leerTramo(tramo, total);
  if (x === "fuera") return fuera(total!);
  if (x) { cabeza.set("Content-Range", `bytes ${x.desde}-${x.hasta}/${total}`); cabeza.set("Content-Length", String(x.hasta - x.desde + 1)); }
  else if (largo !== null) cabeza.set("Content-Length", String(largo));
  return new Response(r.body.pipeThrough(recortar(x ? x.desde : 0, x ? x.hasta - x.desde + 1 : Infinity)), { status: x ? 206 : 200, headers: cabeza });
}
