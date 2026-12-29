import "server-only";
import { z } from "zod";
import { conSistema, suelta, type Ctx } from "../base";
import { crearContacto } from "../dominio/contactos";
import { ErrorNegocio } from "../errores";
import { mostrarTelefono, normalizarTelefono } from "../telefono";
import { guardarSaliente, pasarAPersona } from "./enviar";
import { explicar } from "./meta";
import type { Adjunto } from "./tipos";

const Aviso = z.object({ entry: z.array(z.object({ changes: z.array(z.object({ field: z.string(), value: z.looseObject({ metadata: z.object({ phone_number_id: z.string() }) }) })) })) });
type Dato = Record<string, unknown>;
const lista = (x: unknown) => (Array.isArray(x) ? x : []).filter((y): y is Dato => !!y && typeof y === "object");
const dato = (x: unknown): Dato => (x && typeof x === "object" ? (x as Dato) : {});
// Postgres no guarda el carácter nulo.
const texto = (x: unknown, max = 5000) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "").replaceAll("\0", "").trim().slice(0, max).toWellFormed();

export interface Pendiente { negocioId: string; conversacionId: string }
export interface Recibido { contestar: Pendiente[]; confirmar: { negocioId: string; mensajeId: string }[] }

/**
 * Guarda lo que trae un aviso ya verificado. Cada mensaje y cada estado va en su transacción: uno que no se puede guardar no frena
 * al resto. Si falla la base, al final lanza el error para que Meta lo vuelva a mandar; lo ya guardado no se repite.
 */
export async function recibir(aviso: unknown): Promise<Recibido> {
  const r: Recibido = { contestar: [], confirmar: [] };
  const p = Aviso.safeParse(aviso);
  if (!p.success) return r;
  let fallo: unknown;
  const cuidar = async (fn: () => Promise<void>) => {
    try { await fn(); } catch (e) {
      if (e instanceof ErrorNegocio) console.error("No se guardó algo que mandó WhatsApp:", e.codigo); else fallo ??= e;
    }
  };
  for (const { field, value } of p.data.entry.flatMap((e) => e.changes)) {
    if (field !== "messages") continue;
    const [canal] = await suelta<{ negocio_id: string; canal_id: string }>("select * from negocio_del_canal($1)", [value.metadata.phone_number_id]);
    if (!canal) continue;
    const { negocio_id: negocioId, canal_id: canalId } = canal;
    for (const [i, m] of lista(value.messages).entries()) await cuidar(async () => {
      const x = await conSistema(negocioId, (c) => guardar(c, canalId, m, perfilDe(lista(value.contacts), m), i));
      if (x?.contestar && !r.contestar.some((y) => y.conversacionId === x.conversacionId)) r.contestar.push({ negocioId, conversacionId: x.conversacionId });
      if (x?.confirmar) r.confirmar.push({ negocioId, mensajeId: x.confirmar });
    });
    for (const s of lista(value.statuses)) await cuidar(() => conSistema(negocioId, (c) => estado(c, s)));
  }
  if (fallo) throw fallo;
  return r;
}

const perfilDe = (contactos: Dato[], m: Dato) => {
  const k = contactos.find((x) => (m.from_user_id && x.user_id === m.from_user_id) || (m.from && x.wa_id === m.from)) ?? (contactos.length === 1 ? contactos[0] : undefined);
  const p = dato(k?.profile);
  return texto(p.name, 120) || texto(p.username, 120);
};

/** Tipo y texto de un mensaje. De un audio, una foto o un archivo queda solo qué era. */
export function describir(m: Dato): { tipo: string; texto: string } {
  const con = (titulo: string, ...detalles: unknown[]) => [titulo, detalles.map((d) => texto(d, 1000)).filter(Boolean).join(", ")].filter(Boolean).join(": ");
  const x = dato(m[String(m.type)]);
  switch (m.type) {
    case "text": return { tipo: "texto", texto: texto(x.body) || "(mensaje vacío)" };
    case "button": return { tipo: "texto", texto: texto(x.text) || "(tocó un botón)" };
    case "interactive": return { tipo: "texto", texto: texto(dato(x.button_reply).title) || texto(dato(x.list_reply).title) || "(completó un formulario)" };
    case "audio": return { tipo: "audio", texto: x.voice ? "Audio de voz" : "Archivo de audio" };
    case "image": return { tipo: "imagen", texto: con("Imagen", x.caption) };
    case "video": return { tipo: "video", texto: con("Video", x.caption) };
    case "sticker": return { tipo: "sticker", texto: "Sticker" };
    case "document": return { tipo: "documento", texto: con("Documento", x.filename, x.caption) };
    case "location": return { tipo: "ubicacion", texto: con("Ubicación", x.name, x.address, [x.latitude, x.longitude].map((n) => texto(n)).filter(Boolean).join(" ")) };
    case "contacts": return { tipo: "contacto", texto: con("Contacto", ...lista(m.contacts).slice(0, 5).flatMap((k) => [dato(k.name).formatted_name, dato(lista(k.phones)[0]).phone])) };
    case "reaction": return { tipo: "reaccion", texto: `Reaccionó con ${texto(x.emoji, 20)}` };
    case "order": return { tipo: "pedido", texto: "Armó un pedido desde el catálogo" };
    default: return { tipo: "otro", texto: "Mandó algo que no se puede ver desde acá" };
  }
}

