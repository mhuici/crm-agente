import { describe, expect, it } from "vitest";
import { conNegocio, conSistema, pool, suelta, type Ctx, type Rol } from "@/lib/base";
import { ErrorNegocio } from "@/lib/errores";
import { admin, persona } from "./base";
import { foto, mundo, TABLAS } from "./roto-mundo";

/** Lo que frena la base sola, si algún día una pantalla o una acción se olvida de mirar: con SQL suelto, con el usuario de la aplicación. */
class Volver extends Error {}
/** Corre algo como ese rol y no guarda nada. */
async function probar(m: { id: string } & Record<Exclude<Rol, "sistema">, string>, rol: Rol, fn: (c: Ctx) => Promise<void>) {
  const f = async (c: Ctx) => { expect(c.rol).toBe(rol); await fn(c); throw new Volver(); };
  await expect(rol === "sistema" ? conSistema(m.id, f) : conNegocio(m[rol], m.id, f)).rejects.toBeInstanceOf(Volver);
}
/** Cuántas filas tocó, o "no" si la base no lo dejó. */
const toca = (c: Ctx, sql: string, v: unknown[]): Promise<number | string> => c.intentar(() => c.q(sql, v)).then((r) => r.length, (e) => { if (e instanceof ErrorNegocio && e.codigo === "sin_permiso") return "no"; throw e; });
const ROLES: Rol[] = ["implementador", "duenio", "equipo", "sistema"];
const nada = (x: number | string) => x === 0 || x === "no";

describe("la base, tabla por tabla y rol por rol", () => {
  it("con un negocio abierto no se lee, cambia, borra ni agrega nada en otro", async () => {
    const a = await mundo(), b = await mundo(), ts = await TABLAS(), antes = await foto(b.id);
    for (const [t, filas] of Object.entries(antes)) expect(filas.length, `falta una fila de ${t} en roto-mundo.ts: sin eso no se prueba nada`).toBeGreaterThan(0);
    const copias = new Map<string, unknown>();
    for (const t of ts) copias.set(t, (await admin.query(`select to_jsonb(t) as x from "${t}" t where negocio_id = $1 limit 1`, [b.id])).rows[0].x);
    for (const rol of ROLES) await probar(a, rol, async (c) => {
      for (const t of ts) {
        expect(await toca(c, `select 1 from "${t}" where negocio_id = $1`, [b.id]), `${rol} lee ${t}`).toBe(0);
        expect(nada(await toca(c, `update "${t}" set negocio_id = negocio_id where negocio_id = $1 returning 1`, [b.id])), `${rol} cambia ${t}`).toBe(true);
        expect(nada(await toca(c, `delete from "${t}" where negocio_id = $1 returning 1`, [b.id])), `${rol} borra ${t}`).toBe(true);
        expect(await toca(c, `insert into "${t}" overriding system value select * from jsonb_populate_record(null::"${t}", $1) returning 1`, [copias.get(t)]), `${rol} agrega ${t}`).toBe("no");
        expect(nada(await toca(c, `update "${t}" set negocio_id = $2 where negocio_id = $1 returning 1`, [a.id, b.id])), `${rol} pasa ${t} a otro negocio`).toBe(true);
      }
      expect(nada(await toca(c, "update negocio set nombre = 'X' where id = $1 returning 1", [b.id]))).toBe(true);
      expect(await toca(c, "select 1 from negocio where id <> $1", [a.id])).toBe(0);
    });
    // "sin permiso" tiene que ser por el negocio y no porque la prueba esté mal armada: en el propio, quien administra sí puede.
    await probar(a, "implementador", async (c) => { for (const t of ["contacto", "saber", "abono", "canal", "cuenta_cobro", "respuesta"]) expect(await toca(c, `update "${t}" set negocio_id = negocio_id returning 1`, []), t).toBe(1); });
    expect(await foto(b.id)).toEqual(antes);
  }, 30_000);

  it("en el negocio propio, el equipo no cambia lo de quien administra, y el abono y los costos los ve solo quien implementa", async () => {
    const a = await mundo();
    await probar(a, "equipo", async (c) => {
      for (const t of ["abono", "canal", "cuenta_cobro", "evento", "examen", "invitacion", "miembro", "respuesta", "saber", "suscripcion", "uso_ia"]) {
        expect(nada(await toca(c, `update "${t}" set negocio_id = negocio_id returning 1`, [])), `cambia ${t}`).toBe(true);
        expect(nada(await toca(c, `delete from "${t}" returning 1`, [])), `borra ${t}`).toBe(true);
      }
      expect(await toca(c, "update negocio set nombre = 'X' returning 1", [])).toBe(0);
      expect(nada(await toca(c, "update miembro set rol = 'duenio' returning 1", []))).toBe(true);
    });
    for (const rol of ["duenio", "equipo"] as const) await probar(a, rol, async (c) => {
      for (const t of ["abono", "uso_ia"]) expect(await toca(c, `select 1 from ${t}`, []), `${rol} ve ${t}`).toBe(0);
      expect(await toca(c, "update miembro set rol = 'implementador' where usuario_id = $1 returning 1", [a[rol]])).not.toBe(1);
      if (rol === "equipo") expect(await toca(c, "select 1 from suscripcion", [])).toBe(0);
    });
  });
});

