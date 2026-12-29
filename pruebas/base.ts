import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, inject } from "vitest";
import { conNegocio, pool, type Ctx } from "@/lib/base";
import { crearNegocio } from "@/lib/dominio/negocios";
import type { ClavePlantilla } from "@/lib/dominio/plantillas";

const servidor = inject("servidor"), molde = inject("molde");
const nombre = `${molde}_${randomBytes(4).toString("hex")}`;
let raiz: pg.Client;
/** Conexión de dueño, solo para preparar y mirar. Lo que se prueba va siempre por la aplicación. */
export let admin: pg.Client;

beforeAll(async () => {
  raiz = new pg.Client({ connectionString: `${servidor}/postgres` });
  await raiz.connect();
  // Postgres copia de a una a la vez si el molde está en uso.
  for (let i = 0; ; i++) try { await raiz.query(`create database ${nombre} template ${molde}`); break; } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 100)); }
  admin = new pg.Client({ connectionString: `${servidor}/${nombre}` });
  await admin.connect();
  process.env.DATABASE_URL = `${servidor.replace("postgres:x@", "crm_app:local@")}/${nombre}`;
  process.env.DATABASE_URL_AUTH = `${servidor.replace("postgres:x@", "crm_auth:local@")}/${nombre}`;
  process.env.CLAVE_CIFRADO = randomBytes(32).toString("base64");
});
afterAll(async () => {
  await pool("DATABASE_URL").end();
  await admin.end();
  await raiz.query(`drop database if exists ${nombre} with (force)`);
  await raiz.end();
});

let n = 0;
export async function persona(o: { implementa?: boolean } = {}): Promise<string> {
  const id = `u${++n}_${randomBytes(3).toString("hex")}`;
  await admin.query('insert into "user" (id, name, email, "emailVerified") values ($1, $2, $3, false)', [id, `Persona ${n}`, `${id}@ejemplo.test`]);
  if (o.implementa) await admin.query("insert into implementador (usuario_id) values ($1)", [id]);
  return id;
}
/** Un negocio con su implementador. `abrir` entra como esa persona. */
export async function negocio(plantilla: ClavePlantilla = "estetica", duenio?: string) {
  const usuario = duenio ?? (await persona({ implementa: true }));
  const id = await crearNegocio(usuario, { nombre: `Negocio ${++n}`, plantilla });
  return { id, usuario, abrir: <T>(fn: (c: Ctx) => Promise<T>) => conNegocio(usuario, id, fn) };
}
