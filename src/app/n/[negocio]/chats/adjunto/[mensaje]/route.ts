import { personaActual } from "@/lib/acceso";
import { conNegocio } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { buscarAdjunto, entregarAdjunto } from "@/lib/whatsapp/adjunto";

export const maxDuration = 300; // un documento grande puede tardar en bajar

const ESTADO: Record<string, number> = { sin_acceso: 404, no_esta: 404, ya_no_esta: 410, muy_grande: 413 };
/** Lo que falla vuelve como una frase que la charla muestra tal cual. */
const decir = (texto: string, status: number) => new Response(texto, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** El audio, la foto o el archivo que mandó un cliente. No se guarda acá: se le pide a WhatsApp en el momento. */
export async function GET(pedido: Request, { params }: RouteContext<"/n/[negocio]/chats/adjunto/[mensaje]">) {
  const { negocio, mensaje } = await params, p = await personaActual();
  if (!p) return decir("Tu sesión se cerró. Entrá de nuevo.", 401);
  try {
    const d = await conNegocio(p.id, negocio, (c) => buscarAdjunto(c, mensaje));
    return await entregarAdjunto(d, { tramo: pedido.headers.get("range"), bajar: new URL(pedido.url).searchParams.has("bajar"), corte: pedido.signal });
  } catch (e) {
    if (e instanceof ErrorNegocio) return decir(e.codigo === "sin_acceso" ? "Ese archivo no existe o ya no está." : e.message, ESTADO[e.codigo] ?? 502);
    throw e;
  }
}