describe("las funciones con permisos de más", () => {
  it("todas fijan dónde buscan las tablas y ninguna la puede llamar cualquiera", async () => {
    const { rows } = await admin.query("select p.proname as f, p.proconfig @> array['search_path=public, pg_temp'] as fija, has_function_privilege('public', p.oid, 'execute') as cualquiera from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef");
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.fija || r.cualquiera)).toEqual([]);
  });
  it("las que reciben a una persona cuentan solo lo de sus negocios, y la salud y los costos solo si los implementa", async () => {
    const a = await mundo(), ajena = await mundo();
    const DE_PERSONA = ["mis_negocios", "salud_negocios", "uso_ia_del_mes", "ultima_corrida"];
    await suelta("select anotar_corrida('pendientes', 0)");
    const cuenta = async (quien: string) => JSON.stringify(await Promise.all(DE_PERSONA.map((f) => suelta(`select * from ${f}($1)`, [quien]))));
    expect(await cuenta(ajena.implementador)).not.toContain(a.id);
    expect(JSON.parse(await cuenta(a.implementador)).map((x: unknown[]) => x.length)).toEqual([1, 1, 1, 1]);
    for (const rol of ["duenio", "equipo"] as const) expect(JSON.parse(await cuenta(a[rol]))).toEqual([[expect.objectContaining({ id: a.id, abono: null })], [], [], []]);
    expect(JSON.parse(await cuenta(await persona({ implementa: true })))).toEqual([[], [], [], []]);
  });
  it("los avisos al celular de otra persona no se ven ni se prenden para un negocio ajeno", async () => {
    const a = await mundo(), b = await mundo(), dir = (await admin.query("select direccion from suscripcion where negocio_id = $1", [a.id])).rows[0].direccion;
    expect(await suelta("select * from mis_avisos($1, $2)", [b.duenio, dir])).toEqual([]);
    await suelta("select elegir_avisos($1, 'https://fcm.googleapis.com/otro', 'x', 'x', $2)", [b.duenio, [a.id, b.id]]);
    expect((await admin.query("select negocio_id from suscripcion where direccion like '%/otro'")).rows).toEqual([{ negocio_id: b.id }]);
  });
  it("el usuario de la aplicación no crea nada en la base ni cambia de usuario", async () => {
    const c = await pool("DATABASE_URL").connect();
    try {
      for (const sql of ["create table x (a int)", "create function x() returns int language sql as 'select 1'", "set role postgres", "set role crm_auth", "alter table contacto disable row level security", "drop policy ver on contacto", "select * from \"session\"", "select * from pg_authid", "copy contacto to program 'cat'", "select pg_read_file('/etc/passwd')"])
        await expect(c.query(sql), sql).rejects.toMatchObject({ code: "42501" });
    } finally { c.release(); }
  });
});
