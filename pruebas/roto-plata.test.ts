import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cambiarEstadoTurno, huecos, reservar, verTurno } from "@/lib/dominio/agenda";
import { reservarConSena } from "@/lib/dominio/cobros";
import { borrarContacto, crearContacto } from "@/lib/dominio/contactos";
import { sumarDias } from "@/app/n/[negocio]/agenda/dias";
import { deLocal, dia, ZONA } from "@/lib/fechas";
import { pensarRespuesta } from "@/lib/ia/atencion";
import { atenderPedido } from "@/lib/ia/interno";
import type { Llamar } from "@/lib/ia/nucleo";
import { revisarVencidos } from "@/lib/mercadopago/cobrar";
import { desconectar } from "@/lib/mercadopago/cuenta";
import { procesar } from "@/lib/whatsapp/procesar";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { admin } from "./base";
import { alas, conMercadoPago, conSenas, lunes, mp } from "./cobros";
import { guion } from "./ia";
import { conMeta, meta } from "./whatsapp";

const despues: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
const termino = async () => { await Promise.all(despues.splice(0)); };
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(termino);

const T = { junta: 0, juntaMax: 0, reintentos: [10, 10, 10, 10], limite: 20_000 };
const verTurnoDe = (x: Awaited<ReturnType<typeof conSenas>>, id: string) => x.abrir((c) => verTurno(c, id));
const dichos = () => meta.mandados.map((m) => m.text.body as string);

