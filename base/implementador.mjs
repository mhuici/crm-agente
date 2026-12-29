// Habilita a una persona ya registrada a crear negocios: node --env-file=.env.local base/implementador.mjs correo@ejemplo.com
import pg from "pg";
const correo = process.argv[2]?.trim().toLowerCase();
if (!correo) throw new Error("Falta el correo de la persona");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN });
await c.connect();
const { rows: [u] } = await c.query('select id, name, "createdAt" from "user" where email = $1', [correo]);
if (!u) console.log("No hay ninguna cuenta con ese correo. Primero tiene que registrarse.");
else {
  await c.query("insert into implementador (usuario_id) values ($1) on conflict do nothing", [u.id]);
  console.log(`${u.name} ya puede crear negocios. La cuenta se registró el ${u.createdAt.toLocaleString("es-AR")}.`);
}
await c.end();
