import "server-only";
import { conSistema, type Ctx } from "../base";
import { cambiarEstadoTurno, crearTarea, verTurno, type Turno } from "../dominio/agenda";
import { aplicarPagos, tomarCobro, type Anuncio, type Pago } from "../dominio/cobros";
import { ErrorNegocio } from "../errores";
import { despachar, guardarSaliente, ABIERTA, pasarAPersona } from "../whatsapp/enviar";
import { buscarPagos, crearEnlace, ErrorMercadoPago, vencerEnlace, verPago } from "./api";
import { cerrarSinSaber, claves } from "./cuenta";

/**
 * Le pide a Mercado Pago el enlace de un turno retenido. Se llama con la reserva ya guardada y sin transacción abierta.
 * Si no lo consigue, suelta el lugar y avisa: un turno que nadie puede pagar no se queda ocupando.
 */
export async function pedirEnlace(negocioId: string, turnoId: string, soltar = (c: Ctx): Promise<unknown> => cambiarEstadoTurno(c, turnoId, "cancelado")): Promise<Turno> {
  try {
    const t = await conSistema(negocioId, (c) => verTurno(c, turnoId)), k = await claves(negocioId);
    if (!k || !t.sena || !t.vence_en) throw new ErrorNegocio("turno_cerrado", "Ese turno ya no está esperando la seña.");
    const p = await crearEnlace(k.token, { cobroId: t.sena.id, titulo: `Seña: ${t.titulo}`, monto: t.sena.monto, vence: t.vence_en });
    return await conSistema(negocioId, async (c) => {
      const { b } = await tomarCobro(c, { cobroId: t.sena!.id });
      if (b?.estado !== "pendiente") throw new ErrorNegocio("turno_cerrado", "Alguien soltó ese lugar mientras se pedía el enlace.");
      await c.q("update cobro set preferencia_id = $2, enlace = $3 where id = $1", [b.id, p.id, p.enlace]);
      return verTurno(c, turnoId);
    });
  } catch (e) {
    await conSistema(negocioId, async (c) => { const t = await verTurno(c, turnoId); if (t.estado === "retenido") await soltar(c); });
    if (!(e instanceof ErrorNegocio)) throw e;
    throw new ErrorNegocio("sin_enlace", e.message);
  }
}

/** El que se soltó, o se cobró a mano, no se puede seguir pagando. Si falla no pasa nada: el enlace vence solo, y si igual entra un pago se avisa. */
export async function cerrarEnlace(negocioId: string, turnoId: string): Promise<void> {
  try {
    const [b] = await conSistema(negocioId, (c) => c.q<{ id: string }>("select b.preferencia_id as id from cobro b join turno t on t.id = b.turno_id where b.turno_id = $1 and b.preferencia_id is not null and (b.estado = 'anulado' or b.medio = 'manual') and t.estado <> 'retenido'", [turnoId]));
    const k = b && (await claves(negocioId));
    if (k) await vencerEnlace(k.token, b.id);
  } catch (e) { if (!(e instanceof ErrorNegocio)) throw e; }
}

export interface PorMandar { mensajeId: string; confirmado: boolean }
/** Guarda lo que hay que decirle al cliente y, si hace falta, le pasa la charla a una persona. Devuelve el mensaje para mandar después de cerrar la transacción. */
async function anunciar(c: Ctx, a: Anuncio): Promise<PorMandar | null> {
  const [v] = await c.q<{ id: string; abierta: boolean }>(`select v.id, ${ABIERTA} as abierta from conversacion v where v.contacto_id = $1`, [a.contactoId]);
  if (v && a.motivo) await pasarAPersona(c, v.id, a.motivo);
  if (v?.abierta) return { mensajeId: (await guardarSaliente(c, { conversacionId: v.id, autor: "sistema", texto: a.texto }))!, confirmado: !a.motivo };
  // Con motivo ya hay una tarea que dice qué pasó.
  if (!a.motivo) await sinAvisar(c, a.contactoId, "No tiene la charla de WhatsApp abierta: pasaron más de 24 horas desde su último mensaje, o nunca escribió.");
  return null;
}
async function sinAvisar(c: Ctx, contactoId: string, porque: string) {
  const [k] = await c.q<{ nombre: string }>("select nombre from contacto where id = $1", [contactoId]);
  if (k) await crearTarea(c, { texto: `Avisale a ${k.nombre} que entró su seña y el turno quedó confirmado. ${porque}`, vence: new Date(), contactoId, origen: "atencion" });
}
/** Se llama después de cerrar la transacción. */
export async function mandarAnuncio(negocioId: string, m: PorMandar): Promise<void> {
  const s = await despachar(negocioId, m.mensajeId);
  if (s.estado === "enviado" || !m.confirmado) return;
  await conSistema(negocioId, async (c) => {
    const [v] = await c.q<{ contacto_id: string }>("select v.contacto_id from mensaje m join conversacion v on v.id = m.conversacion_id where m.id = $1", [m.mensajeId]);
    if (v) await sinAvisar(c, v.contacto_id, `El mensaje automático no salió. ${s.error}`);
  });
}
const aplicar = (negocioId: string, cobroId: string, pagos: Pago[]) => conSistema(negocioId, async (c) => { const a = await aplicarPagos(c, cobroId, pagos); return a && anunciar(c, a); });

