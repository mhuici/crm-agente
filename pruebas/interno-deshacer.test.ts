import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conNegocio, conSistema, type Ctx } from "@/lib/base";
import { deshacer, deshacerOExplicar, historial, registrar } from "@/lib/dominio/acciones";
import { crearTarea, reprogramar, reservar, verTurno } from "@/lib/dominio/agenda";
import { anotar, buscarContactos, cambiarContacto, campos, crearCampo, crearContacto, crearEtapa, etapas, moverContacto, notas, verContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar } from "@/lib/dominio/negocios";
import { deLocal, dia } from "@/lib/fechas";
import { admin, negocio, persona } from "./base";

type N = Awaited<ReturnType<typeof negocio>>;
/** Hace algo como el agente, en un pedido nuevo o en el que se le pasa. */
async function agente<T>(n: N, fn: (c: Ctx) => Promise<T>, pedidoId = randomUUID() as string) {
  return { pedidoId, valor: await n.abrir((c) => registrar(c, { pedidoId, agente: "interno", herramienta: "prueba" }, async () => ({ valor: await fn(c), resumen: "Hizo algo" }))) };
}
const falla = (n: N, pedidoId: string) => n.abrir((c) => deshacer(c, pedidoId)).then(() => "se pudo", (e: Error) => e.message);
const manana = (h: string) => deLocal(`${dia(new Date(Date.now() + 864e5))}T${h}`);
async function conServicio(n: N) {
  const [s] = await n.abrir((c) => c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min) values ($1, 'Limpieza', 60) returning id", [n.id]));
  return (c: Ctx, contactoId: string, h: string) => reservar(c, { servicioId: s.id, contactoId, inicio: manana(h), origen: "persona", aunqueNoEsteLibre: true });
}

