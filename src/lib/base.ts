import "server-only";
import pg from "pg";
import { traducir } from "./errores";

// numeric llega como texto para no perder precisión; los montos del CRM entran cómodos en un number.
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, (s) => s);

export type Rol = "implementador" | "duenio" | "equipo" | "sistema";

/** Transacción con un solo negocio abierto. Las políticas de la base impiden ver o tocar cualquier otro. */
export interface Ctx {
  negocioId: string;
  usuarioId: string | null;
  rol: Rol;
  q<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, valores?: unknown[]): Promise<T[]>;
  /** Intenta algo que la base puede rechazar sin perder el resto de la transacción. */
  intentar<T>(fn: () => Promise<T>): Promise<T>;
}

const g = globalThis as unknown as { __pools?: Map<string, pg.Pool> };
export function pool(variable: "DATABASE_URL" | "DATABASE_URL_AUTH"): pg.Pool {
  const url = process.env[variable];
  if (!url) throw new Error(`Falta ${variable}`);
  const pools = (g.__pools ??= new Map<string, pg.Pool>());
  let p = pools.get(url);
  if (!p) {
    p = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
    p.on("error", (e: Error) => console.error("Se cortó una conexión con la base:", e.message));
    pools.set(url, p);
  }
  return p;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

async function transaccion<T>(entrar: (c: pg.PoolClient) => Promise<{ usuarioId: string | null; rol: Rol }>, negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<T> {
  const c = await pool("DATABASE_URL").connect();
  let roto: Error | undefined;
  try {
    await c.query("begin");
    const quien = await entrar(c);
    let n = 0;
    const r = await fn({
      negocioId, ...quien,
      q: async (sql, valores) => (await c.query(sql, valores)).rows as never,
      intentar: async (f) => {
        const s = `s${n++}`;
        await c.query(`savepoint ${s}`);
        try { const v = await f(); await c.query(`release ${s}`); return v; }
        catch (e) { await c.query(`rollback to ${s}`); throw traducir(e); }
      },
    });
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch((x: Error) => { roto = x; });
    throw traducir(e);
  } finally {
    c.release(roto);
  }
}

/** Abre un negocio en nombre de una persona. Falla si no es miembro. */
export function conNegocio<T>(usuarioId: string, negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<T> {
  return transaccion(async (c) => {
    const { rows } = await c.query("select entrar($1, $2) as rol", [usuarioId, esUuid(negocioId) ? negocioId : "00000000-0000-0000-0000-000000000000"]);
    return { usuarioId, rol: rows[0].rol as Rol };
  }, negocioId, fn);
}

/** Abre un negocio sin una persona detrás: avisos de WhatsApp y tareas programadas. */
export function conSistema<T>(negocioId: string, fn: (c: Ctx) => Promise<T>): Promise<T> {
  return transaccion(async (c) => { await c.query("select entrar_sistema($1)", [negocioId]); return { usuarioId: null, rol: "sistema" }; }, negocioId, fn);
}

/** Solo para las funciones de entrada de la base (mis_negocios, crear_negocio...). Las tablas de un negocio no devuelven nada por acá. */
export async function suelta<T extends pg.QueryResultRow>(sql: string, valores: unknown[] = []): Promise<T[]> {
  try { return (await pool("DATABASE_URL").query(sql, valores)).rows as T[]; } catch (e) { throw traducir(e); }
}