/**
 * Llegó un aviso sobre un pago. Del aviso solo se usa el número: lo demás se le pregunta a Mercado Pago con la clave del negocio.
 * Devuelve el mensaje que hay que mandar, si hay. Si Mercado Pago no contesta, falla: el aviso se vuelve a intentar.
 */
export async function procesarPago(negocioId: string, token: string, pagoId: string): Promise<PorMandar | null> {
  const p = await verPago(token, pagoId);
  if (!p) return null;
  const [b] = await conSistema(negocioId, (c) => c.q<{ monto: number; estado: string; pago_id: string | null }>("select monto, estado, pago_id from cobro where id::text = $1", [p.referencia]));
  if (!b) return null; // otra venta de la misma cuenta
  let pagos = [p];
  // Puede haber pagado en dos partes, o dos veces: ahí un solo pago no alcanza para saber.
  if (b.estado !== "pendiente" || p.monto !== b.monto || p.devuelto) {
    const otros = await buscarPagos(token, p.referencia).catch((e) => { if (e instanceof ErrorNegocio && (b.estado === "pendiente" || b.pago_id === p.id)) return []; throw e; });
    pagos = [p, ...otros.filter((x) => x.id !== p.id)];
  }
  return aplicar(negocioId, p.referencia, pagos);
}

/** Lugares guardados que vencieron. Antes de soltar cada uno se le pregunta a Mercado Pago: el aviso del pago puede haberse perdido. */
export async function revisarVencidos(negocioId: string, hasta: number): Promise<number> {
  const k = await claves(negocioId).catch((e) => { if (e instanceof ErrorNegocio) return null; throw e; });
  const lista = await conSistema(negocioId, (c) => c.q<{ turno_id: string; cobro_id: string | null; enlace: string | null; viejo: boolean }>(
    `select t.id as turno_id, b.id as cobro_id, b.enlace, coalesce(t.vence_en, b.creado_en) < now() - interval '1 day' as viejo from turno t left join cobro b on b.turno_id = t.id and b.estado = 'pendiente'
     where ((t.estado = 'retenido' and t.vence_en <= now()) or (t.estado = 'cancelado' and b.id is not null)) and not exists (select 1 from cobro x where x.turno_id = t.id and x.revisar <> '') order by b.creado_en limit 50`));
  let sueltos = 0, token = k?.token, contesta = true;
  for (const x of lista) {
    if (Date.now() > hasta) break;
    let pagos: Pago[] | null = null;
    if (x.cobro_id && x.enlace) {
      if (token && contesta) try { pagos = await buscarPagos(token, x.cobro_id); } catch (e) {
        if (!(e instanceof ErrorMercadoPago)) throw e;
        // Si no contestó por uno, no se le pregunta por los demás: cada espera se le saca a los otros negocios.
        contesta = e.estado !== null && e.estado < 500 && e.estado !== 429;
        if (e.estado === 401 || e.estado === 403) token = undefined;
      }
      // Sin respuesta queda para la próxima vuelta: mientras tanto ya no ocupa el lugar. Después de un día, o si la clave no sirve, se suelta igual y lo mira una persona.
      if (!pagos && token && !x.viejo) continue;
      const mensaje = pagos && (await aplicar(negocioId, x.cobro_id, pagos));
      if (mensaje) await mandarAnuncio(negocioId, mensaje);
    }
    // Pudo cambiar recién: por el pago, o porque una persona lo confirmó.
    await conSistema(negocioId, async (c) => {
      const suelto = await c.q("update turno set estado = 'cancelado', vence_en = null where id = $1 and estado = 'retenido' and vence_en <= now() and not exists (select 1 from cobro b where b.turno_id = $1 and b.revisar <> '') returning id", [x.turno_id]);
      if (pagos || !x.enlace) await c.q("update cobro set estado = 'vencido' where turno_id = $1 and estado = 'pendiente' and revisar = '' and exists (select 1 from turno t where t.id = $1 and t.estado = 'cancelado')", [x.turno_id]);
      else await cerrarSinSaber(c, token ? "en todo un día no contestó" : "la clave guardada ya no sirve, cargá una nueva en Ajustes, Cobros", x.turno_id);
      sueltos += suelto.length;
    });
  }
  return sueltos;
}
