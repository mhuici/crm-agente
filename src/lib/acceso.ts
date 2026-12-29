import "server-only";
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { conNegocio, pool, type Ctx } from "./base";
import { ErrorNegocio, sinAcceso } from "./errores";
import { SIN_SESION } from "./sesion";

/** El nombre lo ve todo el equipo, en cada mensaje. Se corta acá porque el límite de la pantalla se saltea armando el pedido. La foto no se usa. */
const prolijo = async <T extends { name?: string }>(u: T) => ({ data: { ...u, ...(u.name && { name: u.name.trim().slice(0, 80) }), image: null } });

/** Con la sesión cerrada, better-auth borra la cookie. Adentro de una acción eso hace que Next vuelva a armar la página, y esa persona termina en Entrar sin lo que estaba escribiendo. La cookie vieja no abre nada. */
const dejarCookie = () => ({
  id: "dejar-cookie",
  hooks: { after: [{ matcher: (c: { path?: string }) => c.path === "/get-session", handler: createAuthMiddleware(async (c) => { if (!c.context.returned) c.context.responseHeaders?.delete("set-cookie"); }) }] },
});

function crear() {
  return betterAuth({
    database: pool("DATABASE_URL_AUTH"),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    basePath: "/api/acceso",
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128, revokeSessionsOnPasswordReset: true },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, storage: "database" },
    databaseHooks: { user: { create: { before: prolijo }, update: { before: prolijo } } },
    plugins: [dejarCookie(), nextCookies()],
  });
}
let instancia: ReturnType<typeof crear> | undefined;
/** Se crea en el primer uso: así `next build` no necesita la base. */
export const acceso = () => (instancia ??= crear());

export interface Persona { id: string; nombre: string; correo: string }

export const personaActual = cache(async (): Promise<Persona | null> => {
  const s = await acceso().api.getSession({ headers: await headers() });
  return s ? { id: s.user.id, nombre: s.user.name, correo: s.user.email } : null;
});

export async function exigirPersona(): Promise<Persona> {
  return (await personaActual()) ?? redirect("/entrar");
}

/** Para páginas: abre el negocio con la persona de la sesión, o muestra "no encontrado" si no es miembro. */
export async function abrir<T>(negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<T> {
  const p = await exigirPersona();
  try { return await conNegocio(p.id, negocioId, fn); }
  catch (e) { if (e instanceof ErrorNegocio && e.codigo === "sin_acceso") notFound(); throw e; }
}

/** Para páginas de quien administra. El marco y la página se arman a la vez, así que cada página lo controla: que el marco diga "no encontrado" no frena lo que ella manda. */
export const abrirAdmin = <T>(negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<T> => abrir(negocioId, async (c) => {
  if (c.rol === "equipo") throw sinAcceso();
  return fn(c);
});

export type Resultado<T = undefined> = { ok: true; valor: T } | { ok: false; error: string };
export const sinSesion = { ok: false, error: SIN_SESION } as const;
/** Después de una acción. Sin sesión no: volver a armar la página lleva a Entrar y se pierde lo que se estaba escribiendo. */
export const seVuelveAMostrar = (r: Resultado<unknown>) => r.ok || r.error !== SIN_SESION;

/** Para acciones del servidor: igual que abrir, pero los errores entendibles vuelven como texto para mostrar. */
export async function hacer<T>(negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const p = await personaActual();
  if (!p) return sinSesion;
  try { return { ok: true, valor: await conNegocio(p.id, negocioId, fn) }; }
  catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
}

export function exigirAdmin(c: Ctx) {
  if (c.rol !== "implementador" && c.rol !== "duenio") throw new ErrorNegocio("sin_permiso", "Eso lo cambia quien administra el negocio.");
}
