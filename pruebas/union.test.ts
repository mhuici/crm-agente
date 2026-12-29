import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conNegocio, suelta } from "@/lib/base";
import { deshacerOExplicar, historial, registrar } from "@/lib/dominio/acciones";
import { cambiarEstadoTurno, crearTarea, recursos, reservar, tareas, turnosDe, verTurno } from "@/lib/dominio/agenda";
import { borrarContacto, crearContacto, etapas, moverContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar } from "@/lib/dominio/negocios";
import { atenderPedido } from "@/lib/ia/interno";
import { deLocal, dia } from "@/lib/fechas";
import { pensarRespuesta } from "@/lib/ia/atencion";
import { procesar } from "@/lib/whatsapp/procesar";
import { admin, negocio, persona } from "./base";
import { guion, resultados } from "./ia";
import { entrante } from "./meta-falsa.mjs";
import { conectado, conMeta } from "./whatsapp";

conMeta();
const lunes = (() => { const d = new Date(Date.now() + 7 * 864e5); while (new Date(`${dia(d)}T12:00:00Z`).getUTCDay() !== 1) d.setTime(d.getTime() + 864e5); return dia(d); })();
type N = Awaited<ReturnType<typeof negocio>>;
async function conAgenda(n: N) {
  return n.abrir(async (c) => {
    const [r] = await recursos(c);
    await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, 1, '10:00', '18:00')", [n.id, r.id]);
    const [s] = await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000) returning id", [n.id]);
    return { servicioId: s.id, recursoId: r.id, ana: (await crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" })).id };
  });
}
const eventos = async (n: N) => (await admin.query("select tipo, actor, usuario_id, contacto_id, datos from evento where negocio_id = $1 order by id", [n.id])).rows;
async function delEquipo(n: N) { const e = await persona(); await aceptarInvitacion(e, await n.abrir((c) => invitar(c, "equipo"))); return e; }

