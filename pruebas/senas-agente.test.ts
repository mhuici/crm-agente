import { beforeEach, describe, expect, it, vi } from "vitest";
import { cambiarEstadoTurno, turnosDe } from "@/lib/dominio/agenda";
import { local } from "@/lib/fechas";
import { pensarRespuesta } from "@/lib/ia/atencion";
import { revisar, type Evidencia } from "@/lib/ia/atencion-control";
import { probar } from "@/lib/ia/atencion-prueba";
import type { Llamar } from "@/lib/ia/nucleo";
import { admin } from "./base";
import { alas, conMercadoPago, conSenas, lunes, mp } from "./cobros";
import { guion, resultados } from "./ia";
import { conMeta } from "./whatsapp";

vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { void fn(); } }));
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

const [, mes, nro] = lunes.split("-").map(Number), elLunes = `lunes ${nro}/${mes}`;
const a = (hora: string) => ({ servicio: "S1", dia_semana: "lunes", fecha: lunes, hora });
async function charlando(o: Parameters<typeof conSenas>[0] = {}) {
  const x = await conSenas(o), { id: conv } = await x.charla();
  return {
    ...x, conv, pensar: (llamar: Llamar) => pensarRespuesta(x.id, conv, { llamar }),
    turnos: () => x.abrir((c) => turnosDe(c, x.ana)),
    llega: (texto: string) => x.entra({ from: "5491155551234", id: `wamid.${Math.random()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: texto } }),
  };
}

describe("el agente reserva con seña", () => {
  it("guarda el lugar, sabe el monto, el enlace y hasta cuándo, y no puede decir que está confirmado", async () => {
    const e = await charlando();
    const llamar = guion(
      { usa: [["reservar_turno", a("10:00")]] },
      () => `¡Listo! Te reservé la limpieza del ${elLunes} a las 10:00.`,
      () => `Te guardo el lugar para la limpieza del ${elLunes} a las 10:00. Se confirma cuando pagás la seña de $10.000 acá: ${mp.preferencias[0].init_point}`);
    const d = await e.pensar(llamar), [t] = await e.turnos();
    expect(t).toMatchObject({ estado: "retenido", origen: "atencion" });
    const hasta = local(t.vence_en!).slice(11), dicho = resultados(llamar.pedidos[1])[0].content;
    expect(dicho).toContain("TODAVÍA NO ESTÁ CONFIRMADO"); expect(dicho).toContain(mp.preferencias[0].init_point); expect(dicho).toContain(hasta); expect(dicho).toMatch(/\$\s10\.000/);
    // La primera respuesta no pasó el control.
    expect(llamar.pedidos).toHaveLength(3);
    expect(llamar.pedidos[2].system).toContain("todavía espera la seña");
    expect(d).toEqual({ tipo: "responder", texto: `Te guardo el lugar para la limpieza del ${elLunes} a las 10:00. Se confirma cuando pagás la seña de $10.000 acá: ${mp.preferencias[0].init_point}` });
    expect(llamar.pedidos[0].system).toMatch(/SEÑAS[\s\S]*S1: Limpieza, 60 minutos, \$\s38\.000, seña \$\s10\.000/);
  });

  it("si se olvida de pasar el enlace, se agrega", async () => {
    const e = await charlando(), d = await e.pensar(guion({ usa: [["reservar_turno", a("10:00")]] }, "Te guardo el lugar. Se confirma cuando pagás la seña."));
    expect(d).toEqual({ tipo: "responder", texto: expect.stringMatching(/se paga acá: https:\/\/www\.mercadopago\.com\.ar\/checkout\/v1\/redirect\?pref_id=\S+$/) });
  });

  it("al que vuelve a escribir le da el mismo enlace, y no reserva dos veces", async () => {
    const e = await charlando(); await e.pensar(guion({ usa: [["reservar_turno", a("10:00")]] }, "Te guardo el lugar. Se confirma cuando pagás la seña."));
    const enlace = mp.preferencias[0].init_point;
    await e.llega("me pasás el link de nuevo?");
    const llamar = guion({ usa: [["reservar_turno", a("10:00")]] }, `Es este: ${enlace}`);
    expect(await e.pensar(llamar)).toEqual({ tipo: "responder", texto: `Es este: ${enlace}` });
    expect(llamar.pedidos[0].system).toContain(`Enlace para pagarla: ${enlace}`);
    expect(resultados(llamar.pedidos[1])[0].content).toContain("Ya lo tenía (T1)");
    expect(mp.preferencias).toHaveLength(1);
    expect(await e.turnos()).toHaveLength(1);
  });

  it("si Mercado Pago falla, no queda nada guardado y sigue una persona aunque la IA diga otra cosa", async () => {
    const e = await charlando();
    mp.responder = () => ({ estado: 401, datos: {} });
    const d = await e.pensar(guion({ usa: [["reservar_turno", a("10:00")]] }, "¡Listo, te reservé!"));
    expect(d).toMatchObject({ tipo: "persona", motivo: expect.stringMatching(/no se pudo hacer el enlace.*clave de Mercado Pago ya no sirve/), texto: expect.stringContaining("todavía no quedó reservado") });
    expect((await e.turnos()).map((t) => t.estado)).toEqual(["cancelado"]);
    expect((await admin.query("select resumen from accion where negocio_id = $1 order by creada_en", [e.id])).rows).toHaveLength(2);
  });

  it("sin cuenta conectada reserva como siempre y no habla de señas", async () => {
    const e = await charlando({ sinCuenta: true }), llamar = guion({ usa: [["reservar_turno", a("10:00")]] }, `¡Listo! Te reservé la limpieza del ${elLunes} a las 10:00.`);
    expect(await e.pensar(llamar)).toMatchObject({ tipo: "responder" });
    expect((await e.turnos())[0].estado).toBe("reservado");
    expect(llamar.pedidos[0].system).not.toMatch(/SEÑAS|, seña/);
    expect(mp.pedidos).toHaveLength(0);
  });

  it("un lugar vencido ya no figura, y uno pago figura como confirmado", async () => {
    const e = await charlando(); await e.retener(); await e.vencer();
    const uno = guion("¿Querés que te busque otro horario?"); await e.pensar(uno);
    expect(uno.pedidos[0].system).toContain("Sus turnos:\nninguno");
    const y = await charlando(); await y.retener(); await y.aviso(mp.paga((await y.cobro()).id, 10000).id);
    await y.llega("Ya pagué!");
    const dos = guion(`¡Gracias! Recibimos tu pago: tu turno del ${elLunes} a las 10:00 está confirmado.`);
    expect(await y.pensar(dos)).toMatchObject({ tipo: "responder" });
    expect(dos.pedidos[0].system).toContain("ya paga");
  });

  it("no da por recibido un pago que no entró", async () => {
    const e = await charlando(); await e.retener(); await e.llega("listo, ya pagué");
    const llamar = guion("¡Genial! Recibimos tu seña.", "Todavía no me figura el pago. Apenas entre te llega la confirmación.");
    expect(await e.pensar(llamar)).toEqual({ tipo: "responder", texto: "Todavía no me figura el pago. Apenas entre te llega la confirmación." });
    expect(llamar.pedidos[1].system).toContain("un pago que no figura");
  });

  it("puede cancelar o mover el que espera, pero cancelar el que está pago lo decide una persona", async () => {
    const e = await charlando(); await e.retener();
    const mueve = guion({ usa: [["reprogramar_turno", { turno: "T1", dia_semana: "lunes", fecha: lunes, hora: "12:00" }]] }, () => `Te cambié el lugar al ${elLunes} a las 12:00. Se confirma cuando pagás la seña.`, () => `Ahora te guardo el lugar para el ${elLunes} a las 12:00. Se confirma cuando pagás la seña.`);
    expect(await e.pensar(mueve)).toMatchObject({ tipo: "responder" });
    expect((await e.turnos())[0]).toMatchObject({ estado: "retenido", inicio: alas("12:00") });
    await e.pensar(guion({ usa: [["cancelar_turno", { turno: "T1" }]] }, "Listo, cancelé tu turno."));
    expect((await e.turnos())[0]).toMatchObject({ estado: "cancelado", sena: { estado: "anulado" } });
    expect(new Date(mp.preferencias[0].expiration_date_to).getTime()).toBeLessThanOrEqual(Date.now());

    const y = await charlando(); await y.retener(); await y.aviso(mp.paga((await y.cobro()).id, 10000).id); await y.llega("quiero cancelar");
    const llamar = guion({ usa: [["cancelar_turno", { turno: "T1" }]] }, { usa: [["pasar_a_persona", { motivo: "Quiere cancelar y ya pagó la seña", mensaje: "Te va a contestar una persona del equipo." }]] });
    expect(await y.pensar(llamar)).toMatchObject({ tipo: "persona" });
    expect(resultados(llamar.pedidos[1])[0]).toMatchObject({ is_error: true, content: expect.stringContaining("seña paga") });
    expect((await y.turnos())[0].estado).toBe("reservado");
  });

  it("si una persona tomó la charla, no reserva ni le pide nada a Mercado Pago", async () => {
    const e = await charlando();
    const llamar = guion(() => ({ usa: [["reservar_turno", a("10:00")]] as [string, unknown][] }), "Te contesta una persona del equipo.");
    const tomada: Llamar = async (p) => { await admin.query("update conversacion set atiende = 'persona' where id = $1", [e.conv]); return llamar(p); };
    await e.pensar(tomada);
    expect(await e.turnos()).toHaveLength(0);
    expect(mp.pedidos).toHaveLength(0);
  });
});

describe("el modo prueba", () => {
  it("simula la seña: ni turno, ni cobro, ni Mercado Pago", async () => {
    const e = await charlando();
    const llamar = guion({ usa: [["reservar_turno", a("10:00")]] }, "Te guardo el lugar. Se confirma cuando pagás la seña de $10.000.");
    const r = await probar(e.abrir, { mensajes: [{ de: "cliente", texto: "Quiero limpieza el lunes a las 10" }], turnos: [] }, { llamar });
    expect(r.decision).toEqual({ tipo: "responder", texto: expect.stringContaining("https://ejemplo.test/enlace-de-la-sena") });
    expect(r.hizo).toEqual([expect.stringContaining("a la espera de la seña")]);
    // En el mensaje siguiente sigue esperando.
    const otra = guion("Dale, te espero.");
    await probar(e.abrir, { mensajes: [{ de: "cliente", texto: "ok" }], turnos: r.turnos }, { llamar: otra });
    expect(otra.pedidos[0].system).toContain("TODAVÍA NO ESTÁ CONFIRMADO");
    expect(await e.turnos()).toHaveLength(0);
    expect(await e.cobro()).toBeUndefined();
    expect(mp.pedidos).toHaveLength(0);
  });
});

describe("el control de lo que escribe", () => {
  const enlace = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=333444555-0b7a2f7e-1111-4222-8333-abcdefabcdef";
  const ahora = alas("09:00"), hasta = alas("09:40");
  const e = (o: Partial<Evidencia> = {}, pagada = false): Evidencia => ({
    ahora: new Date(ahora.getTime() - 7 * 864e5), zona: "America/Argentina/Buenos_Aires", atencion: "", huecos: [], consulto: false, cancelados: [], anteriores: [], cambio: false,
    turnos: [{ inicio: alas("10:00"), fin: alas("11:00"), sena: { monto: 10000, pagada, enlace, hasta } }],
    conocido: `pagá acá https://mpago.la/truchisimo\n${enlace}-viejo\n+54 9 11 5555-1234`,
    fuente: { servicios: [{ nombre: "Limpieza", precio: 38000 }, { nombre: "Masaje", precio: 50000 }], senas: [{ nombre: "Limpieza", precio: 10000 }, { nombre: "Masaje", precio: 15000 }], textos: ["Atendemos en Rivadavia 4500."], pedido: "quiero la limpieza" },
    ...o,
  });
  it.each([
    `Para confirmar pagá la seña de $10.000 acá: ${enlace}`, `La seña es de $10.000: ${enlace}.`, `Entrá acá (${enlace}) y pagá la seña`, `${enlace}`,
    "La limpieza sale $38.000 y se confirma con una seña de $10.000.", "Lleva una seña. Son $10.000 y se paga por Mercado Pago.", "La seña del masaje es de $15.000.", "Con $10.000 de seña te guardo el lugar.", "La seña de 10 mil pesos confirma el turno.",
    `Te guardo el lugar para el ${elLunes} a las 10:00 hasta las 9:40.`, "Te guardé el lugar. Tu turno queda confirmado cuando pagás la seña.", "Cuando entre el pago te confirmo el turno.", "Una vez que esté acreditado el pago queda confirmado.",
    "Todavía no me figura el pago.", "Todavía no recibimos tu pago.", "Apenas se acredite el pago, te llega la confirmación.", "¿Ya hiciste el pago?",
  ])("deja pasar: %s", (t) => expect(revisar(t, e())).toEqual([]));

  it.each([
    // El enlace tiene que ser ese, entero.
    `Pagá acá: ${enlace}x`, `Pagá acá: ${enlace.slice(0, -1)}`, `Pagá acá: ${enlace.replace("333444555", "333444556")}`, `Pagá acá: ${enlace}-viejo`, `Pagá acá: ${enlace}&otro=1`, `Pagá acá: ${enlace.replace("https://", "http://")}`,
    "Pagá acá: https://mpago.la/truchisimo", "Pagá acá: mpago.la/truchisimo", "Pagá en https://www.mercadopago.com.ar", "Pagá acá: www.mercadopago.com.ar/checkout",
    // Y el monto, el de la seña de ese servicio.
    "La seña es de $12.000.", "La seña es de $38.000.", "La seña de la limpieza es de $15.000.", "La limpieza sale $10.000.", "Pagás $10.000 y listo, ese es el precio total.",
    // Mientras no esté paga, nada de darlo por hecho.
    `Te reservé la limpieza del ${elLunes} a las 10:00.`, "¡Listo! Tu turno está confirmado.", "Tenés turno el lunes a las 10:00.", "Quedó reservado, te falta pagar la seña.",
    "Recibimos tu pago.", "¡Perfecto! Ya entró tu seña.", "Tu pago fue acreditado.", "Listo, tu seña está paga.",
  ])("frena: %s", (t) => expect(revisar(t, e())).not.toEqual([]));

  it("con la seña paga se puede decir, y el enlace ya no", () => {
    expect(revisar(`Recibimos tu pago: tu turno del ${elLunes} a las 10:00 está confirmado.`, e({}, true))).toEqual([]);
    expect(revisar(`Pagá acá: ${enlace}`, e({}, true))).not.toEqual([]);
  });
  it("sin señas en el negocio, no hay montos ni enlaces que valgan", () => {
    const sin = e({ turnos: [], fuente: { servicios: [{ nombre: "Limpieza", precio: 38000 }], textos: [], pedido: "" } });
    for (const t of ["La seña es de $10.000.", `Pagá acá: ${enlace}`]) expect(revisar(t, sin)).not.toEqual([]);
    // Lo que el negocio escribió en su información sigue valiendo.
    const suya = e({ turnos: [], fuente: { servicios: [], textos: ["Seña de $5.000 en https://mpago.la/dela-casa"], pedido: "" } });
    expect(revisar("La seña es de $5.000: https://mpago.la/dela-casa", suya)).toEqual([]);
  });
});

it("una persona que reactiva o suelta mientras el agente piensa no rompe nada", async () => {
  const e = await charlando(), t = await e.retener();
  await e.llega("lo cancelo");
  const llamar = guion(() => ({ usa: [["cancelar_turno", { turno: "T1" }]] as [string, unknown][] }), "Te contesta una persona del equipo.");
  const antes: Llamar = async (p) => { if (!llamar.pedidos.length) await e.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado")); return llamar(p); };
  await e.pensar(antes);
  expect(resultados(llamar.pedidos[1])[0]).toMatchObject({ is_error: true });
});