/** Con qué pedirle después el archivo a WhatsApp. Null si no trae, o si el id no es de los que usa. */
export function adjuntoDe(m: Dato): Adjunto | null {
  const x = dato(m[String(m.type)]), id = texto(x.id, 201);
  return ["audio", "image", "video", "sticker", "document"].includes(String(m.type)) && /^[\w-]{1,200}$/.test(id) ? { id, mime: texto(x.mime_type, 150), nombre: texto(x.filename, 200) } : null;
}

/** Solo la palabra suelta: "¿me dan de baja el turno?" es una consulta. */
export const orden = (t: string) => /^[\s"'¡.]*(baja|stop)[\s"'!.]*$/i.test(t) ? "baja" : /^[\s"'¡.]*alta[\s"'!.]*$/i.test(t) ? "alta" : null;
const CONFIRMACION = {
  baja: "Listo: no te vamos a mandar más mensajes automáticos. Si nos escribís, te seguimos contestando. Para volver a recibirlos, respondé ALTA.",
  alta: "Listo: vas a volver a recibir nuestros mensajes. Si querés que paremos, respondé BAJA.",
};

async function guardar(c: Ctx, canalId: string, m: Dato, perfil: string, i: number): Promise<{ conversacionId: string; contestar: boolean; confirmar: string | null } | null> {
  const externo = texto(m.id, 500), usuario = texto(m.from_user_id, 200) || null, numero = /^\d{6,20}$/.test(texto(m.from)) ? texto(m.from) : null;
  if (m.type === "system") { await cambioDeNumero(c, numero, dato(m.system)); return null; }
  if (!externo || (!usuario && !numero) || (m.type === "reaction" && !dato(m.reaction).emoji)) return null;
  // Dos mensajes de la misma persona a la vez, o el mismo aviso repetido, van de a uno.
  await c.q("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`${c.negocioId}:${usuario ?? numero}`]);
  if ((await c.q("select 1 from mensaje where externo_id = $1", [externo])).length) return null;

  const v = await ubicar(c, canalId, usuario, numero, perfil);
  const d = describir(m), cuenta = d.tipo !== "reaccion", pide = d.tipo === "texto" ? orden(d.texto) : null;
  const cambio = pide && (await c.q("update contacto set acepta_mensajes = $2, actualizado_en = now() where id = $1 and acepta_mensajes <> $2 returning id", [v.contacto_id, pide === "alta"])).length > 0;
  // "Alta" de alguien que nunca se dio de baja es un mensaje cualquiera.
  const confirma = pide === "baja" || cambio ? pide : null;
  // La hora de WhatsApp viene en segundos. Se le suma lo que tardó en llegar (menos de un segundo) para que los de un mismo segundo queden en orden.
  const ahora = Date.now(), enviado = Math.min(Number(m.timestamp) * 1000 || ahora, ahora);
  const cuando = new Date(Math.min(enviado + Math.min(ahora - enviado, 900) + Math.min(i, 99), ahora));
  // El aviso puede llegar después de que le contestamos otra cosa: va a continuación, porque esa respuesta no lo tuvo en cuenta. Si no, parecería ya contestado.
  await c.q("insert into mensaje (negocio_id, conversacion_id, autor, tipo, texto, externo_id, creado_en, adjunto) values ($1, $2, 'cliente', $3, $4, $5, greatest($6::timestamptz, (select max(creado_en) + interval '1 millisecond' from mensaje where conversacion_id = $2 and autor in ('agente', 'persona'))), $7)", [c.negocioId, v.id, d.tipo, d.texto, externo, cuando, adjuntoDe(m)]);
  const contestar = cuenta && !confirma && v.atiende === "agente" && v.agente_activo;
  await c.q(
    `update conversacion set ultimo_en = (select max(creado_en) from mensaje where conversacion_id = $1), sin_leer = sin_leer + $3, ultimo_cliente_en = case when $4 then greatest(ultimo_cliente_en, $2) else ultimo_cliente_en end,
       responder_desde = case when $5 then coalesce(responder_desde, now()) when $6 then null else responder_desde end where id = $1`,
    [v.id, cuando, cuenta ? 1 : 0, cuenta, contestar, confirma === "baja"]);
  const confirmar = confirma && (await guardarSaliente(c, { conversacionId: v.id, autor: "sistema", texto: CONFIRMACION[confirma] }));
  return { conversacionId: v.id, contestar, confirmar };
}

interface Ubicada { id: string; contacto_id: string; atiende: "agente" | "persona"; agente_activo: boolean }
/** Encuentra la charla de quien escribe, o crea el contacto y la charla. Primero por el id de usuario de WhatsApp: el teléfono puede no venir. */
async function ubicar(c: Ctx, canalId: string, usuario: string | null, numero: string | null, perfil: string): Promise<Ubicada> {
  const telefono = numero && normalizarTelefono(`+${numero}`);
  let [{ id: contactoId } = { id: null }] = await c.q<{ id: string | null }>(
    `select id from (
       select contacto_id as id, 1 as orden from conversacion where wa_usuario = $1
       union all select contacto_id, 2 from conversacion where wa_numero = $2
       union all select id, 3 from contacto where telefono = $3) x order by orden limit 1`, [usuario, numero, telefono]);
  if (!contactoId) {
    const nombre = perfil || (telefono ? mostrarTelefono(telefono) : numero ? `+${numero}` : "Sin nombre");
    try { contactoId = (await crearContacto(c, { nombre, telefono: telefono && `+${telefono}` })).id; } catch (e) {
      // Alguien lo cargó a mano justo ahora.
      if (!(e instanceof ErrorNegocio && e.codigo === "telefono_repetido")) throw e;
      contactoId = (await c.q<{ id: string }>("select id from contacto where telefono = $1", [telefono]))[0].id;
    }
  } else if (telefono) {
    await c.q("update contacto set telefono = $2 where id = $1 and telefono is null and not exists (select 1 from contacto where telefono = $2)", [contactoId, telefono]);
  }
  const [v] = await c.q<Ubicada>(
    `insert into conversacion as v (negocio_id, contacto_id, canal_id, wa_numero, wa_usuario) values ($1, $2, $3, $4, $5)
     on conflict (negocio_id, contacto_id) do update set canal_id = $3, wa_numero = coalesce($4, v.wa_numero), wa_usuario = coalesce($5, v.wa_usuario)
     returning id, contacto_id, atiende, (select agente_activo from negocio) as agente_activo`, [c.negocioId, contactoId, canalId, numero, usuario]);
  return v;
}

/** Cambió de número: sigue siendo la misma persona y la misma charla. */
async function cambioDeNumero(c: Ctx, viejo: string | null, s: Dato): Promise<void> {
  const nuevo = /^\d{6,20}$/.test(texto(s.wa_id)) ? texto(s.wa_id) : null, usuario = texto(s.user_id, 200) || null;
  if (!nuevo && !usuario) return;
  const [v] = await c.q<{ contacto_id: string }>(
    `update conversacion set wa_numero = coalesce($3, wa_numero), wa_usuario = coalesce($4, wa_usuario)
     where id = (select id from conversacion where wa_usuario = $1 or wa_numero = $2 order by (wa_usuario = $1) desc nulls last limit 1)
       and not exists (select 1 from conversacion o where o.wa_usuario = $4 and o.id <> conversacion.id) returning contacto_id`, [texto(s.previous_user_id, 200) || null, viejo, nuevo, usuario]);
  const telefono = nuevo && normalizarTelefono(`+${nuevo}`);
  if (v && telefono) await c.q("update contacto set telefono = $2, actualizado_en = now() where id = $1 and not exists (select 1 from contacto where telefono = $2)", [v.contacto_id, telefono]);
}

const ESTADOS: Record<string, string> = { sent: "enviado", delivered: "entregado", read: "leido", played: "leido", failed: "fallido" };
const RANGO = (x: string) => `array_position(array['pendiente', 'enviado', 'fallido', 'entregado', 'leido'], ${x}::text)`;
/** Los avisos llegan desordenados: el estado solo avanza. */
async function estado(c: Ctx, s: Dato): Promise<void> {
  const nuevo = ESTADOS[String(s.status)], externo = texto(s.id, 500), referencia = texto(s.biz_opaque_callback_data, 100);
  if (!nuevo || !externo) return;
  const codigo = lista(s.errors)[0]?.code, error = nuevo === "fallido" ? explicar(typeof codigo === "number" ? codigo : null) : null;
  const [m] = await c.q<{ conversacion_id: string; autor: string }>(
    `update mensaje set estado = $3, error = $4, externo_id = $1 where (externo_id = $1 or (id::text = $2 and externo_id is null)) and autor <> 'cliente' and ${RANGO("estado")} < ${RANGO("$3")} returning conversacion_id, autor`,
    [externo, referencia, nuevo, error]);
  // Lo que mandó el CRM solo y no llegó, lo tiene que ver alguien.
  if (m && error && m.autor !== "persona") await pasarAPersona(c, m.conversacion_id, `No se pudo entregar el último mensaje. ${error}`);
}
