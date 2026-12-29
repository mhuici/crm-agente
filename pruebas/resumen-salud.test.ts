import { describe, expect, it } from "vitest";
import { conNegocio, conSistema, suelta } from "@/lib/base";
import { crearContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar } from "@/lib/dominio/negocios";
import { avisoDeLaTarea, avisos, hace, saludDe, ultimaCorrida, usoDelMes, type Salud } from "@/lib/dominio/salud";
import { costo, dolares, escribirCosto, sumar, type Uso } from "@/lib/ia/costos";
import { correrAgente, modelos } from "@/lib/ia/nucleo";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { admin, negocio, persona } from "./base";

const HORA = 36e5, DIA = 24 * HORA, hacen = (ms: number) => new Date(Date.now() - ms);
let n = 0;
async function charla(id: string, v: { atiende?: string; motivo?: string | null; sinLeer?: number; ultimo?: Date } = {}) {
  const k = await conSistema(id, (c) => crearContacto(c, { nombre: `Secreta ${++n}` }));
  const { rows: [{ id: conv }] } = await admin.query("insert into conversacion (negocio_id, contacto_id, atiende, motivo_persona, sin_leer, ultimo_cliente_en) values ($1, $2, $3, $4, $5, $6) returning id", [id, k.id, v.atiende ?? "agente", v.motivo ?? null, v.sinLeer ?? 0, v.ultimo ?? null]);
  return { contacto: k.id, conv: conv as string };
}
const mensaje = (id: string, conv: string, autor: string, en: Date, estado = autor === "cliente" ? "recibido" : "enviado", error: string | null = null) =>
  admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, estado, error, creado_en) values ($1, $2, $3, 'texto privado', $4, $5, $6)", [id, conv, autor, estado, error, en]);
const canal = (id: string) => admin.query("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado) values ($1, $2, '1', '+54', 'x')", [id, `n${++n}`]);
const uso = (id: string, modelo: string, dia = "current_date") => admin.query(`insert into uso_ia (negocio_id, dia, agente, modelo, pedidos, entrada, salida, cache_lectura, cache_escritura) values ($1, ${dia}, 'atencion', $2, 10, 1000000, 100000, 2000000, 400000)`, [id, modelo]);
const sumarA = async (a: Awaited<ReturnType<typeof negocio>>, rol: "implementador" | "duenio" | "equipo", quien?: string) => { const p = quien ?? (await persona()); await aceptarInvitacion(p, await a.abrir((c) => invitar(c, rol))); return p; };

