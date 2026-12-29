"use server";
import { revalidatePath } from "next/cache";
import { exigirAdmin, hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import type { Rol } from "@/lib/base";
import { invitar, miembros } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { leerPrecio } from "./agenda/precio";

export async function guardarNegocio(id: string, d: FormData): Promise<Resultado<void>> {
  const nombre = String(d.get("nombre") ?? "").trim(), rubro = String(d.get("rubro") ?? "").trim().slice(0, 80);
  const r = await hacer(id, async (c) => {
    exigirAdmin(c);
    if (!nombre) throw new ErrorNegocio("dato_invalido", "Falta el nombre.");
    await c.q("update negocio set nombre = $2, rubro = $3 where id = $1", [c.negocioId, nombre.slice(0, 80), rubro]);
  });
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${id}`, "layout");
  return r;
}

export async function guardarAbono(id: string, d: FormData): Promise<Resultado<void>> {
  const monto = leerPrecio(String(d.get("monto") ?? ""));
  return hacer(id, async (c) => {
    if (c.rol !== "implementador") throw new ErrorNegocio("sin_permiso", "El abono lo ve solo quien implementa.");
    if (Number.isNaN(monto)) throw new ErrorNegocio("dato_invalido", "No se entiende el monto. Escribilo así: 90.000.");
    if (monto === null) await c.q("delete from abono where negocio_id = $1", [c.negocioId]);
    else await c.q("insert into abono (negocio_id, monto) values ($1, $2) on conflict (negocio_id) do update set monto = excluded.monto", [c.negocioId, monto]);
  });
}

/** Devuelve la ruta del enlace: se muestra una sola vez. */
export async function crearInvitacion(id: string, rol: Exclude<Rol, "sistema">): Promise<Resultado<string>> {
  return hacer(id, async (c) => { exigirAdmin(c); return `/invitacion/${await invitar(c, rol)}`; });
}

export async function sacarMiembro(id: string, usuarioId: string): Promise<Resultado<void>> {
  const r = await hacer(id, async (c) => {
    exigirAdmin(c);
    const todos = await miembros(c);
    const quien = todos.find((m) => m.usuario_id === usuarioId);
    if (!quien) return;
    if (quien.usuario_id === c.usuarioId) throw new ErrorNegocio("sin_permiso", "No te podés sacar a vos.");
    if (quien.rol === "implementador" && c.rol !== "implementador") throw new ErrorNegocio("sin_permiso", "Para sacar a quien implementa, pedíselo directamente.");
    await c.q("delete from miembro where usuario_id = $1", [usuarioId]);
  });
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${id}/ajustes`);
  return r;
}
