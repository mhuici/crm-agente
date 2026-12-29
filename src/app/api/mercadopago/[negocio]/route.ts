import { after } from "next/server";
import { avisarPendientes } from "@/lib/avisos/avisar";
import { ErrorNegocio } from "@/lib/errores";
import { mandarAnuncio, procesarPago } from "@/lib/mercadopago/cobrar";
import { claves } from "@/lib/mercadopago/cuenta";
import { avisoValido } from "@/lib/mercadopago/firma";
import { leerCuerpo } from "@/lib/whatsapp/firma";

export const maxDuration = 60;
const MAXIMO = 64 * 1024; // un aviso ocupa menos de 1 KB

/**
 * Los avisos de Mercado Pago de un negocio. Contesta 200 cuando ya guardó lo que pasó; con cualquier otra cosa, Mercado Pago lo vuelve a mandar.
 * Lo que dice el aviso no se cree: sirve para saber por qué pago preguntar.
 */
export async function POST(r: Request, { params }: RouteContext<"/api/mercadopago/[negocio]">) {
  const { negocio } = await params, q = new URL(r.url).searchParams, dataId = q.get("data.id");
  const cuerpo = await leerCuerpo(r, MAXIMO);
  if (!cuerpo) return new Response("Demasiado grande.", { status: 413 });
  // Un negocio que no existe y uno sin cuenta contestan lo mismo que una firma mala.
  const k = await claves(negocio).catch((e) => { if (e instanceof ErrorNegocio) return null; throw e; });
  if (!k || !avisoValido(r.headers, dataId, k.firma)) return new Response("Firma inválida.", { status: 401 });

  let aviso: { type?: unknown; data?: { payment_id?: unknown } } | null = null;
  try { aviso = JSON.parse(new TextDecoder().decode(cuerpo)); } catch { /* con lo de la dirección alcanza */ }
  const tipo = q.get("type") ?? aviso?.type;
  const pagoId = tipo === "payment" ? dataId : tipo === "topic_chargebacks_wh" ? String(aviso?.data?.payment_id) : null;
  if (!pagoId || !/^\d{1,30}$/.test(pagoId)) return new Response("ok"); // de otra cosa no hay nada que hacer
  try {
    const m = await procesarPago(negocio, k.token, pagoId);
    after(async () => {
      if (m) await mandarAnuncio(negocio, m).catch((e) => console.error("No se pudo avisar de un pago:", e));
      await avisarPendientes(); // si el pago vino con un problema, la charla quedó para una persona
    });
  } catch (e) {
    if (!(e instanceof ErrorNegocio)) throw e;
    return new Response("Todavía no se pudo mirar ese pago.", { status: 503 });
  }
  return new Response("ok");
}