describe("lo que cruza negocios es solo para quien los implementa", () => {
  it("ni el dueño ni el equipo reciben nada, tampoco del suyo", async () => {
    const a = await negocio(); await canal(a.id); await charla(a.id, { atiende: "persona", motivo: "x" }); await uso(a.id, "claude-opus-5-6"); await ponerseAlDia();
    for (const rol of ["duenio", "equipo"] as const) {
      const p = await sumarA(a, rol);
      expect(await saludDe(p)).toEqual([]); expect(await usoDelMes(p)).toEqual([]); expect(await ultimaCorrida(p)).toBeNull();
      // Tampoco abriendo el negocio y preguntando por la tabla.
      expect(await conNegocio(p, a.id, (c) => c.q("select * from uso_ia"))).toEqual([]);
    }
    expect(await saludDe(a.usuario)).toHaveLength(1); expect(await usoDelMes(a.usuario)).toHaveLength(1); expect(await ultimaCorrida(a.usuario)).not.toBeNull();
  });

  it("nadie ve lo de otro implementador; de los que comparte, solo donde es implementador", async () => {
    const a = await negocio(), b = await negocio(), c = await negocio();
    await sumarA(c, "implementador", a.usuario); await sumarA(b, "duenio", a.usuario);
    expect((await saludDe(a.usuario)).map((s) => s.negocio_id).sort()).toEqual([a.id, c.id].sort());
    expect((await saludDe(b.usuario)).map((s) => s.negocio_id)).toEqual([b.id]);
    for (const nadie of ["", "no-existe", "' or 1=1 --", await persona({ implementa: true })]) { expect(await saludDe(nadie)).toEqual([]); expect(await usoDelMes(nadie)).toEqual([]); expect(await ultimaCorrida(nadie)).toBeNull(); }
    await admin.query("update miembro set rol = 'duenio' where negocio_id = $1 and usuario_id = $2", [a.id, a.usuario]); // dejó de implementarlo
    expect((await saludDe(a.usuario)).map((s) => s.negocio_id)).toEqual([c.id]);
  });

  it("devuelve solo cantidades y fechas: ni nombres ni textos", async () => {
    const a = await negocio(), k = await charla(a.id, { atiende: "persona", motivo: "motivo privado" }); await mensaje(a.id, k.conv, "cliente", hacen(HORA));
    const { rows } = await admin.query("select distinct format_type(t, null) as tipo from pg_proc, unnest(proallargtypes[2:]) t where proname in ('salud_negocios', 'ultima_corrida')");
    expect(rows.map((r) => r.tipo).sort()).toEqual(["boolean", "integer", "timestamp with time zone", "uuid"]);
    expect(JSON.stringify(await saludDe(a.usuario))).not.toMatch(/Secreta|privado/);
  });

  it("la corrida no se lee ni se escribe por fuera de sus funciones", async () => {
    await expect(suelta("select * from corrida")).rejects.toMatchObject({ codigo: "sin_permiso" });
    await expect(suelta("insert into corrida values ('pendientes', now(), 0)")).rejects.toMatchObject({ codigo: "sin_permiso" });
    const { rows } = await admin.query("select proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prosecdef and has_function_privilege('public', p.oid, 'execute')");
    expect(rows).toEqual([]);
  });
});

describe("lo que cuenta", () => {
  it("junta mensajes, topes, errores y esperas de cada negocio", async () => {
    const a = await negocio(), b = await negocio("estetica", a.usuario);
    await canal(a.id); await admin.query("update negocio set agente_activo = true, tope_respuestas = 7 where id = $1", [a.id]);
    const k = await charla(a.id, { ultimo: hacen(5 * DIA) });
    for (const d of [5, 5, 6, 8, 18, 30]) await mensaje(a.id, k.conv, "cliente", hacen(d * DIA)); // los de hace 18 y 30 quedan fuera de los 14 días
    await mensaje(a.id, k.conv, "agente", hacen(3 * HORA), "fallido", "x"); await mensaje(a.id, k.conv, "persona", hacen(2 * HORA), "pendiente", "no se sabe"); await mensaje(a.id, k.conv, "persona", hacen(HORA), "pendiente"); await mensaje(a.id, k.conv, "agente", hacen(4 * HORA));
    await mensaje(a.id, k.conv, "agente", hacen(3 * DIA), "fallido", "viejo");
    await charla(a.id, { atiende: "persona", motivo: "x", ultimo: hacen(10_000) }); // recién frenó
    const vieja = await charla(a.id, { atiende: "persona", motivo: "x", ultimo: hacen(60_000) }); // volvió a escribir, pero espera desde antes
    await admin.query("insert into evento (negocio_id, contacto_id, tipo, actor, en) values ($1, $2, 'freno', 'sistema', $3)", [a.id, vieja.contacto, hacen(6 * HORA)]);
    const s = (await saludDe(a.usuario)).find((x) => x.negocio_id === a.id)!;
    expect(s).toMatchObject({ agente_activo: true, conectado_desde: expect.any(Date), tope: 7, dias_con_mensajes: 3, sin_salir: 2, esperando: 2, esperando_rato: 1 });
    expect(+s.esperando_desde!).toBeCloseTo(+hacen(6 * HORA), -4); expect(+s.ultimo_salio!).toBeLessThan(+s.ultimo_fallo!);
    const limpio = (await saludDe(a.usuario)).find((x) => x.negocio_id === b.id)!;
    expect(limpio).toMatchObject({ conectado_desde: null, ultimo_entrante: null, dias_con_mensajes: 0, sin_salir: 0, ultimo_fallo: null, ultimo_salio: null, esperando: 0, esperando_desde: null, respuestas: 0 });
    expect(avisos(limpio)).toEqual([]);
  });

  it("la tarea programada deja anotada su última vuelta, y sus fallas", async () => {
    const a = await negocio(); await admin.query("delete from corrida");
    expect(avisoDeLaTarea(await ultimaCorrida(a.usuario))).toMatchObject({ urgente: false });
    await ponerseAlDia();
    expect(await ultimaCorrida(a.usuario)).toMatchObject({ fallas: 0 }); expect(avisoDeLaTarea(await ultimaCorrida(a.usuario))).toBeNull();
    await Promise.all([ponerseAlDia(), ponerseAlDia()]);
    expect((await admin.query("select count(*) from corrida")).rows[0].count).toBe(1);
    await suelta("select anotar_corrida('pendientes', 2)");
    expect(avisoDeLaTarea(await ultimaCorrida(a.usuario))).toMatchObject({ urgente: false, que: expect.stringContaining("falló en 2 cosas") });
    expect(avisoDeLaTarea({ en: hacen(HORA), fallas: 0 })).toMatchObject({ urgente: true, que: expect.stringContaining("no corre desde hace 1 hora") });
  });
});

