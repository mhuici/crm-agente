import "server-only";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio } from "../errores";
import { fechaLarga, plata } from "../fechas";
import { cambiarEstadoTurno, crearTarea, reservar, servicios, verTurno, type Turno } from "./agenda";
import { anotar } from "./contactos";
import { verNegocio } from "./negocios";

/** Lo que se puede mostrar de la cuenta de cobro. Las claves no salen de src/lib/mercadopago. */
export interface Cuenta { nombre: string; externo_id: string; minutos_espera: number; creado_en: Date }
export const verCuenta = async (c: Ctx) => (await c.q<Cuenta>("select nombre, externo_id, minutos_espera, creado_en from cuenta_cobro"))[0] ?? null;

/** Reserva un turno que queda esperando la seña: guarda el lugar y anota el cobro, las dos cosas o ninguna. El enlace se pide después (ver mercadopago/cobrar.ts). */
export async function reservarConSena(c: Ctx, d: Omit<Parameters<typeof reservar>[1], "esperaMin">): Promise<Turno> {
  const cuenta = await verCuenta(c), sena = (await servicios(c)).find((s) => s.id === d.servicioId)?.sena;
  if (!cuenta) throw new ErrorNegocio("sin_cobros", "Para pedir la seña, primero conectá Mercado Pago en Ajustes, Cobros.");
  if (!sena) throw new ErrorNegocio("sin_sena", "Ese servicio no tiene seña. Se carga en Ajustes, Servicios y horarios.");
  const t = await reservar(c, { ...d, esperaMin: cuenta.minutos_espera });
  await c.q("insert into cobro (negocio_id, turno_id, contacto_id, monto) values ($1, $2, $3, $4)", [c.negocioId, t.id, t.contacto_id, sena]);
  return verTurno(c, t.id);
}

/** La persona dice que la seña ya está: en efectivo, por transferencia o porque la vio en Mercado Pago. */
export async function cobrarAMano(c: Ctx, turnoId: string): Promise<Turno> {
  const { t, b } = await tomarCobro(c, { turnoId });
  if (!t || !b) throw new ErrorNegocio("no_esta", "Ese turno no tiene una seña pedida.");
  if (b.estado === "pagado") return t;
  if (t.estado !== "retenido" || b.estado !== "pendiente") throw new ErrorNegocio("turno_cerrado", "Ese turno ya no está esperando la seña.");
  await c.q("update cobro set estado = 'pagado', medio = 'manual', pagado_en = now(), revisar = '' where id = $1", [b.id]);
  await c.q("update turno set estado = 'reservado', vence_en = null where id = $1", [t.id]);
  return verTurno(c, t.id);
}

export interface Cobro { id: string; turno_id: string | null; contacto_id: string | null; monto: number; estado: "pendiente" | "pagado" | "vencido" | "anulado" | "devuelto"; medio: "mercadopago" | "manual"; preferencia_id: string | null; enlace: string | null; pago_id: string | null; revisar: string }
/** Toma la charla, el turno y su cobro, siempre en ese orden: dos avisos del mismo pago, o un aviso y una persona, pasan de a uno y sin trabarse. */
export async function tomarCobro(c: Ctx, d: { cobroId: string } | { turnoId: string }): Promise<{ t: Turno | null; b: Cobro | null }> {
  const id = "cobroId" in d ? d.cobroId : d.turnoId;
  const [x] = esUuid(id) ? await c.q<{ id: string; turno_id: string | null; contacto_id: string | null }>(`select id, turno_id, contacto_id from cobro where ${"cobroId" in d ? "id" : "turno_id"} = $1 order by creado_en desc limit 1`, [id]) : [];
  if (!x) return { t: null, b: null };
  if (x.contacto_id) {
    await c.q("select 1 from contacto where id = $1 for key share", [x.contacto_id]);
    await c.q("select 1 from conversacion where contacto_id = $1 for no key update", [x.contacto_id]);
  }
  if (x.turno_id) await c.q("select 1 from turno where id = $1 for no key update", [x.turno_id]);
  const [b] = await c.q<Cobro>("select id, turno_id, contacto_id, monto, estado, medio, preferencia_id, enlace, pago_id, revisar from cobro where id = $1 for update", [x.id]);
  return { b, t: b.turno_id ? await verTurno(c, b.turno_id) : null };
}

