// Aplica las migraciones que falten. Usa DATABASE_URL_ADMIN (dueño de las tablas) y crea los dos roles con los que entra la aplicación.
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const aqui = new URL("./migraciones/", import.meta.url);

export async function migrar({ admin, app, auth, avisar = () => {} }) {
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    await c.query("select pg_advisory_lock(727001)");
    for (const [rol, url] of [["crm_app", app], ["crm_auth", auth]]) {
      const u = new URL(url);
      if (decodeURIComponent(u.username) !== rol) throw new Error(`La dirección de ${rol} tiene que usar ese usuario`);
      const clave = c.escapeLiteral(decodeURIComponent(u.password));
      const existe = (await c.query("select 1 from pg_roles where rolname = $1", [rol])).rowCount;
      // Con varias bases en el mismo servidor el rol ya puede existir.
      if (!existe) await c.query(`create role ${rol} login password ${clave}`).catch((e) => { if (e.code !== "42710" && e.code !== "23505") throw e; });
      await c.query(`grant usage on schema public to ${rol}`);
    }
    await c.query("create table if not exists migracion (nombre text primary key, aplicada_en timestamptz not null default now())");
    const hechas = new Set((await c.query("select nombre from migracion")).rows.map((r) => r.nombre));
    for (const nombre of (await readdir(aqui)).filter((f) => f.endsWith(".sql")).sort()) {
      if (hechas.has(nombre)) continue;
      const sql = await readFile(new URL(nombre, aqui), "utf8");
      await c.query("begin");
      try {
        await c.query(sql);
        await c.query("insert into migracion (nombre) values ($1)", [nombre]);
        await c.query("commit");
      } catch (e) {
        await c.query("rollback");
        throw new Error(`${nombre}: ${e.message}`, { cause: e });
      }
      avisar(`Aplicada: ${nombre}`);
    }
  } finally {
    await c.end();
  }
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file://").href) {
  const { DATABASE_URL_ADMIN: admin, DATABASE_URL: app, DATABASE_URL_AUTH: auth } = process.env;
  if (!admin || !app || !auth) throw new Error("Faltan DATABASE_URL_ADMIN, DATABASE_URL o DATABASE_URL_AUTH");
  await migrar({ admin, app, auth, avisar: console.log });
  console.log("Base al día.");
}