describe("los avisos", () => {
  const bien: Salud = { negocio_id: "n", agente_activo: true, tope: 1000, respuestas: 10, conectado_desde: hacen(90 * DIA), ultimo_entrante: hacen(HORA), dias_con_mensajes: 12, sin_salir: 0, ultimo_fallo: null, ultimo_salio: null, esperando: 0, esperando_rato: 0, esperando_desde: null };
  const con = (d: Partial<Salud>) => avisos({ ...bien, ...d }).map((a) => `${a.urgente ? "!" : ""}${a.ruta}`);
  it("avisa lo que hace falta y lleva a la pantalla justa", () => {
    expect(con({})).toEqual([]);
    expect(con({ conectado_desde: null })).toEqual(["!ajustes/whatsapp"]);
    expect(con({ conectado_desde: null, agente_activo: false, respuestas: 1000, ultimo_entrante: hacen(9 * DIA) })).toEqual(["!ajustes/whatsapp"]); // un solo aviso, el que importa
    expect(con({ sin_salir: 4, ultimo_fallo: hacen(HORA), ultimo_salio: hacen(2 * HORA) })).toEqual(["!ajustes/whatsapp"]);
    expect(con({ sin_salir: 4, ultimo_fallo: hacen(2 * HORA), ultimo_salio: hacen(HORA) })).toEqual(["chats"]);
    expect(con({ esperando: 2, esperando_rato: 1, esperando_desde: hacen(3 * HORA) })).toEqual(["chats"]);
    expect(con({ esperando: 2, esperando_rato: 1, esperando_desde: hacen(25 * HORA) })).toEqual(["!chats"]);
    expect(con({ agente_activo: false })).toEqual(["ajustes/agente"]);
    expect(con({ respuestas: 800 })).toEqual(["ajustes/agente"]); expect(con({ respuestas: 1000 })).toEqual(["!ajustes/agente"]); expect(con({ tope: 0, respuestas: 0 })).toEqual(["!ajustes/agente"]);
    expect(con({ ultimo_entrante: hacen(3 * DIA) })).toEqual(["ajustes/whatsapp"]);
  });
  it("no avisa de más", () => {
    expect(con({ conectado_desde: null, ultimo_entrante: null, agente_activo: false })).toEqual([]); // se está armando
    expect(con({ sin_salir: 2, ultimo_fallo: hacen(2 * HORA), ultimo_salio: hacen(HORA) })).toEqual([]); // dos números mal escritos
    expect(con({ esperando: 3, esperando_desde: hacen(HORA) })).toEqual([]); // recién
    expect(con({ respuestas: 799 })).toEqual([]);
    expect(con({ ultimo_entrante: hacen(2 * DIA) })).toEqual([]); expect(con({ ultimo_entrante: hacen(20 * DIA), dias_con_mensajes: 3 })).toEqual([]); // fin de semana; casi nunca escribían
    expect(con({ ultimo_entrante: hacen(20 * DIA), conectado_desde: hacen(DIA) })).toEqual([]); // lo volvieron a conectar ayer
  });
  it("lo urgente va primero", () => expect(con({ agente_activo: false, esperando_rato: 1, esperando: 1, esperando_desde: hacen(3 * DIA) })).toEqual(["!chats", "ajustes/agente"]));
  it("dice hace cuánto sin marear", () => expect([10_000, 60_000, 59 * 60_000, HORA, 47 * HORA, 2 * DIA, -5000].map((t) => hace(hacen(t)))).toEqual(["recién", "hace 1 minuto", "hace 59 minutos", "hace 1 hora", "hace 47 horas", "hace 2 días", "recién"]));
});

