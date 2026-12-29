import { after } from "next/server";
import { avisarPendientes } from "@/lib/avisos/avisar";
import { despachar } from "@/lib/whatsapp/enviar";
import { firmaValida, igual, leerCuerpo } from "@/lib/whatsapp/firma";
import { procesar } from "@/lib/whatsapp/procesar";
import { recibir } from "@/lib/whatsapp/recibir";

export const maxDuration = 300; // recibir es rápido; lo que tarda es contestar, después de haber respondido el aviso
const MAXIMO = 4 * 1024 * 1024; // Meta manda hasta 3 MB

/** Meta comprueba la dirección una vez, al configurarla. */
export function GET(r: Request) {
  const q = new URL(r.url).searchParams;
  if (q.get("hub.mode") !== "subscribe" || !igual(q.get("hub.verify_token"), process.env.WHATSAPP_VERIFY_TOKEN)) return new Response("No coincide la clave de verificación.", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

/** Contesta 200 solo cuando ya guardó todo. Con cualquier otra cosa, Meta lo vuelve a mandar. */
export async function POST(r: Request) {
  if (!process.env.WHATSAPP_APP_SECRET) { console.error("Falta WHATSAPP_APP_SECRET: no se pueden recibir mensajes de WhatsApp."); return new Response("Falta configurar.", { status: 503 }); }
  const cuerpo = await leerCuerpo(r, MAXIMO);
  if (!cuerpo) return new Response("Demasiado grande.", { status: 413 });
  if (!firmaValida(cuerpo, r.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) return new Response("Firma inválida.", { status: 401 });
  let aviso: unknown;
  try { aviso = JSON.parse(new TextDecoder().decode(cuerpo)); } catch { return new Response("No es JSON.", { status: 400 }); }
  const { contestar, confirmar } = await recibir(aviso);
  after(() => Promise.allSettled([avisarPendientes(), ...confirmar.map((x) => despachar(x.negocioId, x.mensajeId)), ...contestar.map((x) => procesar(x.negocioId, x.conversacionId).finally(avisarPendientes))])
    .then((rs) => { for (const x of rs) if (x.status === "rejected") console.error("Falló algo después de recibir un aviso:", x.reason); }));
  return new Response("ok");
}
