// Para quien se olvidó la contraseña: imprime un enlace para elegir otra. Vale 2 horas y sirve una vez.
// node --env-file=.env.local base/nueva-clave.mjs correo@ejemplo.com
// Lo corre quien instaló el CRM. No está en las pantallas a propósito: quien implementa un negocio podría entrar así a los otros negocios de esa persona.
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
const correo = process.argv[2]?.trim().toLowerCase(), sitio = process.env.BETTER_AUTH_URL?.replace(/\/$/, "");
if (!correo) throw new Error("Falta el correo de la persona");
if (!sitio) throw new Error("Falta BETTER_AUTH_URL, la dirección del CRM");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN });
await c.connect();
const { rows: [u] } = await c.query('select id, name from "user" where email = $1', [correo]);
if (!u) console.log("No hay ninguna cuenta con ese correo.");
else {
  const token = randomBytes(32).toString("base64url");
  // El enlace anterior, si había, deja de servir.
  await c.query(`delete from "verification" where value = $1 and identifier like 'reset-password:%'`, [u.id]);
  await c.query(`insert into "verification" (id, identifier, value, "expiresAt") values ($1, $2, $3, now() + interval '2 hours')`, [randomUUID(), `reset-password:${token}`, u.id]);
  console.log(`Enlace para que ${u.name} elija otra contraseña. Vale 2 horas y sirve una sola vez.\nMandáselo solo a esa persona: quien lo abra entra con su cuenta.\n\n${sitio}/clave#${token}`);
}
await c.end();
