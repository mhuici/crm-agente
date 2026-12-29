import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { conNegocio, suelta, type Ctx, type Rol } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { canonico, extraer } from "../ia/precios";
import { PLANTILLAS, type ClavePlantilla } from "./plantillas";

export interface Negocio {
  id: string; nombre: string; rubro: string; zona: string; info: string; agente_activo: boolean;
  tope_respuestas: number; paso_turnos_min: number; anticipacion_min: number;
}
export interface NegocioEnLista { id: string; nombre: string; rubro: string; rol: Rol; abono: number | null }

export const misNegocios = (usuarioId: string) => suelta<NegocioEnLista>("select * from mis_negocios($1)", [usuarioId]);
export const esImplementador = async (usuarioId: string) => (await suelta<{ si: boolean }>("select es_implementador($1) as si", [usuarioId]))[0].si;

export async function verNegocio(c: Ctx): Promise<Negocio> {
  const [n] = await c.q<Negocio>("select id, nombre, rubro, zona, info, agente_activo, tope_respuestas, paso_turnos_min, anticipacion_min from negocio where id = $1", [c.negocioId]);
  if (!n) throw noEsta("El negocio");
  return n;
}

/** Crea un negocio desde una plantilla. Solo quien implementa. */
export async function crearNegocio(usuarioId: string, d: { nombre: string; plantilla: ClavePlantilla }): Promise<string> {
  const p = PLANTILLAS[d.plantilla];
  const nombre = d.nombre.trim();
  if (!p || !nombre) throw new ErrorNegocio("dato_invalido", "Poné un nombre y elegí un rubro.");
  const [{ id }] = await suelta<{ id: string }>("select crear_negocio($1, $2, $3) as id", [usuarioId, nombre, p.rubro]);
  await conNegocio(usuarioId, id, (c) => cargarModelo(c, p));
  return id;
}

export interface Modelo {
  etapas: { nombre: string; tipo?: "abierta" | "ganada" | "perdida" }[];
  campos: string[];
  seguimientos: { etapa: string; dias: number; texto: string; accion?: "tarea" | "mensaje"; activo?: boolean }[];
}
async function cargarModelo(c: Ctx, m: Modelo) {
  for (const [i, e] of m.etapas.entries()) await c.q("insert into etapa (negocio_id, nombre, orden, tipo) values ($1, $2, $3, $4)", [c.negocioId, e.nombre, i + 1, e.tipo ?? "abierta"]);
  for (const [i, n] of m.campos.entries()) await c.q("insert into campo (negocio_id, nombre, orden) values ($1, $2, $3)", [c.negocioId, n, i + 1]);
  for (const s of m.seguimientos) await c.q("insert into seguimiento (negocio_id, etapa_id, dias, texto, accion, activo) select $1, id, $3, $4, $5, $6 from etapa where nombre = $2", [c.negocioId, s.etapa, s.dias, s.texto, s.accion ?? "tarea", s.activo ?? true]);
  await c.q("insert into recurso (negocio_id, nombre) values ($1, 'Agenda')", [c.negocioId]);
}

/**
 * Copia etapas, datos y seguimientos. Nunca contactos, chats, precios ni información del negocio: el seguimiento que nombra plata se queda.
 * Los que mandan mensajes llegan pausados, porque están escritos para los clientes de otro, y sin la plantilla, que es de la otra cuenta de Meta.
 */
export async function copiarNegocio(usuarioId: string, origenId: string, nombre: string): Promise<string> {
  if (!nombre.trim()) throw new ErrorNegocio("dato_invalido", "Poné un nombre.");
  const m = await conNegocio(usuarioId, origenId, async (c) => {
    if (c.rol !== "implementador") throw new ErrorNegocio("sin_permiso", "Solo quien implementa puede copiar un negocio.");
    return {
      rubro: (await verNegocio(c)).rubro,
      etapas: await c.q<{ nombre: string; tipo: "abierta" | "ganada" | "perdida" }>("select nombre, tipo from etapa order by orden"),
      campos: (await c.q<{ nombre: string }>("select nombre from campo order by orden")).map((x) => x.nombre),
      seguimientos: (await c.q<Modelo["seguimientos"][number]>("select e.nombre as etapa, s.dias, s.texto, s.accion, s.activo and s.accion = 'tarea' as activo from seguimiento s join etapa e on e.id = s.etapa_id")).filter((s) => !extraer(canonico(s.texto)).length),
    };
  });
  const [{ id }] = await suelta<{ id: string }>("select crear_negocio($1, $2, $3) as id", [usuarioId, nombre.trim(), m.rubro]);
  await conNegocio(usuarioId, id, (c) => cargarModelo(c, m));
  return id;
}

export const huella = (token: string) => createHash("sha256").update(token).digest("hex");

/** Devuelve el token una sola vez: en la base queda solo su huella. */
export async function invitar(c: Ctx, rol: Exclude<Rol, "sistema">): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await c.q("insert into invitacion (negocio_id, rol, huella, creada_por) values ($1, $2, $3, $4)", [c.negocioId, rol, huella(token), c.usuarioId]);
  return token;
}
export const verInvitacion = async (token: string) => (await suelta<{ negocio: string; rol: Rol }>("select * from ver_invitacion($1)", [huella(token)]))[0] ?? null;
export const aceptarInvitacion = async (usuarioId: string, token: string) => (await suelta<{ id: string }>("select aceptar_invitacion($1, $2) as id", [usuarioId, huella(token)]))[0].id;
export const miembros = (c: Ctx) => c.q<{ usuario_id: string; nombre: string; correo: string; rol: Rol }>("select * from miembros_del_negocio()");
