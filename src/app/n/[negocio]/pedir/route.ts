import { z } from "zod";
import { personaActual } from "@/lib/acceso";
import { ErrorNegocio } from "@/lib/errores";
import { atenderPedido, type Atendido } from "@/lib/ia/interno";

// No es una acción del servidor porque Next las corre de a una por pestaña: mientras el agente piensa, mover una tarjeta quedaría esperando.
export const maxDuration = 300;

export type RespuestaPedido = ({ ok: true } & Atendido) | { ok: false; error: string };
const Cuerpo = z.object({ pedido: z.string(), previos: z.array(z.object({ pedido: z.string(), respuesta: z.string() })).max(20) });
const contestar = (r: RespuestaPedido, status = 200) => Response.json(r, { status });

export async function POST(req: Request, { params }: RouteContext<"/n/[negocio]/pedir">) {
  // Otro sitio abierto en el mismo navegador no puede hacer pedidos en nombre de la persona.
  if ((req.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin" || !req.headers.get("content-type")?.startsWith("application/json")) return contestar({ ok: false, error: "El pedido no salió del CRM." }, 403);
  const p = await personaActual();
  if (!p) return contestar({ ok: false, error: "Se cerró tu sesión. Volvé a entrar y probá de nuevo." }, 401);
  const crudo = await req.text();
  const cuerpo = crudo.length <= 50_000 ? Cuerpo.safeParse(json(crudo)) : null;
  if (!cuerpo?.success) return contestar({ ok: false, error: "No se entendió el pedido. Probá de nuevo." }, 400);
  try { return contestar({ ok: true, ...(await atenderPedido({ usuarioId: p.id, negocioId: (await params).negocio, ...cuerpo.data })) }); }
  catch (e) {
    if (e instanceof ErrorNegocio) return contestar({ ok: false, error: e.message });
    console.error("Falló un pedido al agente interno:", e);
    return contestar({ ok: false, error: "El agente no pudo con ese pedido y no cambió nada. Probá de nuevo o decilo de otra manera." }, 500);
  }
}
const json = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };
