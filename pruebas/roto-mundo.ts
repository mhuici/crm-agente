import { randomUUID } from "node:crypto";
import { cifrar } from "@/lib/cifrado";
import { admin, negocio, persona } from "./base";
import { CLAVE, CUENTA } from "./meta-falsa.mjs";
import { FIRMA, TOKEN } from "./mp-falso.mjs";

/** Las tablas que son de un negocio. */
export const TABLAS = async () => (await admin.query<{ t: string }>("select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'negocio_id' join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1")).rows.map((r) => r.t);
/** Todo lo que tiene guardado un negocio, tabla por tabla. */
export async function foto(id: string): Promise<Record<string, string[]>> {
  const r: Record<string, string[]> = { negocio: (await admin.query("select n::text as x from negocio n where id = $1", [id])).rows.map((x) => x.x) };
  for (const t of await TABLAS()) r[t] = (await admin.query(`select t::text as x from "${t}" t where negocio_id = $1 order by 1`, [id])).rows.map((x) => x.x);
  return r;
}

export type Mundo = Awaited<ReturnType<typeof mundo>>;
let cuantos = 0;
/** Un negocio con una fila de cada cosa, y una persona de cada rol. */
export async function mundo() {
  const x = await negocio(), n = x.id, duenio = await persona(), equipo = await persona(), numero = `8${Date.now()}${++cuantos}`;
  const una = async (sql: string, ...v: unknown[]): Promise<string> => (await admin.query(`${sql} returning id`, [n, ...v])).rows[0].id;
  await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, 'duenio'), ($1, $3, 'equipo')", [n, duenio, equipo]);
  const etapas = (await admin.query("select id from etapa where negocio_id = $1 order by orden", [n])).rows.map((r) => r.id as string);
  const recurso = (await admin.query("select id from recurso where negocio_id = $1", [n])).rows[0].id as string, campo = (await admin.query("select id from campo where negocio_id = $1", [n])).rows[0].id as string, regla = (await admin.query("select id from seguimiento where negocio_id = $1", [n])).rows[0].id as string;
  const contacto = await una("insert into contacto (negocio_id, nombre, telefono, etapa_id) values ($1, 'Secreta Persona', $2, $3)", `54911${String(20000000 + cuantos)}`, etapas[0]);
  const servicio = await una("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000)");
  const turno = await una("insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin) values ($1, $2, $3, $4, 'Limpieza', now() + interval '3 days', now() + interval '3 days 1 hour')", recurso, contacto, servicio);
  const canal = await una("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado) values ($1, $2, $3, '+54', $4)", numero, CUENTA, cifrar(CLAVE, n));
  const charla = await una("insert into conversacion (negocio_id, contacto_id, canal_id, wa_numero, ultimo_cliente_en, sin_leer) values ($1, $2, $3, $4, now(), 1)", contacto, canal, String(5491100000000 + cuantos));
  const mensaje = await una("insert into mensaje (negocio_id, conversacion_id, autor, tipo, texto, adjunto) values ($1, $2, 'cliente', 'imagen', 'Imagen', '{\"id\":\"700\",\"mime\":\"image/png\",\"nombre\":\"\"}')", charla);
  await admin.query("insert into cuenta_cobro (negocio_id, externo_id, nombre, token_cifrado, firma_cifrada) values ($1, '1', 'Titular', $2, $3)", [n, cifrar(TOKEN, n), cifrar(FIRMA, n)]);
  const pedido = await una("insert into pedido (negocio_id, usuario_id, texto) values ($1, $2, 'Cambiá algo')", equipo);
  const accion = await una("insert into accion (negocio_id, pedido_id, agente, herramienta, resumen) values ($1, $2, 'interno', 'x', 'Hizo algo')", pedido);
  for (const sql of [
    `insert into accion_cambio (negocio_id, accion_id, tabla, fila_id) values ($1, '${accion}', 'nota', '${randomUUID()}')`,
    "insert into abono (negocio_id, monto) values ($1, 90000)", "insert into uso_ia (negocio_id, dia, agente, modelo) values ($1, now(), 'interno', 'x')",
    "insert into examen (negocio_id, huella, modelo, total, bien, resultado) values ($1, 'x', 'x', 1, 1, '{\"estado\":\"listo\",\"casos\":[]}')",
    `insert into invitacion (negocio_id, rol, huella, creada_por) values ($1, 'equipo', '${randomUUID()}', '${duenio}')`,
    `insert into suscripcion (negocio_id, usuario_id, direccion, clave, secreto) values ($1, '${duenio}', 'https://fcm.googleapis.com/${randomUUID()}', 'x', 'x')`,
    `insert into nota (negocio_id, contacto_id, texto, autor) values ($1, '${contacto}', 'Una nota', 'persona')`,
    `insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, '${recurso}', 2, '10:00', '14:00')`,
    `insert into servicio_recurso (negocio_id, servicio_id, recurso_id) values ($1, '${servicio}', '${recurso}')`,
    `insert into seguimiento_hecho (negocio_id, seguimiento_id, contacto_id, etapa_desde) values ($1, '${regla}', '${contacto}', now())`,
    // Sin turno: así no cambia lo que se puede hacer con él.
    `insert into cobro (negocio_id, contacto_id, monto) values ($1, '${contacto}', 10000)`,
  ]) await admin.query(sql, [n]);
  return {
    ...x, implementador: x.usuario, duenio, equipo, etapa: etapas[0], otra: etapas[1], campo, regla, recurso, contacto, servicio, turno, charla, mensaje, pedido,
    tarea: await una("insert into tarea (negocio_id, contacto_id, texto, vence_en) values ($1, $2, 'Llamar', now())", contacto),
    bloqueo: await una("insert into bloqueo (negocio_id, inicio, fin) values ($1, now(), now() + interval '1 hour')"),
    saber: await una("insert into saber (negocio_id, pregunta, respuesta) values ($1, '¿Tienen estacionamiento?', 'Sí')"),
    duda: await una("insert into duda (negocio_id, conversacion_id, contacto_id, pregunta) values ($1, $2, $3, '¿Hacen masajes?')", charla, contacto),
    rapida: await una("insert into respuesta (negocio_id, titulo, texto) values ($1, 'Dirección', 'Calle 1')"),
  };
}