/** Un pago como lo cuenta Mercado Pago. `referencia` es el id del cobro. */
export interface Pago { id: string; referencia: string; estado: string; monto: number; devuelto: number; moneda: string }
/** Qué hay que decirle al cliente después de un pago. `null`: nada. */
export interface Anuncio { contactoId: string; texto: string; motivo: string | null }

const centavos = (n: number) => Math.round(n * 100);
const RECIBIDO = "Recibimos tu pago, gracias. Para dejar listo el turno te va a escribir una persona del equipo.";

/**
 * Pone al día un cobro con todos los pagos que tiene en Mercado Pago. Mira cómo están las cosas y no qué pasó: por eso da lo mismo
 * que el aviso llegue repetido, desordenado o dos a la vez. Lo que ya se había anotado no se vuelve a anotar.
 */
export async function aplicarPagos(c: Ctx, cobroId: string, pagos: Pago[]): Promise<Anuncio | null> {
  const { t, b } = await tomarCobro(c, { cobroId });
  if (!b) return null;
  const { zona } = await verNegocio(c);
  const de = t ? `${t.contacto} (${t.titulo}, ${fechaLarga(t.inicio, zona)})` : "un turno que ya no está";
  const tarea = (texto: string) => crearTarea(c, { texto, vence: new Date(), contactoId: b.contacto_id, origen: "atencion" });
  const marcar = async (revisar: string, texto: string) => {
    if (b.revisar === revisar) return false;
    await c.q("update cobro set revisar = $2 where id = $1", [b.id, revisar.slice(0, 300)]);
    await tarea(texto);
    return true;
  };
  const anuncio = (texto: string, motivo: string | null): Anuncio | null => (b.contacto_id ? { contactoId: b.contacto_id, texto, motivo } : null);

  const vivos = pagos.filter((p) => p.estado === "approved" || p.estado === "in_mediation");
  const volvieron = pagos.filter((p) => p.estado === "refunded" || p.estado === "charged_back");
  if (!vivos.length && !volvieron.length) return null; // pendiente o rechazado: todavía no pasó nada
  const cobrado = b.estado === "pagado" || b.estado === "devuelto";
  const entro = vivos.reduce((n, p) => n + centavos(p.monto) - centavos(p.devuelto), 0), falta = centavos(b.monto) - entro;

  if (!entro) {
    if (b.estado === "devuelto") return null;
    const contracargo = volvieron.some((p) => p.estado === "charged_back");
    await c.q("update cobro set estado = 'devuelto', pagado_en = coalesce(pagado_en, now()), pago_id = coalesce(pago_id, $2) where id = $1", [b.id, volvieron[0]?.id ?? vivos[0].id]);
    await tarea(`${contracargo ? "El banco le sacó al negocio" : "Se devolvió"} la seña de ${plata(b.monto)} de ${de}.${t?.estado === "reservado" ? " El turno sigue reservado: decidí si lo mantenés." : ""}`);
    return null;
  }
  // Dólares por pesos no es la misma plata aunque el número coincida.
  if (falta > 0 || vivos.some((p) => p.moneda !== "ARS")) {
    if (b.medio === "manual" && b.pago_id) return null; // una persona ya lo vio y la dio por cobrada
    await c.q("update cobro set pago_id = coalesce(pago_id, $2) where id = $1", [b.id, vivos[0].id]);
    const total = vivos.map((p) => `${p.moneda === "ARS" ? "" : `${p.moneda} `}${plata(p.monto - p.devuelto)}`).join(" y ");
    const nuevo = await marcar(`Entró ${total} y la seña es de ${plata(b.monto)}.`, `Revisar la seña de ${de}: entró ${total} y era de ${plata(b.monto)}. ${cobrado ? "El turno sigue como estaba." : "El turno no se confirmó solo."}`);
    if (cobrado || !nuevo) return null;
    // Hasta que alguien lo mire, el lugar no se suelta.
    if (t?.estado === "retenido") await c.q("update turno set vence_en = inicio where id = $1", [t.id]);
    return anuncio(RECIBIDO, `Pagó ${total} de seña y era de ${plata(b.monto)}. Hay que revisarlo en Mercado Pago.`);
  }
  if (cobrado) {
    if (b.estado === "devuelto") return null;
    if (b.medio === "manual" && !b.pago_id) await marcar("También entró un pago por Mercado Pago.", `Revisar la seña de ${de}: estaba marcada como cobrada a mano y también entró un pago por Mercado Pago. Si pagó dos veces, devolvé una.`);
    else if (falta < 0) await marcar(`Entró ${plata(entro / 100)} y la seña es de ${plata(b.monto)}.`, `Revisar la seña de ${de}: entró ${plata(entro / 100)} y era de ${plata(b.monto)}. Puede que haya pagado dos veces.`);
    else if (vivos.some((p) => p.estado === "in_mediation")) await marcar("Hay un reclamo por este pago.", `${de} abrió un reclamo en Mercado Pago por la seña de ${plata(b.monto)}. Contestalo desde ahí.`);
    return null;
  }

  await c.q("update cobro set estado = 'pagado', medio = 'mercadopago', pagado_en = now(), pago_id = $2, revisar = '' where id = $1", [b.id, vivos[0].id]);
  if (t?.estado === "retenido") await c.q("update turno set estado = 'reservado', vence_en = null where id = $1", [t.id]);
  if (t?.estado === "cumplido" || t?.estado === "ausente") return null; // vino sin esperar la seña y el pago entró después
  if (t && (t.estado !== "cancelado" || (b.estado !== "anulado" && (await volverAReservar(c, t))))) {
    await anotar(c, t.contacto_id, `Pagó la seña de ${plata(b.monto)} por Mercado Pago. El turno quedó confirmado: ${t.titulo}, ${fechaLarga(t.inicio, zona)}.`, "atencion");
    return anuncio(`¡Listo! Recibimos la seña de ${plata(b.monto)} y tu turno quedó confirmado: ${t.titulo}, ${fechaLarga(t.inicio, zona)}. ¡Te esperamos!`, null);
  }
  const porque = !t || b.estado === "anulado" ? "el turno ya se había cancelado" : "pagó tarde y el lugar ya no está libre";
  await tarea(`Pagó la seña de ${plata(b.monto)} de ${de}, pero ${porque}. Ofrecele otro horario o devolvésela desde Mercado Pago.`);
  return anuncio(RECIBIDO, `Pagó la seña de ${plata(b.monto)}, pero ${porque}. Ofrecele otro horario o devolvésela desde Mercado Pago.`);
}
/** Pagó después de que se soltó el lugar: si nadie lo ocupó, se confirma igual. */
async function volverAReservar(c: Ctx, t: Turno): Promise<boolean> {
  const [sigue] = await c.q("select 1 from recurso r where r.id = $1 and r.activo and $2 > now() and not exists (select 1 from bloqueo b where (b.recurso_id is null or b.recurso_id = r.id) and tstzrange(b.inicio, b.fin) && tstzrange($2, $3))", [t.recurso_id, t.inicio, t.fin]);
  if (!sigue) return false;
  try { await cambiarEstadoTurno(c, t.id, "reservado"); return true; }
  catch (e) { if (e instanceof ErrorNegocio && e.codigo === "turno_ocupado") return false; throw e; }
}