describe("deshacer explica por qué no puede, y no deja nada a medias", () => {
  it("un contacto que ya tiene turno, nota, tarea o charla", async () => {
    const n = await negocio(), reservarle = await conServicio(n);
    const casos: [string, (c: Ctx, id: string) => Promise<unknown>][] = [
      ["un turno", (c, id) => reservarle(c, id, "10:00")], ["una nota", (c, id) => anotar(c, id, "Llamó", "persona")],
      ["una tarea", (c, id) => crearTarea(c, { texto: "Llamar", vence: new Date(), contactoId: id, origen: "persona" })],
      ["una charla", (c, id) => c.q("insert into conversacion (negocio_id, contacto_id) values ($1, $2)", [n.id, id])],
    ];
    for (const [que, fn] of casos) {
      const { pedidoId, valor: k } = await agente(n, (c) => crearContacto(c, { nombre: "Ana" }));
      await n.abrir((c) => fn(c, k.id));
      expect(await falla(n, pedidoId)).toBe(`No se puede deshacer: Ana ya tiene ${que}. Si hace falta, cambialo a mano.`);
      expect(await n.abrir((c) => verContacto(c, k.id))).toMatchObject({ nombre: "Ana" });
    }
  });

  it("dice qué cambió después y de quién", async () => {
    const n = await negocio(), k = await n.abrir((c) => crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" }));
    const es = await n.abrir(etapas);
    const { pedidoId } = await agente(n, async (c) => { await crearTarea(c, { texto: "Otra", vence: new Date(), origen: "interno" }); return cambiarContacto(c, k.id, { etapaId: es[1].id, telefono: "11 5555-8888" }); });
    await n.abrir((c) => cambiarContacto(c, k.id, { etapaId: es[2].id, telefono: "11 5555-9999" }));
    expect(await falla(n, pedidoId)).toBe("No se puede deshacer: después cambió la etapa y el teléfono de Ana. Si hace falta, cambialo a mano.");
    // Nada a medias: la tarea del mismo pedido sigue estando.
    expect(await n.abrir((c) => c.q("select texto from tarea"))).toEqual([{ texto: "Otra" }]);
    expect((await n.abrir(historial)).pedidos[0].deshecho).toBeNull();
  });

  it("una nota que alguien agregó después no impide volver la etapa atrás, y se conserva", async () => {
    const n = await negocio(), k = await n.abrir((c) => crearContacto(c, { nombre: "Ana" })), es = await n.abrir(etapas);
    const { pedidoId } = await agente(n, (c) => moverContacto(c, k.id, es[1].id));
    await n.abrir((c) => anotar(c, k.id, "Llamó", "persona"));
    expect(await falla(n, pedidoId)).toBe("se pudo");
    await n.abrir(async (c) => { expect((await verContacto(c, k.id)).etapa_id).toBe(es[0].id); expect(await notas(c, k.id)).toHaveLength(1); });
  });

  it("una etapa con contactos, un dato ya cargado y algo que ya se borró", async () => {
    const n = await negocio();
    const e = await agente(n, (c) => crearEtapa(c, "Seña paga")), d = await agente(n, (c) => crearCampo(c, "Cumpleaños")), t = await agente(n, (c) => crearTarea(c, { texto: "Llamar", vence: new Date(), origen: "interno" }));
    const k = await n.abrir((c) => crearContacto(c, { nombre: "Ana", etapaId: e.valor.id, datos: { [d.valor.id]: "3 de mayo" } }));
    await n.abrir((c) => c.q("delete from tarea where id = $1", [t.valor]));
    expect(await falla(n, e.pedidoId)).toContain("la etapa “Seña paga” ya tiene contactos");
    expect(await falla(n, d.pedidoId)).toContain("el dato “Cumpleaños” ya está cargado en algún contacto");
    expect(await falla(n, t.pedidoId)).toContain("la tarea “Llamar” ya no está");
    await n.abrir(async (c) => { await cambiarContacto(c, k.id, { etapaId: (await etapas(c))[0].id, datos: { [d.valor.id]: "" } }); });
    expect([await falla(n, e.pedidoId), await falla(n, d.pedidoId)]).toEqual(["se pudo", "se pudo"]);
  });

  it("un turno que se corrió, si el horario de antes ya lo tomó otra persona; y un teléfono que ahora es de otro", async () => {
    const n = await negocio(), reservarle = await conServicio(n);
    const [ana, bea] = await n.abrir(async (c) => [await crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" }), await crearContacto(c, { nombre: "Bea" })]);
    const t = await n.abrir((c) => reservarle(c, ana.id, "10:00"));
    const a = await agente(n, (c) => reprogramar(c, t.id, manana("15:00"), { aunqueNoEsteLibre: true })), b = await agente(n, (c) => cambiarContacto(c, ana.id, { telefono: "11 5555-7777" }));
    await n.abrir(async (c) => { await reservarle(c, bea.id, "10:30"); await cambiarContacto(c, bea.id, { telefono: "11 5555-1234" }); });
    expect(await falla(n, a.pedidoId)).toContain("el horario de antes ya lo ocupó otro turno");
    expect(await falla(n, b.pedidoId)).toContain("otro contacto ya usa el teléfono de antes");
    expect((await n.abrir((c) => verTurno(c, t.id))).inicio).toEqual(manana("15:00"));
  });
});

describe("dos a la vez", () => {
  it("si dos personas deshacen juntas, una lo logra y a la otra se le dice quién fue", async () => {
    const n = await negocio(), otra = await persona();
    await aceptarInvitacion(otra, await n.abrir((c) => invitar(c, "equipo")));
    const { pedidoId } = await agente(n, (c) => crearContacto(c, { nombre: "Ana" }));
    const quienes = [n.usuario, otra, n.usuario, otra];
    const r = await Promise.allSettled(quienes.map((u) => conNegocio(u, n.id, (c) => deshacerOExplicar(c, pedidoId))));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const gano = quienes[r.findIndex((x) => x.status === "fulfilled")];
    const h = await n.abrir(historial);
    expect(h.pedidos[0]).toMatchObject({ id: pedidoId, deshecho: { quien: expect.stringMatching(/^Persona/) } });
    r.forEach((x, i) => { if (x.status === "rejected") { expect(x.reason.codigo).toBe("ya_deshecho"); expect(x.reason.message).toContain(quienes[i] === gano ? "tu usuario" : h.pedidos[0].deshecho!.quien!); } });
    expect(await n.abrir((c) => buscarContactos(c))).toEqual([]);
  });

  it("si justo le reservan un turno mientras se deshace el contacto, queda una de las dos cosas y no las dos", async () => {
    const n = await negocio(), reservarle = await conServicio(n);
    for (let i = 0; i < 6; i++) {
      const { pedidoId, valor: k } = await agente(n, (c) => crearContacto(c, { nombre: "Ana" }));
      const [d, t] = await Promise.allSettled([n.abrir((c) => deshacer(c, pedidoId)), n.abrir((c) => reservarle(c, k.id, `${10 + i}:00`))]);
      expect([d.status, t.status].sort()).toEqual(["fulfilled", "rejected"]);
      for (const x of [d, t]) if (x.status === "rejected") expect(x.reason.name).toBe("ErrorNegocio");
      expect(await n.abrir((c) => c.q("select 1 from contacto where id = $1", [k.id]))).toHaveLength(d.status === "fulfilled" ? 0 : 1);
    }
  });

  it("deshacer en otro orden: primero el pedido nuevo, después el viejo", async () => {
    const n = await negocio(), a = await agente(n, (c) => crearContacto(c, { nombre: "Ana" })), b = await agente(n, (c) => cambiarContacto(c, a.valor.id, { valor: 500 }));
    expect(await falla(n, a.pedidoId)).toContain("después cambió el valor de Ana");
    expect([await falla(n, b.pedidoId), await falla(n, a.pedidoId)]).toEqual(["se pudo", "se pudo"]);
  });
});

describe("quién puede", () => {
  it("no se deshace ni se ve lo de otro negocio, y lo que no existe se dice", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario), { pedidoId } = await agente(a, (c) => crearContacto(c, { nombre: "Ana" }));
    await expect(b.abrir((c) => deshacerOExplicar(c, pedidoId))).rejects.toMatchObject({ codigo: "no_esta" });
    expect(await b.abrir((c) => deshacer(c, pedidoId))).toBe(0);
    expect((await b.abrir(historial)).pedidos).toEqual([]);
    expect(await a.abrir((c) => buscarContactos(c))).toHaveLength(1);
  });

  it("el equipo deshace un cambio en un contacto, no uno en las etapas", async () => {
    const n = await negocio(), e = await persona();
    await aceptarInvitacion(e, await n.abrir((c) => invitar(c, "equipo")));
    const k = await agente(n, (c) => crearContacto(c, { nombre: "Ana" })), x = await agente(n, (c) => crearEtapa(c, "Seña paga"));
    await conNegocio(e, n.id, async (c) => {
      expect((await historial(c)).pedidos.map((p) => p.puedeDeshacer)).toEqual([false, true]);
      await deshacerOExplicar(c, k.pedidoId);
    });
    await expect(conNegocio(e, n.id, (c) => deshacerOExplicar(c, x.pedidoId))).rejects.toMatchObject({ codigo: "sin_permiso" });
    expect(await n.abrir(etapas)).toHaveLength(5);
  });
});

describe("historial", () => {
  it("agrupa por pedido, lo más nuevo primero, separa a los dos agentes y pasa de página", async () => {
    const n = await negocio();
    const vacio = await n.abrir(historial);
    expect(vacio).toEqual({ pedidos: [], siguiente: null });
    const pedidoId = randomUUID();
    await conSistema(n.id, (c) => registrar(c, { pedidoId, agente: "atencion", herramienta: "reservar" }, async () => ({ valor: await crearContacto(c, { nombre: "Clienta" }), resumen: "Cargó a Clienta" })));
    const mio = await agente(n, (c) => crearContacto(c, { nombre: "Ana" }));
    await agente(n, (c) => anotar(c, mio.valor.id, "x", "interno"), mio.pedidoId);
    const h = await n.abrir(historial);
    expect(h.pedidos.map((p) => [p.id, p.agente, p.cambios.length])).toEqual([[mio.pedidoId, "interno", 2], [pedidoId, "atencion", 1]]);
    expect(h.pedidos[1].quien).toBeNull();
    for (let i = 0; i < 31; i++) await agente(n, (c) => crearContacto(c, { nombre: `C${i}` }));
    const uno = await n.abrir(historial), dos = await n.abrir((c) => historial(c, { antes: uno.siguiente! }));
    expect([uno.pedidos.length, dos.pedidos.length, dos.siguiente]).toEqual([30, 3, null]);
    expect(new Set([...uno.pedidos, ...dos.pedidos].map((p) => p.id)).size).toBe(33);
  });

  it("si quien lo pidió ya no está en el negocio, el historial sigue andando", async () => {
    const n = await negocio(), e = await persona();
    await aceptarInvitacion(e, await n.abrir((c) => invitar(c, "duenio")));
    await conNegocio(e, n.id, (c) => registrar(c, { pedidoId: randomUUID(), agente: "interno", herramienta: "x" }, async () => ({ valor: await crearContacto(c, { nombre: "Ana" }), resumen: "Creó" })));
    await admin.query("delete from miembro where usuario_id = $1", [e]);
    expect((await n.abrir(historial)).pedidos[0].quien).toBeNull();
    await admin.query('delete from "user" where id = $1', [e]);
    expect((await n.abrir(historial)).pedidos).toHaveLength(1);
  });

  it("sigue pudiendo deshacer aunque cambie la zona de la conexión o se agregue una columna", async () => {
    const n = await negocio(), k = await n.abrir((c) => crearContacto(c, { nombre: "Ana" })), [, dos] = await n.abrir(etapas), [campo] = await n.abrir(campos);
    const { pedidoId } = await agente(n, (c) => cambiarContacto(c, k.id, { etapaId: dos.id, datos: { [campo.id]: "Facial" } }));
    await admin.query("alter table contacto add column nueva text not null default 'algo'");
    await n.abrir(async (c) => { await c.q("set local timezone = 'Asia/Tokyo'"); await deshacer(c, pedidoId); });
    expect(await n.abrir((c) => verContacto(c, k.id))).toEqual(k);
    expect(await n.abrir((c) => c.q("select nueva from contacto"))).toEqual([{ nueva: "algo" }]);
  });
});
