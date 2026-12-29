import "server-only";
import { createHmac } from "node:crypto";
import { ErrorNegocio } from "../errores";

// Versión vigente al 29/12/2026. La variable sirve para probar contra un servidor de mentira.
const base = () => (process.env.WHATSAPP_API_URL || "https://graph.facebook.com/v27.0").replace(/\/+$/, "");

export interface Canal { numero_id: string; cuenta_id: string; token: string }
/** Por teléfono (solo dígitos) o por el id de usuario de WhatsApp, para quien esconde su número. */
export type Destino = { numero: string } | { usuario: string };
export interface Plantilla { nombre: string; idioma: string; texto: string; categoria: string; dato: string | null; variables: number; usable: boolean }

export const VENTANA_CERRADA = "Pasaron más de 24 horas desde su último mensaje: WhatsApp solo deja mandarle una plantilla aprobada.";

/** `seguro`: Meta no hizo lo pedido. Si es false no se sabe, y repetirlo podría mandar el mensaje dos veces. */
export class ErrorMeta extends ErrorNegocio {
  constructor(public numero: number | null, mensaje: string, public seguro: boolean, public reintentable = false) { super("whatsapp", mensaje); }
}

const EXPLICACIONES: [number[], string][] = [
  [[0, 190], "La clave de WhatsApp venció o ya no sirve. Hay que cargar una nueva en Ajustes, WhatsApp."],
  [[3, 10, 131005], "La clave no tiene permiso para usar este número. Hay que generar otra como dicen los pasos de Ajustes, WhatsApp."],
  [[33], "Meta no encuentra ese número."],
  [[4, 80007, 130429, 131048, 131056, 131064], "WhatsApp está frenando los envíos porque se mandaron muchos. Probá de nuevo en un rato."],
  [[2, 131016, 133004], "WhatsApp está con problemas en este momento. Probá de nuevo en un rato."],
  [[368, 130497, 131031], "Meta restringió la cuenta de WhatsApp. Entrá al administrador de WhatsApp para ver el motivo."],
  [[130403], "El negocio tiene bloqueada a esa persona en WhatsApp."],
  [[131026], "No se pudo entregar. Puede que ese número no tenga WhatsApp."],
  [[131030], "Es un número de prueba: solo puede escribirles a los teléfonos autorizados en Meta."],
  [[131042], "Falta un medio de pago en la cuenta de Meta, o fue rechazado."],
  [[131045, 133010], "El número todavía no está registrado. Volvé a conectarlo en Ajustes, WhatsApp, con el PIN."],
  [[131047], VENTANA_CERRADA],
  [[131049], "WhatsApp no lo entregó para no llenar de mensajes a esa persona. Probá otro día."],
  [[131050], "Esa persona pidió no recibir promociones de este negocio."],
  [[132000, 132012], "La plantilla necesita datos que el CRM no sabe completar."],
  [[132001], "Esa plantilla no existe o todavía no está aprobada."],
  [[132007, 132015, 132016], "Meta pausó esa plantilla. Revisala en el administrador de WhatsApp."],
  [[133005], "El PIN no coincide con el que ya tiene ese número."],
  [[133016], "Hubo demasiados intentos de registrar ese número. Meta lo bloquea hasta 3 días."],
];
export const explicar = (n: number | null) => EXPLICACIONES.find(([ns]) => n !== null && ns.includes(n))?.[1] ?? (n !== null && n >= 200 && n < 300 ? "La clave no tiene permiso para usar este número. Hay que generar otra como dicen los pasos de Ajustes, WhatsApp." : `WhatsApp no lo aceptó${n === null ? "" : ` (código ${n})`}. Si se repite, avisale a quien te instaló el CRM.`);

const REINTENTABLES = [4, 80007, 130429, 131016, 131056, 133004];
const SIN_CONEXION = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"];
const sinConfirmar = () => new ErrorMeta(null, "WhatsApp no confirmó si salió. Puede haber llegado.", false);