describe("la historia de lo que pasa", () => {
  it("anota quién hizo cada cosa, sin nombres ni textos, y sobrevive a que se borre a la persona", async () => {
    const n = await negocio(), x = await conAgenda(n);
    const es = await n.abrir(etapas);
    await n.abrir((c) => moverContacto(c, x.ana, es[1].id));
    const t = await n.abrir((c) => registrar(c, { pedidoId: randomUUID(), agente: "atencion", herramienta: "x" }, async () => ({ valor: await reservar(c, { contactoId: x.ana, servicioId: x.servicioId, inicio: deLocal(`${lunes}T10:00`), origen: "atencion" }), resumen: "Reservó" })));
    await n.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado"));
    const e = await eventos(n);
    expect(e.map((x) => [x.tipo, x.actor])).toEqual([["contacto_creado", "persona"], ["etapa", "persona"], ["turno_creado", "atencion"], ["turno_estado", "persona"]]);
    expect(e.every((z) => z.usuario_id === n.usuario && z.contacto_id === x.ana)).toBe(true);
    expect(JSON.stringify(e)).not.toMatch(/Ana|5555/);
    await n.abrir((c) => borrarContacto(c, x.ana));
    expect((await eventos(n)).map((z) => z.contacto_id)).toEqual([null, null, null, null]);
  });
  it("no se escribe ni se cambia desde la aplicación, ni se ve la de otro negocio", async () => {
    const n = await negocio(), otro = await negocio("agencia", n.usuario);
    await n.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    for (const sql of ["insert into evento (negocio_id, tipo, actor) values ($1, 'etapa', 'persona')", "update evento set actor = 'interno' where negocio_id = $1", "delete from evento where negocio_id = $1"])
      await expect(n.abrir((c) => c.q(sql, [n.id]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    expect(await otro.abrir((c) => c.q("select 1 from evento where negocio_id = $1", [n.id]))).toEqual([]);
  });
});

describe("tablas nuevas", () => {
  it("el equipo ve pero no toca la cuenta de cobro, lo aprendido ni los exámenes", async () => {
    const n = await negocio(), e = await delEquipo(n);
    for (const sql of ["insert into saber (negocio_id, pregunta, respuesta) values ($1, 'a', 'b')", "insert into cuenta_cobro (negocio_id, externo_id, token_cifrado, firma_cifrada) values ($1, 'x', 'x', 'x')", "insert into examen (negocio_id, huella, modelo, total, bien, resultado) values ($1, 'x', 'x', 1, 1, '{}')"]) {
      await expect(conNegocio(e, n.id, (c) => c.q(sql, [n.id]))).rejects.toMatchObject({ codigo: "sin_permiso" });
      await n.abrir((c) => c.q(sql, [n.id]));
    }
  });
  it("un turno retenido ocupa el lugar, siempre vence y no se pone a mano", async () => {
    const n = await negocio(), x = await conAgenda(n);
    const alta = (estado: string, vence: string | null) => n.abrir((c) => c.intentar(() => c.q<{ id: string }>("insert into turno (negocio_id, recurso_id, servicio_id, contacto_id, titulo, inicio, fin, origen, estado, vence_en) values ($1, $2, $3, $4, 'L', $5, $5::timestamptz + interval '1 hour', 'atencion', $6, $7) returning id", [n.id, x.recursoId, x.servicioId, x.ana, deLocal(`${lunes}T10:00`), estado, vence])));
    await expect(alta("retenido", null)).rejects.toMatchObject({ codigo: "dato_invalido" });
    await expect(alta("reservado", "2030-01-01")).rejects.toMatchObject({ codigo: "dato_invalido" });
    const [{ id }] = await alta("retenido", "2030-01-01");
    await expect(n.abrir((c) => reservar(c, { contactoId: x.ana, servicioId: x.servicioId, inicio: deLocal(`${lunes}T10:00`), origen: "persona" }))).rejects.toMatchObject({ codigo: "turno_no_disponible" });
    await n.abrir((c) => cambiarEstadoTurno(c, id, "reservado"));
    expect((await admin.query("select estado, vence_en from turno where id = $1", [id])).rows[0]).toEqual({ estado: "reservado", vence_en: null });
    await expect(n.abrir((c) => cambiarEstadoTurno(c, id, "retenido"))).rejects.toMatchObject({ codigo: "dato_invalido" });
  });
  it("borrar a una persona deja lo cobrado en las cuentas, sin decir de quién era", async () => {
    const n = await negocio(), x = await conAgenda(n);
    const t = await n.abrir((c) => reservar(c, { contactoId: x.ana, servicioId: x.servicioId, inicio: deLocal(`${lunes}T10:00`), origen: "persona" }));
    await n.abrir((c) => c.q("insert into cobro (negocio_id, turno_id, contacto_id, monto, estado, pagado_en, enlace) values ($1, $2, $3, 5000, 'pagado', now(), 'https://x'), ($1, $2, $3, 7000, 'pendiente', null, 'https://y')", [n.id, t.id, x.ana]));
    await n.abrir((c) => borrarContacto(c, x.ana));
    expect((await admin.query("select monto::float, estado, contacto_id, turno_id, enlace from cobro where negocio_id = $1 order by monto", [n.id])).rows)
      .toEqual([{ monto: 5000, estado: "pagado", contacto_id: null, turno_id: null, enlace: null }, { monto: 7000, estado: "anulado", contacto_id: null, turno_id: null, enlace: null }]);
    await expect(n.abrir((c) => c.q("delete from cobro"))).rejects.toMatchObject({ codigo: "sin_permiso" });
  });
});

describe("borrar y deshacer", () => {
  it("el equipo no borra personas", async () => {
    const n = await negocio(), k = await n.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    await expect(conNegocio(await delEquipo(n), n.id, (c) => borrarContacto(c, k.id))).rejects.toMatchObject({ codigo: "sin_permiso" });
  });
  it("deshacer un turno que el agente ya le confirmó a alguien deja una tarea para avisarle", async () => {
    const n = await negocio(), x = await conAgenda(n), pedidoId = randomUUID();
    await n.abrir((c) => registrar(c, { pedidoId, agente: "atencion", herramienta: "x" }, async () => ({ valor: await reservar(c, { contactoId: x.ana, servicioId: x.servicioId, inicio: deLocal(`${lunes}T10:00`), origen: "atencion" }), resumen: "Reservó" })));
    await n.abrir((c) => deshacerOExplicar(c, pedidoId));
    expect((await n.abrir((c) => tareas(c))).map((t) => [t.contacto, t.texto.startsWith("Avisarle a Ana")])).toEqual([["Ana", true]]);
    expect(await n.abrir((c) => turnosDe(c, x.ana))).toEqual([]);
  });
  it("a los 90 días ya no se deshace y las copias se borran, pero queda el historial", async () => {
    const n = await negocio(), pedidoId = randomUUID(), nuevo = randomUUID();
    for (const p of [pedidoId, nuevo]) await n.abrir((c) => registrar(c, { pedidoId: p, agente: "interno", herramienta: "x" }, async () => ({ valor: await crearContacto(c, { nombre: "Ana Secreta" }), resumen: "Creó un contacto" })));
    await admin.query("update accion set creada_en = now() - interval '100 days' where pedido_id = $1", [pedidoId]);
    await expect(n.abrir((c) => deshacerOExplicar(c, pedidoId))).rejects.toMatchObject({ codigo: "muy_viejo" });
    await suelta("select limpiar_registros()");
    const { rows } = await admin.query("select a.pedido_id from accion_cambio k join accion a on a.id = k.accion_id where a.negocio_id = $1", [n.id]);
    expect(rows).toEqual([{ pedido_id: nuevo }]);
    const h = await n.abrir((c) => historial(c));
    expect(h.pedidos.map((p) => [p.id, p.viejo])).toEqual([[nuevo, false], [pedidoId, true]]);
  });
});

describe("el agente interno", () => {
  it("cancela un turno y cambia una tarea, y se deshace", async () => {
    const n = await negocio(), x = await conAgenda(n);
    const t = await n.abrir((c) => reservar(c, { contactoId: x.ana, servicioId: x.servicioId, inicio: deLocal(`${lunes}T10:00`), origen: "persona" }));
    const tarea = await n.abrir((c) => crearTarea(c, { texto: "Llamar", vence: new Date(Date.now() + 864e5), contactoId: x.ana, origen: "persona" }));
    const llamar = guion({ usa: [["cancelar_turno", { turno: t.id }], ["cambiar_tarea", { tarea, cuando: `${lunes}T09:00`, texto: "Llamar a Ana" }], ["cancelar_turno", { turno: t.id }], ["cambiar_tarea", { tarea, cuando: "2020-01-01T09:00" }], ["cambiar_tarea", { tarea: "nada" }]] }, "Listo.");
    const r = await atenderPedido({ usuarioId: n.usuario, negocioId: n.id, pedido: "cancelá", llamar });
    expect(resultados(llamar.pedidos[1]).map((z) => !!z.is_error)).toEqual([false, false, true, true, true]);
    expect(r.hecho[0]).toMatch(/^Canceló el turno de Ana \(Limpieza\)/);
    expect((await n.abrir((c) => verTurno(c, t.id))).estado).toBe("cancelado");
    expect((await n.abrir((c) => tareas(c)))[0]).toMatchObject({ texto: "Llamar a Ana", vence_en: deLocal(`${lunes}T09:00`) });
    await n.abrir((c) => deshacerOExplicar(c, r.pedidoId));
    expect((await n.abrir((c) => verTurno(c, t.id))).estado).toBe("reservado");
    expect((await n.abrir((c) => tareas(c)))[0].texto).toBe("Llamar");
  });
});

describe("contestar en el chat", () => {
  it("una reacción o un mensaje automático en el medio no confunden al agente", async () => {
    const x = await conectado();
    await x.entra(entrante("Hola, ¿están abiertos?"));
    const v = await x.charla();
    await admin.query("insert into mensaje (negocio_id, conversacion_id, autor, tipo, texto, estado, creado_en) values ($1, $2, 'sistema', 'texto', 'Te recordamos tu turno', 'enviado', now() + interval '1 second'), ($1, $2, 'cliente', 'reaccion', '👍', 'recibido', now() + interval '2 seconds')", [x.id, v.id]);
    const llamar = guion("Sí, estamos.");
    expect(await pensarRespuesta(x.id, v.id, { llamar })).toEqual({ tipo: "responder", texto: "Sí, estamos." });
    expect(JSON.stringify(llamar.pedidos[0].messages)).not.toContain("👍");
  });
  it("si no queda nada por contestar, suelta la charla sin reintentar", async () => {
    const x = await conectado();
    await x.entra(entrante("Hola"));
    const v = await x.charla();
    await admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, estado, creado_en) values ($1, $2, 'persona', 'Hola, soy Sol', 'enviado', now() + interval '1 second')", [x.id, v.id]);
    await admin.query("update conversacion set responder_desde = now() - interval '1 minute' where id = $1", [v.id]);
    expect(await procesar(x.id, v.id)).toBe("nada");
    expect(await x.charla()).toMatchObject({ atiende: "agente", responder_desde: null, tomada_hasta: null, intentos: 0 });
  });
});
