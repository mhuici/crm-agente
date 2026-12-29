import { beforeEach, describe, expect, it, vi } from "vitest";
import { turnosDe } from "@/lib/dominio/agenda";
import { pensarRespuesta } from "@/lib/ia/atencion";
import { SinIA, type Llamar } from "@/lib/ia/nucleo";
import { atenderYo, devolver } from "@/lib/whatsapp/chats";
import { procesar } from "@/lib/whatsapp/procesar";
import { admin } from "./base";
import { conMercadoPago, conSenas, lunes, mp } from "./cobros";
import { guion } from "./ia";
import { conMeta, meta } from "./whatsapp";

vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { void fn(); } }));
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

const [, mes, nro] = lunes.split("-").map(Number), elLunes = `lunes ${nro}/${mes}`;
const a = (hora: string) => ({ servicio: "S1", dia_semana: "lunes", fecha: lunes, hora });
type Usa = { usa: [string, unknown][] };
const reserva = (hora = "10:00"): Usa => ({ usa: [["reservar_turno", a(hora)]] });

/** Ana escribe por WhatsApp y contesta el agente de verdad, con un modelo de mentira. */
async function charlando(o: Parameters<typeof conSenas>[0] = {}) {
  const x = await conSenas(o), { id: conv } = await x.charla();
  let n = 0;
  return {
    ...x, conv, turnos: () => x.abrir((c) => turnosDe(c, x.ana)),
    /** `demora`: cuántos segundos antes lo mandó. WhatsApp avisa la hora en que salió, y el aviso llega después. */
    llega: (texto: string, demora = 0) => x.entra({ from: "5491155551234", id: `wamid.${x.id}.${++n}`, timestamp: String(Math.floor(Date.now() / 1000) - demora), type: "text", text: { body: texto } }),
    contesta: (llamar: Llamar) => procesar(x.id, conv, { pensar: (neg, c) => pensarRespuesta(neg, c, { llamar }), tiempos: { junta: 0, juntaMax: 0, reintentos: [10, 10, 10, 10] } }),
    recibio: () => meta.mandados.map((m) => m.text.body as string),
  };
}
const caida = () => new SinIA("ia_caida", "La IA no está contestando. Probá de nuevo en un rato.");

describe("la IA se corta", () => {
  it("un tropiezo de un momento se reintenta, y el cliente recibe su respuesta", async () => {
    const e = await charlando(), bueno = guion("¡Hola! ¿En qué te ayudo?");
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n <= 2) throw caida(); return bueno(p); })).toBe("contestada");
    expect(e.recibio()).toEqual(["¡Hola! ¿En qué te ayudo?"]);
    expect((await e.charla()).atiende).toBe("agente");
  });
  it("si no vuelve, sigue una persona y el cliente se entera", async () => {
    const e = await charlando();
    expect(await e.contesta(async () => { throw caida(); })).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringContaining("una persona del equipo")]);
    expect((await e.charla()).motivo_persona).toMatch(/IA/);
  });
  it("si se corta después de guardar el lugar, el cliente recibe cómo pagar la seña", async () => {
    const e = await charlando(), g = guion(reserva());
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n > 1) throw caida(); return g(p); })).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringContaining(mp.preferencias[0].init_point)]);
    expect(await e.turnos()).toHaveLength(1);
  });
});

