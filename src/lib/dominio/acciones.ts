import "server-only";
import type { Ctx } from "../base";

/** Corre un cambio hecho por un agente y deja anotado cómo deshacerlo. Si falla, no queda nada. */
export function registrar<T>(c: Ctx, d: { pedidoId: string; agente: "interno" | "atencion"; herramienta: string }, fn: () => Promise<{ valor: T; resumen: string }>): Promise<T> {
  return c.intentar(async () => {
    const [{ id }] = await c.q<{ id: string }>("insert into accion (negocio_id, pedido_id, agente, usuario_id, herramienta) values ($1, $2, $3, $4, $5) returning id", [c.negocioId, d.pedidoId, d.agente, c.usuarioId, d.herramienta]);
    await c.q("select set_config('app.accion', $1, true)", [id]);
    const { valor, resumen } = await fn();
    await c.q("select set_config('app.accion', '', true)");
    await c.q("update accion set resumen = $2 where id = $1", [id, resumen.slice(0, 500)]);
    return valor;
  });
}
/** Deshace todo lo que salió de un pedido, o nada si alguien cambió algo después. */
export const deshacer = async (c: Ctx, pedidoId: string) => (await c.q<{ n: number }>("select deshacer_pedido($1) as n", [pedidoId]))[0].n;
