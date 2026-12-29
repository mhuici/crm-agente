// Prepara una base de datos en esta máquina para desarrollar. No usar contra una base con datos reales.
import { access, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { claveAvisos } from "./clave-avisos.mjs";
import { migrar } from "./migrar.mjs";

const servidor = process.env.PG_LOCAL ?? "postgres://postgres:x@127.0.0.1:5432";
const nombre = process.env.BASE_LOCAL ?? "crm_local";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(servidor).hostname)) throw new Error("base:local solo trabaja contra esta máquina");

const c = new pg.Client({ connectionString: `${servidor}/postgres` });
await c.connect();
if (!(await c.query("select 1 from pg_database where datname = $1", [nombre])).rowCount) await c.query(`create database ${c.escapeIdentifier(nombre)}`);
await c.end();

const con = (rol) => { const u = new URL(`${servidor}/${nombre}`); u.username = rol; u.password = "local"; return u.href; };
const urls = { admin: `${servidor}/${nombre}`, app: con("crm_app"), auth: con("crm_auth") };
await migrar({ ...urls, avisar: console.log });

const existe = await access(".env.local").then(() => true, () => false);
if (!existe) {
  await writeFile(".env.local", [
    `DATABASE_URL_ADMIN=${urls.admin}`, `DATABASE_URL=${urls.app}`, `DATABASE_URL_AUTH=${urls.auth}`,
    `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64")}`, "BETTER_AUTH_URL=http://localhost:3000",
    `CLAVE_CIFRADO=${randomBytes(32).toString("base64")}`, `CRON_SECRET=${randomBytes(24).toString("hex")}`, `AVISOS_CLAVE=${claveAvisos()}`, "",
  ].join("\n"));
  console.log("Creado .env.local");
}
console.log(`Base local lista: ${nombre}`);