describe("el lugar guardado", () => {
  it("si reserva y además pasa la charla, el cliente igual recibe cómo pagar la seña", async () => {
    const e = await charlando(), pasa: Usa = { usa: [["pasar_a_persona", { motivo: "Pregunta por estacionamiento", mensaje: "Lo del estacionamiento te lo contesta una persona del equipo." }]] };
    expect(await e.contesta(guion(reserva(), pasa))).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringContaining(mp.preferencias[0].init_point)]);
    expect(e.recibio()[0]).toContain("estacionamiento");
  });
  it("sin seña, si reserva y pasa la charla, el cliente se entera de que quedó reservado", async () => {
    const e = await charlando({ sinCuenta: true }), pasa: Usa = { usa: [["pasar_a_persona", { motivo: "Pregunta por estacionamiento", mensaje: "Eso te lo contesta una persona del equipo." }]] };
    expect(await e.contesta(guion(reserva(), pasa))).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringMatching(/reservado.*10:00/)]);
  });
  it("si escribe mientras el agente reserva, la respuesta que sale trae el enlace", async () => {
    const e = await charlando(), g = guion(reserva(), "Te guardo el lugar. Se confirma cuando pagás la seña.", "Dale, te guardo el lugar. Se confirma cuando pagás la seña.");
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n === 2) await e.llega("genial, gracias"); return g(p); })).toBe("contestada");
    expect(await e.turnos()).toHaveLength(1);
    expect(e.recibio()).toEqual([expect.stringContaining(mp.preferencias[0].init_point)]);
  });
  it("si escribe mientras el agente reserva y después frena, igual le llega cómo pagar", async () => {
    const e = await charlando(), g = guion(reserva(), "Te guardo el lugar. Se confirma cuando pagás la seña.", { usa: [["pasar_a_persona", { motivo: "Pregunta algo", mensaje: "Eso te lo contesta una persona del equipo." }]] });
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n === 2) await e.llega("tienen wifi?"); return g(p); })).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringContaining(mp.preferencias[0].init_point)]);
  });
  it("si escribe mientras el agente reserva sin seña, se entera de que quedó reservado", async () => {
    const e = await charlando({ sinCuenta: true }), g = guion(reserva(), `¡Listo! Te reservé la limpieza del ${elLunes} a las 10:00.`, (p) => { expect(JSON.stringify(p.system)).toContain("T1: Limpieza"); return `Tu turno es el ${elLunes} a las 10:00.`; });
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n === 2) await e.llega("gracias"); return g(p); })).toBe("contestada");
    expect(e.recibio()).toEqual([expect.stringContaining("10:00")]);
  });
  it("una vez que ya lo recibió, no se le repite en cada mensaje", async () => {
    const e = await charlando();
    await e.contesta(guion(reserva(), "Te guardo el lugar. Se confirma cuando pagás la seña."));
    await e.llega("tienen wifi?");
    await e.contesta(guion("No tengo ese dato, pero te guardo el lugar igual."));
    const [uno, dos] = e.recibio();
    expect(uno).toContain(mp.preferencias[0].init_point);
    expect(dos).not.toContain(mp.preferencias[0].init_point);
  });
});

describe("un mensaje que se cruza con la respuesta", () => {
  it.each([0, 2, 30])("salió %i segundos antes y llegó después: se contesta igual", async (demora) => {
    const e = await charlando();
    await e.contesta(guion("¡Hola! ¿En qué te ayudo?"));
    await e.llega("cuánto sale la limpieza?", demora);
    const g = guion("La limpieza sale $38.000.");
    expect(await e.contesta(g)).toBe("contestada");
    expect(e.recibio()).toEqual(["¡Hola! ¿En qué te ayudo?", "La limpieza sale $38.000."]);
    // La IA ve la charla en el orden en que se fue contestando.
    expect(g.pedidos[0].messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });
  it("si justo contestó una persona y después le devuelve la charla al agente, también", async () => {
    const e = await charlando();
    await e.contesta(guion("¡Hola! ¿En qué te ayudo?"));
    await e.abrir((c) => atenderYo(c, e.ana));
    await e.llega("cuánto sale la limpieza?", 5);
    expect((await e.abrir((c) => devolver(c, e.ana))).contestar).toBe(true);
  });
});

describe("dos cosas en la misma vuelta", () => {
  it("pide dos veces el mismo turno: queda uno solo", async () => {
    const e = await charlando({ sinCuenta: true });
    await e.contesta(guion({ usa: [["reservar_turno", a("10:00")], ["reservar_turno", a("10:00")], ["reservar_turno", a("10:00")]] }, `¡Listo! Te reservé la limpieza del ${elLunes} a las 10:00.`));
    expect(await e.turnos()).toHaveLength(1);
  });
  it("si se queda sin vueltas a la mitad, el cliente recibe lo que sí quedó hecho", async () => {
    const e = await charlando({ sinCuenta: true }), mira: Usa = { usa: [["ver_horarios", { servicio: "S1", desde: lunes }]] };
    expect(await e.contesta(guion(reserva(), mira, mira, mira, mira, mira))).toBe("persona");
    expect(e.recibio()).toEqual([expect.stringMatching(/Quedó reservado: Limpieza.*10:00/)]);
    expect((await e.charla()).motivo_persona).toContain("reservó Limpieza");
  });
  it("si alguien del equipo toma la charla justo después de que reservó, el turno queda y no sale nada más", async () => {
    const e = await charlando({ sinCuenta: true }), g = guion(reserva(), "¡Listo!");
    let n = 0;
    expect(await e.contesta(async (p) => { if (++n === 2) await admin.query("update conversacion set atiende = 'persona' where id = $1", [e.conv]); return g(p); })).toBe("persona");
    expect(await e.turnos()).toHaveLength(1);
    expect(e.recibio()).toEqual([]);
  });
});
