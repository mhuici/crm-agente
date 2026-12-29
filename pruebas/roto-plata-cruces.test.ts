// El pago entra a la vez que otra cosa, muchas veces y en distinto orden. VUELTAS=60 para insistir más.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { cambiarEstadoTurno, reprogramar, reservar, type Turno } from "@/lib/dominio/agenda";
import { cobrarAMano } from "@/lib/dominio/cobros";
import { borrarContacto, crearContacto } from "@/lib/dominio/contactos";
import { ErrorNegocio } from "@/lib/errores";
import { pensarRespuesta } from "@/lib/ia/atencion";
import { revisarVencidos } from "@/lib/mercadopago/cobrar";
import { desconectar } from "@/lib/mercadopago/cuenta";
import { admin } from "./base";
import { alas, conMercadoPago, conSenas, lunes, mp } from "./cobros";
import { guion } from "./ia";
import { conMeta, meta } from "./whatsapp";

const despues: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

// Cada consulta de la aplicación tarda un poco, como con la base en la nube: sin eso, casi nunca se cruzan.
const directo = pg.Client.prototype.query as (...a: unknown[]) => unknown;
let lento = false;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, Math.random() * ms));
pg.Client.prototype.query = function (this: pg.Client & { user?: string }, ...a: unknown[]) {
  return lento && this.user === "crm_app" ? dormir(6).then(() => directo.apply(this, a)) : directo.apply(this, a);
} as never;
afterAll(() => { pg.Client.prototype.query = directo as never; });

type X = Awaited<ReturnType<typeof conSenas>>;
const agente = async (x: X, usa: [string, unknown][]) => pensarRespuesta(x.id, (await x.charla()).id, { llamar: guion({ usa }, "Te contesta una persona del equipo.", "Te contesta una persona del equipo.") });
const cosas: Record<string, (x: X, t: Turno, bea: string) => Promise<unknown>> = {
  "la tarea programada": (x) => revisarVencidos(x.id, Date.now() + 2e4),
  "alguien lo suelta": (x, t) => x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado", t)),
  "alguien lo mueve": (x, t) => x.abrir((c) => reprogramar(c, t.id, alas("12:00"))),
  "alguien lo cobra a mano": (x, t) => x.abrir((c) => cobrarAMano(c, t.id)),
  "alguien borra a la persona": (x) => x.abrir((c) => borrarContacto(c, x.ana)),
  "otra persona saca ese horario": (x, _t, bea) => x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: bea, inicio: alas("10:30"), origen: "persona", aunqueNoEsteLibre: true })),
  "el agente le guarda datos": (x) => agente(x, [["guardar_dato", { dato: "nombre", valor: "Ana Tres" }], ["anotar", { texto: "Prefiere la tarde" }]]),
  "el agente lo cancela": (x) => agente(x, [["cancelar_turno", { turno: "T1" }]]),
  "el agente lo mueve": (x) => agente(x, [["reprogramar_turno", { turno: "T1", dia_semana: "lunes", fecha: lunes, hora: "13:00" }]]),
  "el cliente escribe": (x) => x.entra({ from: "5491155551234", id: `w${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "ya pagué" } }),
  "se desconecta Mercado Pago": (x) => desconectar(x.abrir),
};
const VUELTAS = Number(process.env.VUELTAS ?? 6);
it.each([
  ["la tarea programada", true], ["la tarea programada", false], ["otra persona saca ese horario", true], ["otra persona saca ese horario", false], ["alguien lo suelta", false], ["alguien lo mueve", false], ["alguien lo cobra a mano", false],
  ["alguien borra a la persona", false], ["el agente le guarda datos", false], ["el agente lo cancela", false], ["el agente lo mueve", false], ["el cliente escribe", false], ["se desconecta Mercado Pago", false],
] as const)("entra el pago y %s (vencido: %s)", { timeout: 20_000 * VUELTAS }, async (que, vencido) => {
  for (let i = 0; i < VUELTAS; i++) {
    mp.limpiar(); meta.limpiar();
    const x = await conSenas(), t = await x.retener("10:00"), bea = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    const { id } = await x.cobro(), pago = mp.paga(id, 10000);
    if (vencido) await x.vencer();
    lento = true;
    // El aviso llega dos veces, y lo otro en cualquier momento.
    const [a, b, otra] = await Promise.allSettled([dormir(60).then(() => x.aviso(pago.id)), dormir(60).then(() => x.aviso(pago.id)), dormir(140).then(() => cosas[que](x, t, bea))]).finally(() => { lento = false; });
    await Promise.all(despues.splice(0));

    if (otra.status === "rejected") expect(otra.reason, String(otra.reason?.stack)).toBeInstanceOf(ErrorNegocio);
    const recibidos = [a, b].map((y) => (y.status === "fulfilled" ? y.value : String(y.reason)));
    const { rows: [cobro] } = await admin.query("select estado, medio from cobro where id = $1", [id]), { rows: ts } = await admin.query("select estado, inicio, fin, contacto_id from turno where negocio_id = $1", [x.id]);
    const suyo = ts.find((y) => y.contacto_id === x.ana), dichos = meta.mandados.filter((m) => /tu turno quedó confirmado/.test(m.text?.body)).length, tareas = (await x.tareas()).length;
    const foto = JSON.stringify({ i, recibidos, cobro, ts, dichos, tareas });
    for (const s of recibidos) expect(que === "se desconecta Mercado Pago" ? [200, 401] : [200], foto).toContain(s);
    expect(dichos, foto).toBeLessThan(2);
    // La plata está anotada, o alguien tiene que ir a mirar.
    expect(cobro.estado === "pagado" || tareas > 0, foto).toBe(true);
    // El que pagó tiene su turno, o alguien tiene que resolverlo.
    expect(suyo?.estado === "reservado" || tareas > 0, foto).toBe(true);
    if (dichos) expect(suyo?.estado === "reservado" || que === "alguien borra a la persona", foto).toBe(true);
  }
});
