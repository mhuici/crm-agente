import "server-only";
import { conSistema, type Ctx } from "../base";
import { cifrar, descifrar } from "../cifrado";
import { cambiarEstadoTurno, crearTarea } from "../dominio/agenda";
import { verCuenta } from "../dominio/cobros";
import { verNegocio } from "../dominio/negocios";
import { ErrorNegocio } from "../errores";
import { fechaLarga, plata } from "../fechas";
import { ErrorMercadoPago, vencerEnlace, verCuentaDe } from "./api";

const soloAdmin = (c: Ctx) => { if (c.rol !== "implementador" && c.rol !== "duenio") throw new ErrorNegocio("sin_permiso", "Eso lo cambia quien administra el negocio."); };
type Abrir = <T>(fn: (c: Ctx) => Promise<T>) => Promise<T>;

/** Las claves de la cuenta conectada. Solo en memoria y para hablar con Mercado Pago: no van a la pantalla ni a un registro. */
export async function leerClaves(c: Ctx): Promise<{ token: string; firma: string } | null> {
  const [x] = await c.q<{ token_cifrado: string; firma_cifrada: string }>("select token_cifrado, firma_cifrada from cuenta_cobro");
  if (!x) return null;
  try { return { token: descifrar(x.token_cifrado, c.negocioId), firma: descifrar(x.firma_cifrada, c.negocioId) }; }
  catch { throw new ErrorNegocio("mercadopago", "No se pudieron leer las claves de Mercado Pago guardadas. Volvé a cargarlas en Ajustes, Cobros."); }
}
export const claves = (negocioId: string) => conSistema(negocioId, leerClaves);

/** Conecta la cuenta, o cambia las claves de la que ya está. Primero le pregunta a Mercado Pago de quién es, sin la base tomada. */
export async function conectar(abrir: Abrir, d: { token: string; firma: string }): Promise<void> {
  const token = d.token.trim(), firma = d.firma.trim();
  if (/^TEST-/i.test(token)) throw new ErrorNegocio("dato_invalido", "Esa clave es de prueba y no cobra. Copiá el Access Token de las credenciales de producción.");
  if (!/^APP_USR-[\x21-\x7e]{20,1000}$/.test(token)) throw new ErrorNegocio("dato_invalido", "El Access Token no parece completo. Empieza con APP_USR- y se copia entero, sin espacios. No es la Public Key.");
  if (!/^[\x21-\x7e]{16,500}$/.test(firma)) throw new ErrorNegocio("dato_invalido", "La clave secreta de los avisos no parece completa. Copiala entera, sin espacios.");
  if (firma === token) throw new ErrorNegocio("dato_invalido", "Pegaste dos veces lo mismo. La clave secreta está en Webhooks, no en las credenciales.");
  await abrir(async (c) => soloAdmin(c));
  const u = await verCuentaDe(token).catch((e) => {
    if (e instanceof ErrorMercadoPago && e.estado !== null && e.estado < 500) throw new ErrorNegocio("mercadopago", "Mercado Pago no reconoce ese Access Token. Revisá que esté entero y que sea el de producción.");
    throw e;
  });
  if (u.pais !== "MLA") throw new ErrorNegocio("dato_invalido", "Esa cuenta de Mercado Pago no es de Argentina: no puede cobrar en pesos.");
  await abrir(async (c) => {
    soloAdmin(c);
    const a = await verCuenta(c);
    // Los pagos que faltan están en la otra cuenta: con esta clave no se los podría ver.
    if (a && a.externo_id !== u.id) throw new ErrorNegocio("cuenta_en_uso", `Ya está conectada la cuenta de ${a.nombre}. Para cambiarla por otra, primero desconectala.`);
    await c.q(
      `insert into cuenta_cobro (negocio_id, externo_id, nombre, token_cifrado, firma_cifrada) values ($1, $2, $3, $4, $5)
       on conflict (negocio_id) do update set nombre = excluded.nombre, token_cifrado = excluded.token_cifrado, firma_cifrada = excluded.firma_cifrada`,
      [c.negocioId, u.id, `${u.nombre}${u.prueba ? " (cuenta de prueba)" : ""}`, cifrar(token, c.negocioId), cifrar(firma, c.negocioId)]);
  });
}

