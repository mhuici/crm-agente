import "server-only";
import { esUuid, type Ctx } from "../base";
import { ErrorNegocio, noEsta } from "../errores";
import { etapas, limpiar } from "./contactos";

/** "Si pasa N días en tal etapa, hacer esto." Acá se configura; lo ejecuta la tarea programada. */
export interface Seguimiento { id: string; etapa_id: string; etapa: string; dias: number; accion: "tarea" | "mensaje"; texto: string; plantilla: string | null; activo: boolean }
export interface DatosSeguimiento { etapaId: string; dias: number; accion: "tarea" | "mensaje"; texto: string; plantilla?: string | null; activo?: boolean }

export const seguimientos = (c: Ctx) => c.q<Seguimiento>(
  "select s.id, s.etapa_id, e.nombre as etapa, s.dias, s.accion, s.texto, s.plantilla, s.activo from seguimiento s join etapa e on e.id = s.etapa_id order by e.orden, s.dias, s.id");

/**
 * Crea o cambia una regla. Devuelve a cuántos contactos deja afuera por llevar ya más días que los pedidos.
 * Sin `conAtrasados`, una regla nueva no se dispara de golpe para todos los que ya estaban quietos: vale de acá en adelante.
 */
export async function guardarSeguimiento(c: Ctx, d: DatosSeguimiento, o: { id?: string; conAtrasados?: boolean } = {}): Promise<number> {
  const texto = limpiar(d.texto, 1000), plantilla = d.accion === "mensaje" ? limpiar(d.plantilla, 512) || null : null, activo = d.activo ?? true;
  if (!Number.isInteger(d.dias) || d.dias < 1 || d.dias > 365) throw new ErrorNegocio("dato_invalido", "Los días van de 1 a 365.");
  if (d.accion !== "tarea" && d.accion !== "mensaje") throw new ErrorNegocio("dato_invalido", "Elegí si crea una tarea o manda un mensaje.");
  if (!texto) throw new ErrorNegocio("dato_invalido", d.accion === "tarea" ? "Escribí qué hay que hacer." : "Escribí el mensaje.");
  if (plantilla && !/^[a-z0-9_]+$/.test(plantilla)) throw new ErrorNegocio("dato_invalido", "El nombre de la plantilla lleva solo minúsculas, números y guion bajo, igual que en Meta.");
  if (!(await etapas(c)).some((e) => e.id === d.etapaId)) throw noEsta("La etapa");

  let id = o.id, antes: { etapa_id: string; dias: number; activo: boolean } | undefined;
  if (id) {
    [antes] = esUuid(id) ? await c.q<NonNullable<typeof antes>>("select etapa_id, dias, activo from seguimiento where id = $1 for update", [id]) : [];
    if (!antes) throw noEsta("La regla");
    await c.q("update seguimiento set etapa_id = $2, dias = $3, accion = $4, texto = $5, plantilla = $6, activo = $7 where id = $1", [id, d.etapaId, d.dias, d.accion, texto, plantilla, activo]);
  } else {
    [{ id }] = await c.q<{ id: string }>("insert into seguimiento (negocio_id, etapa_id, dias, accion, texto, plantilla, activo) values ($1, $2, $3, $4, $5, $6, $7) returning id", [c.negocioId, d.etapaId, d.dias, d.accion, texto, plantilla, activo]);
  }
  const alcanzaAMas = !antes?.activo || antes.etapa_id !== d.etapaId || antes.dias > d.dias;
  if (!activo || o.conAtrasados || !alcanzaAMas) return 0;
  return (await c.q(
    `insert into seguimiento_hecho (negocio_id, seguimiento_id, contacto_id, etapa_desde)
     select negocio_id, $1, id, etapa_desde from contacto where etapa_id = $2 and etapa_desde <= now() - make_interval(days => $3) on conflict do nothing returning 1`, [id, d.etapaId, d.dias])).length;
}

export async function borrarSeguimiento(c: Ctx, id: string): Promise<void> {
  if (!esUuid(id) || !(await c.q("delete from seguimiento where id = $1 returning id", [id])).length) throw noEsta("La regla");
}
