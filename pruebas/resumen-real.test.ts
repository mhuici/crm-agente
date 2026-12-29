import { expect, it } from "vitest";
import { cambiarEstadoTurno, huecos, reservar } from "@/lib/dominio/agenda";
import { registrar } from "@/lib/dominio/acciones";
import { resumen } from "@/lib/dominio/resumen";
import { avisos, saludDe } from "@/lib/dominio/salud";
import { dia, ZONA } from "@/lib/fechas";
import type { Decision } from "@/lib/ia/atencion";
import { procesar } from "@/lib/whatsapp/procesar";
import { admin } from "./base";
import { entrante } from "./meta-falsa.mjs";
import { conectado, conMeta } from "./whatsapp";

conMeta();

// El recorrido de verdad: entra un mensaje, el agente contesta, frena o reserva, y el resumen lo cuenta bien.
it("cuenta lo que hacen el agente y el equipo cuando pasa de verdad", async () => {
  const x = await conectado(), hoy = dia(new Date()), n = new Date(`${hoy}T12:00:00Z`).getUTCDay(), lunes = new Date(Date.parse(`${hoy}T12:00:00Z`) - ((n + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const [{ id: recurso }] = (await admin.query("select id from recurso where negocio_id = $1", [x.id])).rows;
  // Abierto un solo día, que no es hoy ni mañana: lo que contesta ahora es con el negocio cerrado.
  await admin.query("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, $3, '00:00', '24:00')", [x.id, recurso, (n + 3) % 7]);
  const [{ id: servicio }] = (await admin.query("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000) returning id", [x.id])).rows;
  const llega = async (de: string, decision: Decision) => { const { contestar: [{ conversacionId }] } = await x.entra(entrante("hola", de)); return procesar(x.id, conversacionId, { pensar: async () => decision, tiempos: { junta: 0, juntaMax: 0 } }); };
  await llega("5491155550001", { tipo: "responder", texto: "Sale $ 38.000." }); await llega("5491155550001", { tipo: "responder", texto: "De nada." });
  await llega("5491155550002", { tipo: "persona", motivo: "Pidió una persona.", texto: "Te contesta alguien del equipo." });
  const [k] = (await admin.query("select id from contacto where negocio_id = $1 order by creado_en limit 1", [x.id])).rows, [h] = await x.abrir((c) => huecos(c, { servicioId: servicio, desde: hoy, hasta: dia(new Date(Date.now() + 9 * 864e5)), limite: 3 }));
  const t = await x.sistema((c) => registrar(c, { pedidoId: crypto.randomUUID(), agente: "atencion", herramienta: "reservar_turno" }, async () => ({ valor: await reservar(c, { servicioId: servicio, contactoId: k.id, inicio: h.inicio, origen: "atencion" }), resumen: "" })));

  const ver = () => x.abrir((c) => resumen(c, lunes, ZONA, new Date(Date.now() + 1000)));
  expect(await ver()).toMatchObject({ enCurso: true, esperando: 1, semana: { nuevas: 2, fuera: 1, charlas: { solas: 1, conAyuda: 1 }, reservas: { n: 1, plata: 38000, cancelados: 0 }, senas: null } });
  await x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado"));
  expect((await ver()).semana.reservas).toMatchObject({ n: 0, plata: 0, cancelados: 1 });

  const s = (await saludDe(x.usuario))[0];
  expect(s).toMatchObject({ respuestas: 3, esperando: 1, esperando_rato: 0, sin_salir: 0 }); expect(avisos(s)).toEqual([]); // frenó recién: todavía no es para avisar
});
