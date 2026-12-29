import "server-only";
import { esUuid, type Ctx } from "../base";
import { limpiar } from "../dominio/contactos";
import { ErrorNegocio, noEsta } from "../errores";

/** Textos cortos que el equipo inserta en una charla con un toque. Los escribe quien administra: así nadie inventa precios. */
export interface Respuesta { id: string; titulo: string; texto: string }
export const TOPE_RESPUESTAS = 30;

export const respuestas = (c: Ctx) => c.q<Respuesta>("select id, titulo, texto from respuesta order by creada_en, id");

const exigir = (c: Ctx) => { if (c.rol !== "implementador" && c.rol !== "duenio") throw new ErrorNegocio("sin_permiso", "Las respuestas rápidas las cambia quien administra el negocio."); };

/** Con `id` cambia esa; sin `id`, agrega una. */
export async function guardarRespuesta(c: Ctx, d: { id?: string | null; titulo: unknown; texto: unknown }): Promise<void> {
  exigir(c);
  const texto = limpiar(d.texto, 1000), titulo = limpiar(d.titulo, 40);
  if (!titulo || !texto) throw new ErrorNegocio("dato_invalido", "Faltan el nombre o el texto.");
  if (d.id != null) {
    if (!esUuid(d.id) || !(await c.q("update respuesta set titulo = $2, texto = $3 where id = $1 returning id", [d.id, titulo, texto])).length) throw noEsta("Esa respuesta");
    return;
  }
  if ((await c.q("select 1 from respuesta")).length >= TOPE_RESPUESTAS) throw new ErrorNegocio("dato_invalido", `Hay lugar para ${TOPE_RESPUESTAS}. Borrá una que no uses.`);
  await c.q("insert into respuesta (negocio_id, titulo, texto) values ($1, $2, $3)", [c.negocioId, titulo, texto]);
}
export async function borrarRespuesta(c: Ctx, id: string): Promise<void> {
  exigir(c);
  if (!esUuid(id) || !(await c.q("delete from respuesta where id = $1 returning id", [id])).length) throw noEsta("Esa respuesta");
}
