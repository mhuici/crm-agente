import { createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { conSistema, suelta } from "@/lib/base";
import { cambiarContacto, crearContacto } from "@/lib/dominio/contactos";
import { admin, negocio } from "./base";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
afterEach(() => vi.restoreAllMocks());

describe("la base se corta o se cuelga", () => {
  it("si se corta en el medio, falla ese pedido y no el servidor entero", async () => {
    const x = await negocio(), sueltos: unknown[] = [], anotar = (e: unknown) => { sueltos.push(e); };
    const antes = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException"); process.on("uncaughtException", anotar);
    try {
      await expect(conSistema(x.id, async (c) => {
        const [{ pid }] = await c.q<{ pid: number }>("select pg_backend_pid() as pid");
        await admin.query("select pg_terminate_backend($1)", [pid]);
        await dormir(100); // el corte llega sin ninguna consulta en marcha
        await c.q("select 1");
      })).rejects.toThrow();
      expect(sueltos).toEqual([]);
      expect(await conSistema(x.id, (c) => c.q("select 1 as uno"))).toEqual([{ uno: 1 }]);
    } finally { process.removeListener("uncaughtException", anotar); for (const f of antes) process.on("uncaughtException", f); }
  });

  it("una operación que queda colgada con filas tomadas no las retiene para siempre", async () => {
    const x = await negocio();
    const [r] = await conSistema(x.id, (c) => c.q<Record<string, string>>("select current_setting('idle_in_transaction_session_timeout') as quieta, current_setting('statement_timeout') as consulta"));
    expect(r).toEqual({ quieta: "30s", consulta: "30s" });
    // Va con la transacción: con PgBouncer, lo que se pone en la sesión le queda al que la use después.
    expect((await suelta<{ v: string }>("select current_setting('statement_timeout') as v"))[0].v).toBe("0");
  });

  it("si la base no contesta, el pedido termina con un error", { timeout: 20_000 }, async () => {
    const abiertas: Socket[] = [], real = process.env.DATABASE_URL!;
    // Un servidor que acepta la conexión y no dice nada.
    const mudo = createServer((s) => { abiertas.push(s); s.on("error", () => {}); }).listen(0, "127.0.0.1");
    await new Promise((r) => mudo.once("listening", r));
    process.env.DATABASE_URL = `postgres://crm_app:x@127.0.0.1:${(mudo.address() as { port: number }).port}/nada`;
    try {
      const fin = await Promise.race([suelta("select 1").then(() => "contestó", () => "error"), dormir(15_000).then(() => "colgado")]);
      expect(fin).toBe("error");
    } finally { process.env.DATABASE_URL = real; for (const s of abiertas) s.destroy(); mudo.close(); }
  });
});

it("dos operaciones que se traban entre sí terminan las dos", { timeout: 20_000 }, async () => {
  const x = await negocio();
  const [a, b] = await x.abrir(async (c) => [await crearContacto(c, { nombre: "Ana" }), await crearContacto(c, { nombre: "Bea" })]);
  let veces = 0;
  const cruzar = (uno: string, dos: string, nombre: string) => conSistema(x.id, async (c) => {
    veces++;
    await cambiarContacto(c, uno, { nombre }); await dormir(150); await cambiarContacto(c, dos, { nombre });
  });
  const r = await Promise.allSettled([cruzar(a.id, b.id, "Uno"), cruzar(b.id, a.id, "Dos")]);
  expect(r.map((y) => y.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(veces).toBe(3);
  const nombres = (await admin.query("select nombre from contacto where negocio_id = $1", [x.id])).rows.map((y) => y.nombre);
  expect(new Set(nombres).size).toBe(1); // ganó uno entero, no la mitad de cada uno
});