async function pedir<T>(ruta: string, token: string, o: { cuerpo?: object; buscar?: Record<string, string>; plazo?: number } = {}): Promise<T> {
  let r: Response, datos: unknown;
  try {
    r = await fetch(`${base()}/${ruta}${o.buscar ? `?${new URLSearchParams(o.buscar)}` : ""}`, {
      method: o.cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(o.cuerpo && { "Content-Type": "application/json" }) },
      body: o.cuerpo && JSON.stringify(o.cuerpo), signal: AbortSignal.timeout(o.plazo ?? 20_000), redirect: "error", cache: "no-store",
    });
    datos = await r.json().catch(() => null);
  } catch (e) {
    const causa = (e as { cause?: { code?: string } }).cause?.code ?? "";
    if (SIN_CONEXION.includes(causa)) throw new ErrorMeta(null, "No pudimos conectarnos con WhatsApp. Probá de nuevo en un rato.", true, true);
    throw sinConfirmar();
  }
  const error = (datos as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  if (r.ok && datos && !error) return datos as T;
  const n = typeof error?.code === "number" ? error.code : null;
  // Solo números: el texto de Meta puede repetir datos del pedido.
  console.error("WhatsApp respondió con un error:", r.status, n);
  if (n !== null && REINTENTABLES.includes(n)) throw new ErrorMeta(n, explicar(n), true, true);
  if (r.ok || r.status >= 500) throw sinConfirmar();
  if (String(error?.message).includes("appsecret_proof")) throw new ErrorMeta(n, "Esa clave es de otra app de Meta. Generala desde la misma app donde configuraste el webhook.", true);
  throw new ErrorMeta(n, explicar(n), true);
}

/** Manda y devuelve el id de WhatsApp. `referencia` vuelve en los avisos de estado: sirve para saber si salió cuando no hubo respuesta. */
export async function mandar(c: Canal, d: Destino, contenido: { texto: string } | { plantilla: Plantilla; nombre: string }, referencia: string): Promise<string> {
  const cuerpo = "texto" in contenido
    ? { type: "text", text: { body: contenido.texto, preview_url: false } }
    : { type: "template", template: { name: contenido.plantilla.nombre, language: { code: contenido.plantilla.idioma }, ...(contenido.plantilla.variables && { components: [{ type: "body", parameters: [{ type: "text", text: contenido.nombre, ...(contenido.plantilla.dato && { parameter_name: contenido.plantilla.dato }) }] }] }) } };
  // Con el "+": sin él, Meta le antepone el código de país del número que manda.
  const r = await pedir<{ messages?: { id?: string }[] }>(`${c.numero_id}/messages`, c.token, { cuerpo: { messaging_product: "whatsapp", recipient_type: "individual", ...("numero" in d ? { to: `+${d.numero}` } : { recipient: d.usuario }), ...cuerpo, biz_opaque_callback_data: referencia } });
  const id = r.messages?.[0]?.id;
  if (!id) throw sinConfirmar();
  return id;
}
/** Marca el mensaje como leído y muestra "escribiendo…" hasta 25 segundos. */
export const escribiendo = (c: Canal, externoId: string) => pedir(`${c.numero_id}/messages`, c.token, { plazo: 5_000, cuerpo: { messaging_product: "whatsapp", status: "read", message_id: externoId, typing_indicator: { type: "text" } } });

