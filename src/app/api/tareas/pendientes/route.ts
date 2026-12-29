import { igual } from "@/lib/whatsapp/firma";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";

export const maxDuration = 300;

/** La llama el reloj de Vercel (vercel.json) cada tanto, con la clave CRON_SECRET. */
export async function GET(r: Request) {
  const clave = process.env.CRON_SECRET;
  if (!igual(r.headers.get("authorization"), clave && `Bearer ${clave}`)) return Response.json({ error: "Sin permiso." }, { status: 401 });
  const hecho = await ponerseAlDia();
  return Response.json(hecho, { status: hecho.fallas ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