export async function guardarEspera(c: Ctx, minutos: number): Promise<void> {
  soloAdmin(c);
  if (!Number.isInteger(minutos) || minutos < 15 || minutos > 1440) throw new ErrorNegocio("dato_invalido", "El lugar se puede guardar entre 15 minutos y 24 horas.");
  if (!(await c.q("update cuenta_cobro set minutos_espera = $1 returning 1", [minutos])).length) throw new ErrorNegocio("sin_cobros", "Primero conectá Mercado Pago.");
}

/** Cierra las señas de lugares ya soltados por las que nadie le pudo preguntar a Mercado Pago. Si el cliente llegó a tener el enlace, pudo haber pagado: queda una tarea. */
export async function cerrarSinSaber(c: Ctx, porque: string, turnoId: string | null = null): Promise<void> {
  const { zona } = await verNegocio(c);
  const bs = await c.q<{ contacto_id: string; nombre: string; titulo: string; inicio: Date; monto: number; enlace: string | null }>(
    `update cobro b set estado = 'vencido' from turno t join contacto k on k.id = t.contacto_id
     where t.id = b.turno_id and t.estado = 'cancelado' and b.estado = 'pendiente' and b.revisar = '' and ($1::uuid is null or t.id = $1) returning t.contacto_id, k.nombre, t.titulo, t.inicio, b.monto, b.enlace`, [turnoId]);
  for (const b of bs) if (b.enlace) await crearTarea(c, { texto: `Mirar en Mercado Pago si ${b.nombre} pagó la seña de ${plata(b.monto)} (${b.titulo}, ${fechaLarga(b.inicio, zona)}): ${porque}. El lugar ya se soltó.`, vence: new Date(), contactoId: b.contacto_id, origen: "atencion" });
}

/** Turnos que en este momento esperan la seña. */
export const enEspera = async (c: Ctx) => (await c.q<{ n: number }>("select count(*) as n from turno where estado = 'retenido' and vence_en > now()"))[0].n;

/**
 * Borra la cuenta y sus claves. Desde ese momento no hay cómo saber si alguien paga: los que esperaban quedan reservados sin seña,
 * con una tarea por cada uno, y sus enlaces dejan de servir.
 */
export async function desconectar(abrir: Abrir): Promise<number> {
  const antes = await abrir(async (c) => {
    soloAdmin(c);
    // Si las claves ya no se pueden leer, igual se tiene que poder desconectar.
    const k = await leerClaves(c).catch((e) => { if (e instanceof ErrorNegocio) return null; throw e; });
    return { token: k?.token, preferencias: await c.q<{ id: string }>("select b.preferencia_id as id from cobro b join turno t on t.id = b.turno_id where b.estado = 'pendiente' and b.preferencia_id is not null and t.estado = 'retenido' limit 50") };
  });
  if (antes.token) await Promise.allSettled(antes.preferencias.map((p) => vencerEnlace(antes.token!, p.id)));
  return abrir(async (c) => {
    soloAdmin(c);
    const { zona } = await verNegocio(c);
    const ts = await c.q<{ id: string; contacto_id: string; nombre: string; titulo: string; inicio: Date; monto: number | null }>(
      "select t.id, t.contacto_id, k.nombre, t.titulo, t.inicio, (select monto from cobro b where b.turno_id = t.id and b.estado = 'pendiente' limit 1) as monto from turno t join contacto k on k.id = t.contacto_id where t.estado = 'retenido' and t.vence_en > now() order by t.id");
    for (const t of ts) {
      await cambiarEstadoTurno(c, t.id, "reservado");
      await crearTarea(c, { texto: `Mirar en Mercado Pago si ${t.nombre} pagó la seña${t.monto ? ` de ${plata(t.monto)}` : ""} (${t.titulo}, ${fechaLarga(t.inicio, zona)}): se desconectó la cuenta mientras esperaba. El turno quedó reservado.`, vence: new Date(), contactoId: t.contacto_id, origen: "persona" });
    }
    // Lo que ya había vencido se suelta acá: sin cuenta, nadie más le va a preguntar a Mercado Pago.
    await c.q("update turno set estado = 'cancelado', vence_en = null where estado = 'retenido'");
    await cerrarSinSaber(c, "se desconectó la cuenta antes de saberlo");
    await c.q("update cobro set estado = 'vencido' where estado = 'pendiente'");
    await c.q("delete from cuenta_cobro");
    return ts.length;
  });
}