/** Comprueba que la clave maneje ese número y esa cuenta, y deja a la app recibiendo sus mensajes. */
export async function comprobar(c: Canal, pin?: string): Promise<{ numero: string; nombre: string }> {
  // La prueba con el secreto de la app asegura que la clave sea de la misma app que recibe los avisos.
  const secreto = process.env.WHATSAPP_APP_SECRET;
  const buscar = (fields: string) => ({ fields, ...(secreto && { appsecret_proof: createHmac("sha256", secreto).update(c.token).digest("hex") }) });
  const revisar = async <T>(que: Promise<T>, noEsta: string) => {
    try { return await que; } catch (e) {
      if (e instanceof ErrorMeta && !e.seguro) throw new ErrorNegocio("whatsapp", "WhatsApp no contestó. Probá de nuevo en un rato.");
      if (e instanceof ErrorMeta && (e.numero === 100 || e.numero === 33) && !e.message.includes("otra app")) throw new ErrorNegocio("whatsapp", noEsta);
      throw e;
    }
  };
  const n = await revisar(pedir<{ display_phone_number?: string; verified_name?: string; status?: string }>(c.numero_id, c.token, { buscar: buscar("display_phone_number,verified_name,status") }), "Meta no encuentra ese número, o la clave no tiene acceso a él. Revisá el id del número.");
  const { data } = await revisar(pedir<{ data?: { id: string }[] }>(`${c.cuenta_id}/phone_numbers`, c.token, { buscar: { ...buscar("id"), limit: "100" } }), "Meta no encuentra esa cuenta, o la clave no tiene acceso a ella. Revisá el id de la cuenta.");
  if (!data?.some((x) => x.id === c.numero_id)) throw new ErrorNegocio("whatsapp", "Ese número no es de esa cuenta. Revisá los dos ids.");
  if (n.status === "PENDING" || n.status === "DISCONNECTED") {
    if (!pin) throw new ErrorNegocio("falta_pin", "Falta registrar el número. Elegí un PIN de 6 números, escribilo en el último casillero y volvé a probar. Guardalo: Meta lo pide si alguna vez cambiás el número de lugar.");
    await revisar(pedir(`${c.numero_id}/register`, c.token, { cuerpo: { messaging_product: "whatsapp", pin } }), "Meta no aceptó registrar ese número.");
  }
  await revisar(pedir(`${c.cuenta_id}/subscribed_apps`, c.token, { cuerpo: {} }), "Meta no dejó activar los avisos de esa cuenta.");
  return { numero: n.display_phone_number ?? c.numero_id, nombre: n.verified_name ?? "" };
}

/** De un archivo que mandó un cliente, el enlace para bajarlo: dura 5 minutos. El archivo dura 7 días. Pedirlo con el número asegura que sea de este canal y no de otro que use la misma clave. */
export const verArchivo = (c: Canal, id: string) => pedir<{ url?: string; file_size?: number | string }>(encodeURIComponent(id), c.token, { buscar: { phone_number_id: c.numero_id } });

type Componente = { type?: string; format?: string; text?: string; buttons?: unknown };
/** Plantillas aprobadas. `usable`: a lo sumo lleva un dato en el texto, y ese dato es el nombre del contacto. */
export async function plantillas(c: Canal): Promise<Plantilla[]> {
  const { data = [] } = await pedir<{ data?: { name: string; status: string; language: string; category: string; components?: Componente[] }[] }>(`${c.cuenta_id}/message_templates`, c.token, { buscar: { fields: "name,status,language,category,components", limit: "250" } });
  return data.filter((p) => p.status === "APPROVED").map((p) => {
    const cuerpo = p.components?.find((x) => x.type === "BODY")?.text ?? "";
    const datos = [...new Set([...cuerpo.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];
    const otros = (p.components ?? []).filter((x) => x.type !== "BODY");
    return {
      nombre: p.name, idioma: p.language, texto: cuerpo, categoria: p.category, variables: datos.length, dato: datos[0] && !/^\d+$/.test(datos[0]) ? datos[0] : null,
      usable: !!cuerpo && datos.length <= 1 && p.category !== "AUTHENTICATION" && !otros.some((x) => (x.type === "HEADER" && x.format !== "TEXT") || JSON.stringify(x).includes("{{")),
    };
  });
}
export const completar = (p: Plantilla, nombre: string) => p.texto.replace(/\{\{\s*\w+\s*\}\}/g, () => nombre);
/** Las del idioma del negocio primero: puede haber varias con el mismo nombre. */
export const elegir = (ps: Plantilla[], nombre: string) => {
  const orden = (i: string) => ["es_AR", "es"].indexOf(i) + 1 || (i.startsWith("es") ? 3 : 4);
  return ps.filter((p) => p.nombre === nombre).sort((a, b) => orden(a.idioma) - orden(b.idioma))[0];
};
