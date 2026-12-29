import { randomBytes } from "node:crypto";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { migrar } from "../base/migrar.mjs";

declare module "vitest" { interface ProvidedContext { molde: string; servidor: string } }

/** Crea una base molde ya migrada. Cada archivo de pruebas trabaja sobre su propia copia. */
export default async function preparar(p: TestProject) {
  const servidor = process.env.PG_LOCAL ?? "postgres://postgres:x@127.0.0.1:5432";
  const molde = `crm_molde_${randomBytes(4).toString("hex")}`;
  const c = new pg.Client({ connectionString: `${servidor}/postgres` });
  await c.connect();
  await c.query(`create database ${molde}`);
  await migrar({ admin: `${servidor}/${molde}`, app: `${servidor.replace("postgres:x@", "crm_app:local@")}/${molde}`, auth: `${servidor.replace("postgres:x@", "crm_auth:local@")}/${molde}` });
  p.provide("molde", molde);
  p.provide("servidor", servidor);
  return async () => { await c.query(`drop database if exists ${molde} with (force)`); await c.end(); };
}