it("pagó mientras el agente pensaba: no le pide de nuevo una seña que ya le confirmaron", async () => {
  const x = await conSenas(), t = await x.retener(), b = await x.cobro();
  await x.entra({ from: "5491155551234", id: `wamid.${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "ya pagué" } });
  const llamar: Llamar = guion(
    `Todavía no me figura. Podés pagarla acá: ${t.sena!.enlace}`,
    (p) => (JSON.stringify(p.system).includes("ya paga") ? "¡Perfecto! Ya está, te esperamos." : "MAL"));
  let primera = true;
  const fin = await procesar(x.id, (await x.charla()).id, { tiempos: T, pensar: async (n, c) => {
    const d = await pensarRespuesta(n, c, { llamar });
    if (primera) { primera = false; expect(await x.aviso(mp.paga(b.id, 10000).id)).toBe(200); await termino(); }
    return d;
  } });
  expect(fin).toBe("contestada");
  expect(dichos()).toEqual([expect.stringContaining("tu turno quedó confirmado"), "¡Perfecto! Ya está, te esperamos."]);
});

it("al desconectar, el que venció sin que se le preguntara a Mercado Pago también deja una tarea", async () => {
  const x = await conSenas(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
  await x.retener(); const b = await x.cobro(); await x.vencer();
  mp.paga(b.id, 10000); // pagó en el último minuto y el aviso no llegó
  await x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: otra, inicio: alas("10:00"), origen: "persona" }));
  await desconectar(x.abrir);
  expect(await x.tareas()).toEqual([expect.stringMatching(/Ana Prueba/)]);
});

it("si no se le pudo preguntar a Mercado Pago, alguien se entera: enseguida si la clave no sirve, al día si no contesta", async () => {
  const x = await conSenas();
  await x.retener(); await x.vencer();
  mp.responder = () => ({ estado: 503, datos: {} });
  await revisarVencidos(x.id, Date.now() + 1e4);
  expect([(await x.cobro()).estado, await x.tareas()]).toEqual(["pendiente", []]);
  await admin.query("update turno set vence_en = now() - interval '25 hours' where negocio_id = $1", [x.id]);
  await revisarVencidos(x.id, Date.now() + 1e4);
  expect([(await x.turno()).estado, (await x.cobro()).estado, await x.tareas()]).toEqual(["cancelado", "vencido", [expect.stringMatching(/Mirar en Mercado Pago si Ana Prueba pagó .*en todo un día no contestó/)]]);

  mp.responder = null;
  const y = await conSenas();
  await y.retener(); await y.vencer(); const b = await y.cobro(), pago = mp.paga(b.id, 10000);
  mp.responder = () => ({ estado: 401, datos: {} });
  expect(await y.aviso(pago.id)).toBe(503);
  await revisarVencidos(y.id, Date.now() + 1e4);
  expect([(await y.turno()).estado, await y.tareas()]).toEqual(["cancelado", [expect.stringMatching(/la clave guardada ya no sirve/)]]);
  // Con la clave nueva, el aviso que Mercado Pago sigue mandando lo arregla solo.
  mp.responder = null;
  expect(await y.aviso(pago.id)).toBe(200);
  expect([(await y.turno()).estado, (await y.cobro()).estado]).toEqual(["reservado", "pagado"]);
});

it("soltar el lugar con la pantalla vieja no cancela un turno que se acaba de pagar", async () => {
  const x = await conSenas(), t = await x.retener(), b = await x.cobro();
  await x.aviso(mp.paga(b.id, 10000).id); await termino();
  expect(dichos()).toEqual([expect.stringContaining("tu turno quedó confirmado")]);
  await expect(x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado", t))).rejects.toMatchObject({ codigo: "cambio_recien", message: expect.stringContaining("recién entró la seña") });
  const ahora = await x.abrir((c) => verTurno(c, t.id));
  expect(ahora.estado).toBe("reservado");
  // Con la pantalla al día se puede.
  expect((await x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado", ahora))).estado).toBe("cancelado");
});

it("si se cortó entre guardar el lugar y tener el enlace, al retomar sigue una persona: el cliente no queda esperando un enlace que no hay", async () => {
  const x = await conSenas();
  await x.sistema((c) => reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio: alas("10:00"), origen: "atencion" })); // y acá se cortó
  const d = await pensarRespuesta(x.id, (await x.charla()).id, { llamar: guion("Te guardo el lugar. El turno se confirma cuando pagás la seña de $10.000.") });
  expect(d).toMatchObject({ tipo: "persona", motivo: expect.stringContaining("sin el enlace"), texto: expect.stringContaining("persona del equipo") });
});

it("borrar a alguien que justo pagó deja dicho que hay plata para devolver, sin decir de quién", async () => {
  const x = await conSenas(); await x.retener();
  const pago = mp.paga((await x.cobro()).id, 10000);
  await x.aviso(pago.id); await termino();
  await x.abrir((c) => borrarContacto(c, x.ana));
  expect(await x.tareas()).toEqual([expect.stringMatching(new RegExp(`^Se borró a una persona con la seña paga: \\$\\s10\\.000 \\(Limpieza, .*operación ${pago.id}\\.$`))]);
  expect((await x.tareas()).join()).not.toMatch(/Ana/);
});

it("Mercado Pago colgado en un negocio no frena a los demás", { timeout: 30_000 }, async () => {
  const x = await conSenas(), otro = await conSenas();
  for (const h of ["10:00", "11:00", "12:00"]) await x.retener(h);
  await otro.retener();
  await admin.query("update turno set vence_en = now() - interval '1 minute' where estado = 'retenido'");
  await admin.query("update cobro set creado_en = creado_en - interval '1 hour' where negocio_id = $1", [x.id]);
  const suyos = (await admin.query("select id from cobro where negocio_id = $1", [x.id])).rows.map((r) => r.id);
  mp.responder = async (p) => { if (suyos.includes(p.buscar.external_reference)) await new Promise((r) => setTimeout(r, 9000)); return undefined; };
  const antes = Date.now();
  await ponerseAlDia();
  expect(Date.now() - antes).toBeLessThan(12_000); // una espera, no tres
  expect((await otro.turno()).estado).toBe("cancelado");
  expect((await x.turno()).estado).toBe("retenido"); // sin respuesta, no se suelta
});

it("el día que Chile adelanta el reloj empieza ese día y no el anterior", async () => {
  for (const [zona, hora] of [["America/Santiago", "2027-09-05T00:00"], ["Europe/Madrid", "2027-03-28T02:30"], ["America/Santiago", "2027-09-05T10:00"], [ZONA, "2028-02-29T00:00"]])
    expect(deLocal(hora, zona), `${zona} ${hora}`).toEqual((await admin.query("select $1::timestamp at time zone $2 as t", [hora, zona])).rows[0].t);
  expect(dia(deLocal("2027-09-05T00:00", "America/Santiago"), "America/Santiago")).toBe("2027-09-05"); // antes, el 4 a las 23
});

it("buscar horarios no tarda más por tener una agenda de años", { timeout: 60_000 }, async () => {
  const x = await conSenas();
  await admin.query(`insert into turno (negocio_id, recurso_id, contacto_id, titulo, inicio, fin, estado)
    select $1, $2, $3, 'x', now() - make_interval(hours => n), now() - make_interval(hours => n - 1), 'cumplido' from generate_series(1, 20000) n`, [x.id, x.recursoId, x.ana]);
  await admin.query("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, $2, d, '08:00', '22:00' from generate_series(2, 6) d", [x.id, x.recursoId]);
  const antes = Date.now(), libres = await x.abrir((c) => huecos(c, { servicioId: x.servicioId, desde: lunes, hasta: sumarDias(lunes, 60) }));
  expect(libres.length).toBeGreaterThan(400);
  expect(Date.now() - antes).toBeLessThan(2000); // antes, más de seis segundos
});

it("si la seña entra en el momento en que el agente interno cancela, no lo cancela sin saberlo", async () => {
  const x = await conSenas(), t = await x.retener(), b = await x.cobro();
  // El pago quedó a medio anotar: el agente todavía ve el turno esperando la seña.
  await admin.query("begin");
  await admin.query("update turno set estado = 'reservado', vence_en = null where id = $1", [t.id]);
  await admin.query("update cobro set estado = 'pagado', medio = 'mercadopago', pago_id = 'p1', pagado_en = now() where id = $1", [b.id]);
  const llamar = guion({ usa: [["cancelar_turno", { turno: t.id }]] }, "No lo cancelé: recién entró la seña."), pedido = atenderPedido({ usuarioId: x.usuario, negocioId: x.id, pedido: "cancelá el de Ana", llamar });
  await vi.waitFor(async () => expect((await admin.query("select 1 from pg_locks where not granted and pid in (select pid from pg_stat_activity where datname = current_database())")).rows.length).toBeGreaterThan(0), { timeout: 5000 });
  await admin.query("commit");
  expect((await pedido).hecho).toEqual([]);
  expect(await verTurnoDe(x, t.id)).toMatchObject({ estado: "reservado", sena: { estado: "pagado" } });
});
