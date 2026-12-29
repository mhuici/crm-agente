import "server-only";
import { conSistema, type Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { verContacto } from "../dominio/contactos";
import { abrirCanal, canalActual } from "./canal";
import { completar, ErrorMeta, escribiendo, mandar, VENTANA_CERRADA, type Destino, type Plantilla } from "./meta";

export const LARGO_MAXIMO = 4096; // lo pone WhatsApp
/** Condición de SQL sobre `conversacion v`: WhatsApp deja escribir libremente hasta 24 horas después del último mensaje del cliente. */
export const ABIERTA = "(v.canal_id is not null and v.ultimo_cliente_en is not null and v.ultimo_cliente_en > now() - interval '24 hours')";
export const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Deja el mensaje guardado como pendiente. Se manda con `despachar`, después de cerrar la transacción. */
export async function guardarSaliente(c: Ctx, d: { conversacionId: string; autor: "agente" | "persona" | "sistema"; texto: string; tipo?: string; id?: string }): Promise<string | null> {
  const [m] = await c.q<{ id: string }>(
    // Siempre después de lo que ya está en la charla: el reloj de WhatsApp y el de la base no son el mismo.
    `insert into mensaje (id, negocio_id, conversacion_id, autor, usuario_id, tipo, texto, estado, creado_en)
     values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, 'pendiente', greatest(clock_timestamp(), (select max(creado_en) + interval '1 millisecond' from mensaje where conversacion_id = $3)))
     on conflict (id) do nothing returning id`,
    [d.id ?? null, c.negocioId, d.conversacionId, d.autor, c.usuarioId, d.tipo ?? "texto", d.texto.slice(0, LARGO_MAXIMO)]);
  if (m) await c.q("update conversacion set ultimo_en = now() where id = $1", [d.conversacionId]);
  return m?.id ?? null;
}

export type Salida = { estado: "enviado" } | { estado: "fallido" | "sin_confirmar"; error: string };

/**
 * Manda un mensaje guardado con `guardarSaliente`. Lo llama solo quien lo guardó y una sola vez: si el proceso se corta en el medio
 * queda pendiente, y no se reenvía porque pudo haber salido.
 */
export async function despachar(negocioId: string, mensajeId: string, plantilla?: { plantilla: Plantilla; nombre: string }): Promise<Salida> {
  const cerrar = (sql: string, valor: string) => conSistema(negocioId, (c) => c.q(`update mensaje set ${sql} where id = $1`, [mensajeId, valor]));
  const d = await conSistema(negocioId, async (c) => {
    const [m] = await c.q<{ texto: string; wa_numero: string | null; wa_usuario: string | null; telefono: string | null }>(
      "select m.texto, v.wa_numero, v.wa_usuario, k.telefono from mensaje m join conversacion v on v.id = m.conversacion_id join contacto k on k.id = v.contacto_id where m.id = $1 and m.estado = 'pendiente' and m.externo_id is null", [mensajeId]);
    return { m, canal: await canalActual(c) };
  });
  if (!d.m) throw noEsta("El mensaje");
  try {
    if (!d.canal) throw new ErrorNegocio("whatsapp", "Este negocio no tiene un número de WhatsApp conectado.");
    const numero = d.m.wa_numero ?? (d.m.wa_usuario ? null : d.m.telefono);
    const destino: Destino | null = numero ? { numero } : d.m.wa_usuario ? { usuario: d.m.wa_usuario } : null;
    if (!destino) throw new ErrorNegocio("whatsapp", "Este contacto no tiene teléfono.");
    const canal = abrirCanal(d.canal), contenido = plantilla ?? { texto: d.m.texto };
    for (let i = 0; ; i++) {
      try {
        const externo = await mandar(canal, destino, contenido, mensajeId);
        // El aviso de "entregado" puede haber llegado antes que esta respuesta: no se pisa.
        await cerrar("externo_id = $2, error = null, estado = case when estado = 'pendiente' then 'enviado' else estado end", externo);
        return { estado: "enviado" };
      } catch (e) {
        if (!(e instanceof ErrorMeta && e.reintentable && i < 2)) throw e;
        await dormir(1000 * (i * 3 + 1));
      }
    }
  } catch (e) {
    if (!(e instanceof ErrorNegocio)) throw e;
    if (e instanceof ErrorMeta && !e.seguro) { await cerrar("error = case when estado = 'pendiente' then $2 end", e.message); return { estado: "sin_confirmar", error: e.message }; }
    await cerrar("estado = case when estado = 'pendiente' then 'fallido' else estado end, error = $2", e.message);
    return { estado: "fallido", error: e.message };
  }
}

/** Pasa la charla a una persona. Con `motivo` aparece en Chats como que hace falta alguien. */
export const pasarAPersona = (c: Ctx, conversacionId: string, motivo: string | null) => c.q(
  "update conversacion set atiende = 'persona', motivo_persona = $2, responder_desde = null, tomada_hasta = null, intentos = 0 where id = $1", [conversacionId, motivo?.slice(0, 500) ?? null]);

/** La charla de un contacto; la crea si todavía no hay. */
export async function charlaDe(c: Ctx, contactoId: string): Promise<{ id: string; abierta: boolean }> {
  await verContacto(c, contactoId);
  await c.q("insert into conversacion (negocio_id, contacto_id) values ($1, $2) on conflict (negocio_id, contacto_id) do nothing", [c.negocioId, contactoId]);
  return (await c.q<{ id: string; abierta: boolean }>(`select v.id, ${ABIERTA} as abierta from conversacion v where v.contacto_id = $1 for update`, [contactoId]))[0];
}

/** Lo que escribe una persona desde Chats. `id` lo pone la pantalla: si el pedido llega dos veces, sale uno solo (la segunda vez devuelve null). */
export async function escribir(c: Ctx, d: { contactoId: string; id: string; texto: string }): Promise<string | null> {
  const texto = d.texto.trim();
  if (!texto) throw new ErrorNegocio("dato_invalido", "Escribí un mensaje.");
  if (texto.length > LARGO_MAXIMO) throw new ErrorNegocio("dato_invalido", `Es muy largo para WhatsApp: el máximo son ${LARGO_MAXIMO} caracteres.`);
  const v = await charlaDe(c, d.contactoId);
  if (!v.abierta) throw new ErrorNegocio("ventana_cerrada", VENTANA_CERRADA);
  await pasarAPersona(c, v.id, null);
  return guardarSaliente(c, { conversacionId: v.id, autor: "persona", texto, id: d.id });
}
/** Una plantilla aprobada se puede mandar aunque hayan pasado las 24 horas. */
export async function escribirPlantilla(c: Ctx, d: { contactoId: string; id: string; plantilla: Plantilla }): Promise<{ mensajeId: string | null; nombre: string }> {
  if (!d.plantilla.usable) throw new ErrorNegocio("dato_invalido", "Esa plantilla necesita datos que el CRM no sabe completar.");
  const k = await verContacto(c, d.contactoId), nombre = primerNombre(k.nombre);
  if (!k.acepta_mensajes && d.plantilla.categoria === "MARKETING") throw new ErrorNegocio("sin_permiso", "Esta persona pidió no recibir más mensajes. No le mandes promociones.");
  const v = await charlaDe(c, d.contactoId);
  await pasarAPersona(c, v.id, null);
  return { mensajeId: await guardarSaliente(c, { conversacionId: v.id, autor: "persona", tipo: "plantilla", texto: completar(d.plantilla, nombre), id: d.id }), nombre };
}
export const primerNombre = (n: string) => n.trim().split(/\s+/)[0];

/** Un detalle: si falla no pasa nada. */
export async function mostrarEscribiendo(negocioId: string, externoId: string | null): Promise<void> {
  if (!externoId) return;
  try { const g = await conSistema(negocioId, canalActual); if (g) await escribiendo(abrirCanal(g), externoId); } catch (e) { if (!(e instanceof ErrorNegocio)) throw e; }
}
