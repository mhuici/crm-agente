import { personaActual } from "@/lib/acceso";
import { cuantasEsperan } from "@/lib/avisos/avisar";
import { conNegocio } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";

/** Cuántas charlas esperan a una persona. Lo pide la solapa cada tanto, sin volver a cargar la página. */
export async function GET(_: Request, { params }: RouteContext<"/n/[negocio]/chats/esperando">) {
  const p = await personaActual(), cabeza = { "Cache-Control": "no-store" };
  if (!p) return Response.json({ error: "Entrá de nuevo." }, { status: 401, headers: cabeza });
  try { return Response.json({ esperan: await conNegocio(p.id, (await params).negocio, cuantasEsperan) }, { headers: cabeza }); }
  catch (e) { if (e instanceof ErrorNegocio) return Response.json({ error: e.message }, { status: 404, headers: cabeza }); throw e; }
}