describe("costo de la IA", () => {
  const u = (modelo: string, d: Partial<Uso> = {}): Uso => ({ modelo, pedidos: 100, entrada: 1e6, salida: 1e6, cache_lectura: 1e6, cache_escritura: 1e6, ...d });
  it("usa el precio de cada cosa", () => {
    expect(costo(u("claude-opus-5-6"))).toBeCloseTo(4 + 20 + 0.2 + 5); expect(costo(u("claude-sonnet-5-6"))).toBeCloseTo(2 + 10 + 0.1 + 2.5); expect(costo(u("claude-haiku-5-5"))).toBeCloseTo(0.1 + 0.5 + 0.01 + 0.125);
    expect(costo(u("claude-haiku-5-5", { pedidos: 10 }))).toBeCloseTo(0.5 + 2.5 + 0.05 + 0.625); // 300.000 tokens por pedido
    expect(costo(u("claude-opus-5-6", { pedidos: 0, entrada: 0, salida: 0, cache_lectura: 0, cache_escritura: 0 }))).toBe(0);
  });
  it("los modelos que se usan tienen precio cargado", () => { for (const m of [modelos.interno(), modelos.atencion()]) expect(costo(u(m)), m).not.toBeNull(); });
  it("un modelo que no está no vale cero", () => {
    for (const m of ["claude-otro", "", "constructor", "claude-opus-5-6 "]) expect(costo(u(m)), m).toBeNull();
    expect(sumar([u("claude-otro")])).toEqual({ usd: null, sinPrecio: ["claude-otro"] });
    expect(escribirCosto([u("claude-otro")])).toBe("claude-otro: sin precio conocido");
    expect(escribirCosto([u("claude-otro"), u("claude-opus-5-6"), u("claude-otro")]).replaceAll("\u00a0", " ")).toBe("US$ 29,20 + claude-otro: sin precio conocido");
    expect([escribirCosto([]), dolares(0.004)].map((x) => x.replaceAll("\u00a0", " "))).toEqual(["US$ 0,00", "menos de US$ 0,01"]);
  });
  it("suma solo este mes, y el agente lo sigue anotando con el permiso cerrado", async () => {
    const a = await negocio();
    await uso(a.id, "claude-opus-5-6", "date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date"); await uso(a.id, "claude-opus-5-6", "date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date - 1");
    const [x] = await usoDelMes(a.usuario);
    expect(x).toMatchObject({ negocio_id: a.id, pedidos: 10, entrada: 1000000 }); expect(costo(x)).toBeCloseTo(4 + 2 + 0.4 + 2);
    for (let i = 0; i < 2; i++) await correrAgente({ agente: "interno", negocioId: a.id, sistema: "", mensajes: [{ role: "user", content: "x" }], herramientas: [], llamar: async () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 1 } }) as never });
    expect((await usoDelMes(a.usuario)).reduce((s, y) => s + y.pedidos, 0)).toBe(12);
  });
});
