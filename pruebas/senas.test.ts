import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { comoEsta } from "@/app/n/[negocio]/agenda/Grilla";
import { armarVista } from "@/app/n/[negocio]/agenda/vista";
import { conNegocio, conSistema, suelta } from "@/lib/base";
import { descifrar } from "@/lib/cifrado";
import { deshacerOExplicar, registrar } from "@/lib/dominio/acciones";
import { cambiarEstadoTurno, guardarServicio, huecos, recursos, reprogramar, reservar, servicios, turnos, verTurno } from "@/lib/dominio/agenda";
import { cobrarAMano, reservarConSena, verCuenta } from "@/lib/dominio/cobros";
import { borrarContacto, crearContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar } from "@/lib/dominio/negocios";
import { local, ZONA } from "@/lib/fechas";
import { atenderPedido } from "@/lib/ia/interno";
import { cerrarEnlace, pedirEnlace, revisarVencidos } from "@/lib/mercadopago/cobrar";
import { conectar, desconectar, guardarEspera } from "@/lib/mercadopago/cuenta";
import { ponerseAlDia } from "@/lib/whatsapp/tareas";
import { admin, negocio, persona } from "./base";
import { alas, conMercadoPago, conSenas, lunes, mp } from "./cobros";
import { CUENTA_MP, FIRMA, TOKEN } from "./mp-falso.mjs";
import { guion, resultados } from "./ia";
import { conMeta, meta } from "./whatsapp";

const despues: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => { despues.push(fn()); } }));
const termino = async () => { await Promise.all(despues.splice(0)); };
conMeta();
conMercadoPago();
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(termino);

const equipoDe = async (x: { abrir: Awaited<ReturnType<typeof negocio>>["abrir"] }) => { const u = await persona(); await aceptarInvitacion(u, await x.abrir((c) => invitar(c, "equipo"))); return u; };
const codigo = (c: string) => ({ codigo: c });

describe("conectar la cuenta", () => {
  it("la comprueba, dice de quién es y guarda las claves cifradas y atadas al negocio", async () => {
    const x = await negocio();
    await conectar(x.abrir, { token: ` ${TOKEN} `, firma: FIRMA });
    expect(await x.abrir(verCuenta)).toMatchObject({ nombre: "Negocio De Prueba (ESTETICA.PRUEBA)", externo_id: CUENTA_MP, minutos_espera: 60 });
    const g = (await admin.query("select * from cuenta_cobro where negocio_id = $1", [x.id])).rows[0];
    expect(JSON.stringify(g)).not.toContain(TOKEN);
    expect(JSON.stringify(g)).not.toContain(FIRMA);
    expect([descifrar(g.token_cifrado, x.id), descifrar(g.firma_cifrada, x.id)]).toEqual([TOKEN, FIRMA]);
    expect(() => descifrar(g.token_cifrado, randomUUID())).toThrow();
    expect(JSON.stringify(await x.abrir(verCuenta))).not.toMatch(/cifrad|APP_USR/);
  });

  it("no guarda una clave que no sirve, de prueba, de otro país ni la pública", async () => {
    const x = await negocio();
    const probar = (token: string, firma = FIRMA) => conectar(x.abrir, { token, firma });
    await expect(probar("")).rejects.toThrow("Access Token");
    await expect(probar("TEST-123-456")).rejects.toThrow("prueba");
    await expect(probar("APP_USR-corta")).rejects.toThrow("completo");
    await expect(probar(TOKEN, "corta")).rejects.toThrow("clave secreta");
    await expect(probar(TOKEN, TOKEN)).rejects.toThrow("dos veces");
    expect(mp.pedidos).toHaveLength(0);
    await expect(probar(`${TOKEN}x`)).rejects.toThrow("no reconoce");
    mp.responder = () => ({ estado: 200, datos: { id: 1, nickname: "X", site_id: "MLB" } });
    await expect(probar(TOKEN)).rejects.toThrow("Argentina");
    mp.responder = () => "corta";
    await expect(probar(TOKEN)).rejects.toThrow("no está contestando");
    mp.responder = () => ({ estado: 200, datos: { hola: 1 } });
    await expect(probar(TOKEN)).rejects.toThrow();
    expect(await x.abrir(verCuenta)).toBeNull();
  });

  it("una cuenta de prueba queda marcada, y la clave se cambia pero la cuenta no", async () => {
    const x = await negocio(), yo = (id: number, tags: string[] = []) => { mp.responder = () => ({ estado: 200, datos: { id, nickname: "TETE", site_id: "MLA", tags } }); };
    yo(5, ["test_user"]); await conectar(x.abrir, { token: TOKEN, firma: FIRMA });
    expect((await x.abrir(verCuenta))!.nombre).toBe("TETE (cuenta de prueba)");
    await x.abrir((c) => guardarEspera(c, 120));
    yo(5); await conectar(x.abrir, { token: `${TOKEN}-nueva`, firma: `${FIRMA}-nueva` });
    expect(await x.abrir(verCuenta)).toMatchObject({ nombre: "TETE", minutos_espera: 120 });
    yo(6); await expect(conectar(x.abrir, { token: TOKEN, firma: FIRMA })).rejects.toMatchObject(codigo("cuenta_en_uso"));
  });

  it("solo quien administra conecta, desconecta, cambia la espera o pone una seña", async () => {
    const x = await conSenas(), u = await equipoDe(x), abrir = <T,>(fn: Parameters<typeof conNegocio<T>>[2]) => conNegocio(u, x.id, fn);
    await expect(conectar(abrir, { token: TOKEN, firma: FIRMA })).rejects.toMatchObject(codigo("sin_permiso"));
    await expect(desconectar(abrir)).rejects.toMatchObject(codigo("sin_permiso"));
    await expect(abrir((c) => guardarEspera(c, 30))).rejects.toMatchObject(codigo("sin_permiso"));
    expect(mp.pedidos).toHaveLength(0);
    // Pero sí ve si hay cuenta y puede pedir una seña.
    expect(await abrir((c) => reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio: alas("10:00"), origen: "persona" }))).toMatchObject({ estado: "retenido" });
    const ajeno = await persona();
    await expect(conNegocio(ajeno, x.id, verCuenta)).rejects.toMatchObject(codigo("sin_acceso"));
  });

  it("la espera va de 15 minutos a un día", async () => {
    const x = await conSenas();
    for (const m of [14, 1441, 30.5, NaN]) await expect(x.abrir((c) => guardarEspera(c, m))).rejects.toMatchObject(codigo("dato_invalido"));
    await x.abrir((c) => guardarEspera(c, 15));
    expect((await x.abrir(verCuenta))!.minutos_espera).toBe(15);
  });

  it("al desconectar, los que esperaban quedan reservados con una tarea y el enlace deja de servir", async () => {
    const x = await conSenas();
    await x.retener("10:00");
    await x.retener("11:00");
    await admin.query("update turno set vence_en = now() - interval '1 minute' where inicio = $1 and negocio_id = $2", [alas("11:00"), x.id]);
    expect(await desconectar(x.abrir)).toBe(1);
    expect((await admin.query("select t.estado, b.estado as cobro from turno t join cobro b on b.turno_id = t.id where t.negocio_id = $1 order by t.inicio", [x.id])).rows).toEqual([{ estado: "reservado", cobro: "anulado" }, { estado: "cancelado", cobro: "vencido" }]);
    // El que ya había vencido también: nadie le llegó a preguntar a Mercado Pago si había pagado.
    expect((await x.tareas()).sort()).toEqual([expect.stringMatching(/pagó la seña de \$\s10\.000 .*10:00\).*El turno quedó reservado/), expect.stringMatching(/pagó la seña de \$\s10\.000 .*11:00\).*El lugar ya se soltó/)]);
    expect(new Date(mp.preferencias[0].expiration_date_to).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await x.abrir(verCuenta)).toBeNull();
    expect(await x.aviso(mp.paga((await x.cobro()).id, 10000).id)).toBe(401);
  });
});

describe("la seña de un servicio", () => {
  const base = { nombre: "Masaje", duracionMin: 60, detalle: "", recursos: [] };
  it("es opcional, mayor que cero y no más que el precio", async () => {
    const x = await negocio();
    await expect(x.abrir((c) => guardarServicio(c, { ...base, precio: 1000, sena: 1001 }))).rejects.toThrow("más que el precio");
    for (const sena of [0, -1, NaN, 1e12]) await expect(x.abrir((c) => guardarServicio(c, { ...base, precio: null, sena }))).rejects.toMatchObject(codigo("dato_invalido"));
    const id = await x.abrir((c) => guardarServicio(c, { ...base, precio: 1000, sena: 1000 }));
    const sena = async () => (await x.abrir((c) => servicios(c))).find((s) => s.id === id)!.sena;
    expect(await sena()).toBe(1000);
    // Quien no la nombra no la borra: pero tampoco puede dejarla arriba del precio nuevo.
    await expect(x.abrir((c) => guardarServicio(c, { ...base, id, precio: 500 }))).rejects.toThrow("más que el precio");
    await x.abrir((c) => guardarServicio(c, { ...base, id, precio: 2000 }));
    expect(await sena()).toBe(1000);
    await x.abrir((c) => guardarServicio(c, { ...base, id, precio: 2000, sena: null }));
    expect(await sena()).toBeNull();
  });
});

describe("reservar con seña", () => {
  it("guarda el lugar, pide el enlace y lo manda bien armado", async () => {
    const x = await conSenas(), t = await x.retener();
    expect(t).toMatchObject({ estado: "retenido", sena: { monto: 10000, estado: "pendiente", medio: "mercadopago" } });
    expect(t.vence_en!.getTime() - Date.now()).toBeGreaterThan(59 * 6e4);
    const [p] = mp.preferencias, b = await x.cobro();
    expect(p).toMatchObject({
      items: [{ title: "Seña: Limpieza", quantity: 1, currency_id: "ARS", unit_price: 10000 }], external_reference: b.id, expires: true, binary_mode: true,
      payment_methods: { excluded_payment_types: [{ id: "ticket" }] },
    });
    expect(p.expiration_date_to).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}-03:00$/);
    expect(new Date(p.expiration_date_to).getTime()).toBe(t.vence_en!.getTime());
    // Nada de quién es la persona sale para Mercado Pago.
    expect(JSON.stringify(mp.pedidos.map((q) => q.cuerpo))).not.toMatch(/Ana|5551234/);
    expect(t.sena!.enlace).toBe(p.init_point);
    expect(await x.abrir((c) => huecos(c, { servicioId: x.servicioId, desde: lunes, hasta: lunes }))).toHaveLength(5);
  });

  it("nunca se guarda más allá de cuando empieza el turno", async () => {
    const x = await conSenas(), inicio = new Date(Math.ceil(Date.now() / 6e4) * 6e4 + 10 * 6e4);
    const t = await x.abrir((c) => reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio, origen: "persona", aunqueNoEsteLibre: true }));
    expect(t.vence_en).toEqual(inicio);
    await expect(x.abrir((c) => reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio: new Date(Date.now() - 36e5), origen: "persona", aunqueNoEsteLibre: true }))).rejects.toThrow("ya pasó");
  });

  it("sin cuenta, o sin seña cargada, no se puede pedir", async () => {
    const x = await conSenas({ sinCuenta: true }), pedir = () => x.abrir((c) => reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio: alas("10:00"), origen: "persona" }));
    await expect(pedir()).rejects.toMatchObject(codigo("sin_cobros"));
    await conectar(x.abrir, { token: TOKEN, firma: FIRMA });
    await admin.query("update servicio set sena = null where id = $1", [x.servicioId]);
    await expect(pedir()).rejects.toMatchObject(codigo("sin_sena"));
    expect(await x.turno()).toBeUndefined();
  });

  it.each([["no contesta", "corta" as const], ["da error", { estado: 500, datos: {} }], ["no lo acepta", { estado: 400, datos: { message: "secreto" } }], ["manda un enlace raro", { estado: 201, datos: { id: "1", init_point: "javascript:alert(1)" } }]])(
    "si Mercado Pago %s, suelta el lugar y no deja nada a medias", async (_, respuesta) => {
      const x = await conSenas();
      mp.responder = () => respuesta;
      await expect(x.retener()).rejects.toMatchObject(codigo("sin_enlace"));
      expect(await x.turno()).toMatchObject({ estado: "cancelado", vence_en: null });
      expect(await x.cobro()).toMatchObject({ estado: "anulado", enlace: null });
      expect(await x.abrir((c) => huecos(c, { servicioId: x.servicioId, desde: lunes, hasta: lunes }))).toHaveLength(7);
    });

  it("si alguien lo suelta mientras se pide el enlace, no revive", async () => {
    const x = await conSenas();
    mp.responder = async (p) => { if (p.metodo === "POST") await x.abrir(async (c) => cambiarEstadoTurno(c, (await x.turno()).id, "cancelado")); return undefined; };
    await expect(x.retener()).rejects.toMatchObject(codigo("sin_enlace"));
    expect(await x.cobro()).toMatchObject({ estado: "anulado", enlace: null });
  });

  it("dos personas quieren el mismo lugar a la vez: entra una sola", async () => {
    const x = await conSenas(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    const r = await Promise.allSettled([x.retener("10:00"), x.retener("10:00", otra)]);
    expect(r.map((y) => y.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await admin.query("select count(*)::int as n from cobro where negocio_id = $1", [x.id])).rows[0].n).toBe(1);
  });
});

describe("el lugar que venció", () => {
  it("se puede volver a ofrecer y reservar, y el cobro queda para preguntarle a Mercado Pago", async () => {
    const x = await conSenas(), t = await x.retener(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    await expect(x.retener("10:30", otra)).rejects.toMatchObject(codigo("turno_no_disponible"));
    await x.vencer();
    expect((await x.abrir((c) => huecos(c, { servicioId: x.servicioId, desde: lunes, hasta: lunes }))).map((h) => local(h.inicio).slice(11))).toContain("10:00");
    const n = await x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: otra, inicio: alas("10:30"), origen: "persona" }));
    expect(n.estado).toBe("reservado");
    expect(await x.abrir((c) => verTurno(c, t.id))).toMatchObject({ estado: "cancelado", vence_en: null, sena: { estado: "pendiente" } });
  });

  it("también se puede mover otro turno ahí, o reactivar uno cancelado", async () => {
    const x = await conSenas(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    const suyo = await x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: otra, inicio: alas("12:00"), origen: "persona" }));
    await x.retener(); await x.vencer();
    expect((await x.abrir((c) => reprogramar(c, suyo.id, alas("10:00")))).inicio).toEqual(alas("10:00"));
    await x.abrir((c) => cambiarEstadoTurno(c, suyo.id, "cancelado"));
    await x.retener(); await x.vencer();
    expect((await x.abrir((c) => cambiarEstadoTurno(c, suyo.id, "reservado"))).estado).toBe("reservado");
  });

  it("dos reservas a la vez sobre un lugar vencido no se traban y entra una sola", async () => {
    const x = await conSenas();
    await x.retener(); await x.vencer();
    const r = await Promise.allSettled(Array.from({ length: 4 }, () => x.retener()));
    expect(r.filter((y) => y.status === "fulfilled")).toHaveLength(1);
    for (const y of r) if (y.status === "rejected") expect(["turno_no_disponible", "turno_ocupado"]).toContain(y.reason.codigo);
  });

  it("la tarea programada pregunta antes de soltarlo", async () => {
    const pago = await conSenas(), noPago = await conSenas(), vivo = await conSenas();
    for (const x of [pago, noPago]) { await x.retener(); await x.vencer(); }
    await vivo.retener();
    mp.paga((await pago.cobro()).id, 10000);
    expect((await suelta<{ negocio_id: string }>("select * from negocios_con_senas_vencidas()")).map((r) => r.negocio_id)).toEqual(expect.arrayContaining([pago.id, noPago.id]));
    expect((await ponerseAlDia()).fallas).toBe(0);
    expect([(await pago.turno()).estado, (await pago.cobro()).estado]).toEqual(["reservado", "pagado"]);
    expect([(await noPago.turno()).estado, (await noPago.cobro()).estado]).toEqual(["cancelado", "vencido"]);
    expect([(await vivo.turno()).estado, (await vivo.cobro()).estado]).toEqual(["retenido", "pendiente"]);
    expect(meta.mandados.map((m) => m.text.body)).toEqual([expect.stringContaining("tu turno quedó confirmado")]);
    // La segunda vuelta no encuentra nada que hacer.
    mp.pedidos.length = 0;
    await ponerseAlDia();
    expect(mp.pedidos).toHaveLength(0);
  });

  it("si Mercado Pago no contesta, espera a la próxima vuelta; después de un día lo suelta igual", async () => {
    const x = await conSenas();
    await x.retener(); await x.vencer();
    mp.responder = () => ({ estado: 503, datos: {} });
    expect(await revisarVencidos(x.id, Date.now() + 1e4)).toBe(0);
    expect((await x.turno()).estado).toBe("retenido");
    await admin.query("update turno set vence_en = now() - interval '25 hours' where negocio_id = $1", [x.id]);
    expect(await revisarVencidos(x.id, Date.now() + 1e4)).toBe(1);
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["cancelado", "vencido"]);
  });

  it("si otro ocupó el lugar y el aviso se perdió, la tarea programada se entera del pago", async () => {
    const x = await conSenas(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    await x.retener(); const b = await x.cobro(); await x.vencer();
    mp.paga(b.id, 10000);
    await x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: otra, inicio: alas("10:00"), origen: "persona" }));
    await ponerseAlDia();
    expect((await admin.query("select estado from cobro where id = $1", [b.id])).rows[0].estado).toBe("pagado");
    expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: expect.stringContaining("pagó tarde") });
  });
});

describe("entra el pago", () => {
  it("confirma el turno, le escribe al cliente y deja una nota", async () => {
    const x = await conSenas(); await x.retener();
    const b = await x.cobro(), pago = mp.paga(b.id, 10000);
    expect(await x.aviso(pago.id)).toBe(200);
    await termino();
    expect(await x.turno()).toMatchObject({ estado: "reservado", vence_en: null });
    expect(await x.cobro()).toMatchObject({ estado: "pagado", medio: "mercadopago", pago_id: String(pago.id), revisar: "" });
    expect(meta.mandados.map((m) => m.text.body)).toEqual([expect.stringMatching(/^¡Listo! Recibimos la seña de \$\s10\.000 y tu turno quedó confirmado: Limpieza, lunes, .*10:00\./)]);
    expect((await admin.query("select texto from nota where negocio_id = $1", [x.id])).rows).toEqual([{ texto: expect.stringContaining("Pagó la seña") }]);
    expect(await x.tareas()).toEqual([]);
    expect(await x.charla()).toMatchObject({ atiende: "agente" });
  });

  it("el mismo aviso repetido o varios a la vez: una sola vez", async () => {
    const x = await conSenas(); await x.retener();
    const pago = mp.paga((await x.cobro()).id, 10000);
    expect(await Promise.all(Array.from({ length: 6 }, () => x.aviso(pago.id)))).toEqual(Array(6).fill(200));
    expect(await x.aviso(pago.id)).toBe(200);
    await termino();
    expect(meta.mandados).toHaveLength(1);
    expect((await admin.query("select count(*)::int as n from nota where negocio_id = $1", [x.id])).rows[0].n).toBe(1);
    expect((await admin.query("select count(*)::int as n from evento where negocio_id = $1 and tipo = 'cobro'", [x.id])).rows[0].n).toBe(1);
  });

  it("un aviso falso no hace nada", async () => {
    const x = await conSenas(), otro = await conSenas(); await x.retener();
    const b = await x.cobro(), pago = mp.paga(b.id, 10000);
    expect(await x.aviso(pago.id, { firma: "otra-clave-cualquiera-de-largo" })).toBe(401);
    // La firma cubre el número de la dirección, no el del cuerpo.
    const { POST } = await import("@/app/api/mercadopago/[negocio]/route"), { avisoDePago } = await import("./mp-falso.mjs");
    const mandar = (r: { url: string; opciones: RequestInit }, negocio = x.id) => POST(new Request(r.url, r.opciones), { params: Promise.resolve({ negocio }) }).then((y) => y.status);
    const bueno = avisoDePago("http://local", x.id, pago.id);
    expect(await mandar({ ...bueno, url: bueno.url.replace(`data.id=${pago.id}`, "data.id=999") })).toBe(401);
    for (const h of ["", "ts=,v1=", "v1=abc", `ts=1,v1=${"0".repeat(64)}`]) expect(await mandar({ ...bueno, opciones: { ...bueno.opciones, headers: { ...bueno.opciones.headers, "x-signature": h } } })).toBe(401);
    for (const n of [randomUUID(), "no-es-un-id", "' or 1=1 --"]) expect(await mandar(bueno, n)).toBe(401);
    expect(await mandar({ ...bueno, opciones: { ...bueno.opciones, body: "x".repeat(70_000) } })).toBe(413);
    expect(mp.pedidos.filter((p) => p.ruta.startsWith("/v1/payments"))).toHaveLength(0);
    // Un pago que existe pero no es de un cobro de este negocio.
    expect(await otro.aviso(pago.id)).toBe(200);
    for (const ref of ["", "hola", randomUUID()]) expect(await x.aviso(mp.paga(ref, 10000).id)).toBe(200);
    expect(await x.aviso("5555")).toBe(200);
    expect(await x.aviso("1", { tipo: "topic_merchant_order_wh" })).toBe(200);
    expect(await x.aviso("abc")).toBe(200);
    expect([(await x.turno()).estado, (await x.cobro()).estado, (await otro.tareas()).length]).toEqual(["retenido", "pendiente", 0]);
  });

  it("si el pago no se aprobó todavía, el lugar sigue esperando", async () => {
    const x = await conSenas(); await x.retener();
    for (const status of ["pending", "in_process", "rejected", "cancelled", "authorized", "algo_nuevo"]) expect(await x.aviso(mp.paga((await x.cobro()).id, 10000, { status }).id)).toBe(200);
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["retenido", "pendiente"]);
    expect(await x.aviso(mp.paga((await x.cobro()).id, 10000).id)).toBe(200);
    expect((await x.turno()).estado).toBe("reservado");
  });

  it("si Mercado Pago no contesta, el aviso se rechaza para que vuelva a llegar", async () => {
    const x = await conSenas(); await x.retener();
    const pago = mp.paga((await x.cobro()).id, 10000);
    mp.responder = () => "corta";
    expect(await x.aviso(pago.id)).toBe(503);
    mp.responder = null;
    expect(await x.aviso(pago.id)).toBe(200);
    expect((await x.turno()).estado).toBe("reservado");
  });

  it("fuera de las 24 horas no se puede escribir: queda una tarea", async () => {
    const x = await conSenas(); await x.retener();
    await admin.query("update conversacion set ultimo_cliente_en = now() - interval '25 hours' where negocio_id = $1", [x.id]);
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id); await termino();
    expect(meta.mandados).toHaveLength(0);
    expect((await x.turno()).estado).toBe("reservado");
    expect(await x.tareas()).toEqual([expect.stringMatching(/Avisale a Ana Prueba .*24 horas/)]);
  });

  it("si el mensaje no sale, queda una tarea; que no quiera mensajes no cuenta", async () => {
    const x = await conSenas(); await x.retener();
    await admin.query("update contacto set acepta_mensajes = false where negocio_id = $1", [x.id]);
    meta.responder = (p) => (p.cuerpo?.type ? { estado: 400, datos: { error: { code: 131026 } } } : undefined);
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id); await termino();
    expect(meta.mandados).toHaveLength(1);
    expect(await x.tareas()).toEqual([expect.stringContaining("no salió")]);
  });

  it("pagó tarde y el lugar sigue libre: se confirma igual", async () => {
    const x = await conSenas(); await x.retener(); await x.vencer(); await ponerseAlDia();
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["cancelado", "vencido"]);
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id); await termino();
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["reservado", "pagado"]);
    expect(meta.mandados[0].text.body).toContain("quedó confirmado");
  });

  it.each(["otro turno", "un feriado"])("pagó tarde y el lugar lo ocupó %s: sigue una persona y al cliente se le dice la verdad", async (que) => {
    const x = await conSenas(), otra = (await x.abrir((c) => crearContacto(c, { nombre: "Bea" }))).id;
    await x.retener(); const b = await x.cobro(); await x.vencer(); await ponerseAlDia();
    if (que === "otro turno") await x.abrir((c) => reservar(c, { servicioId: x.servicioId, contactoId: otra, inicio: alas("10:30"), origen: "persona" }));
    else await x.abrir((c) => c.q("insert into bloqueo (negocio_id, inicio, fin) values ($1, $2, $3)", [x.id, alas("00:00"), alas("23:00")]));
    await x.aviso(mp.paga(b.id, 10000).id); await x.aviso(mp.pagos[0].id); await termino();
    expect((await admin.query("select estado from cobro where id = $1", [b.id])).rows[0].estado).toBe("pagado");
    expect((await admin.query("select t.estado from turno t join cobro b on b.turno_id = t.id where b.id = $1", [b.id])).rows[0].estado).toBe("cancelado");
    expect(meta.mandados.map((m) => m.text.body)).toEqual([expect.stringMatching(/Recibimos tu pago.*una persona del equipo/)]);
    expect(meta.mandados[0].text.body).not.toMatch(/confirmad|reservad/);
    expect(await x.charla()).toMatchObject({ atiende: "persona", motivo_persona: expect.stringContaining("ya no está libre") });
    expect(await x.tareas()).toEqual([expect.stringContaining("Ofrecele otro horario")]);
  });

  it("pagó algo que ya se había cancelado: no revive el turno", async () => {
    const x = await conSenas(), t = await x.retener();
    await x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado"));
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id);
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["cancelado", "pagado"]);
    expect(await x.tareas()).toEqual([expect.stringContaining("ya se había cancelado")]);
  });

  it.each([["menos plata", { transaction_amount: 9000 }, /Entró \$\s9\.000/], ["dólares", { currency_id: "USD" }, /USD/]])("con %s no confirma: lo mira una persona y el lugar no se suelta solo", async (_, otros, dice) => {
    const x = await conSenas(); await x.retener();
    const pago = mp.paga((await x.cobro()).id, 10000, otros);
    await x.aviso(pago.id); await x.aviso(pago.id); await termino();
    expect(await x.cobro()).toMatchObject({ estado: "pendiente", revisar: expect.stringMatching(dice) });
    expect(await x.turno()).toMatchObject({ estado: "retenido", vence_en: alas("10:00") });
    expect(await x.tareas()).toHaveLength(1);
    expect(await x.charla()).toMatchObject({ atiende: "persona" });
    expect(meta.mandados.map((m) => m.text.body)).toEqual([expect.not.stringMatching(/confirmad/)]);
    await x.vencer(); await ponerseAlDia();
    expect((await x.turno()).estado).toBe("retenido");
    // Una persona lo mira y lo da por cobrado: el mismo aviso no vuelve a pedir que lo revisen.
    await x.abrir(async (c) => cobrarAMano(c, (await x.turno()).id));
    await x.aviso(pago.id);
    expect([(await x.turno()).estado, (await x.cobro()).revisar, (await x.tareas()).length]).toEqual(["reservado", "", 1]);
  });

  it("con dos medios de pago espera a que esté todo", async () => {
    const x = await conSenas(); await x.retener();
    const { id } = await x.cobro(), a = mp.paga(id, 4000);
    await x.aviso(a.id);
    expect((await x.turno()).estado).toBe("retenido");
    await x.aviso(mp.paga(id, 6000).id); await x.aviso(a.id);
    expect(await x.turno()).toMatchObject({ estado: "reservado" });
    expect(await x.cobro()).toMatchObject({ estado: "pagado", revisar: "" });
  });

  it("si paga dos veces, avisa una vez", async () => {
    const x = await conSenas(); await x.retener();
    const { id } = await x.cobro();
    await x.aviso(mp.paga(id, 10000).id);
    const otro = mp.paga(id, 10000);
    await x.aviso(otro.id); await x.aviso(otro.id); await x.aviso(mp.pagos[0].id);
    expect(await x.tareas()).toEqual([expect.stringContaining("pagado dos veces")]);
    expect((await x.cobro()).revisar).toMatch(/20\.000/);
  });

  it("una devolución o un contracargo marcan el cobro y dejan una tarea, sin cancelar el turno", async () => {
    for (const [status, dice, tipo] of [["refunded", /Se devolvió la seña/, "payment"], ["charged_back", /El banco le sacó/, "topic_chargebacks_wh"]] as const) {
      const x = await conSenas(); await x.retener();
      const pago = mp.paga((await x.cobro()).id, 10000);
      await x.aviso(pago.id);
      Object.assign(pago, { status, ...(status === "refunded" && { transaction_amount_refunded: 10000 }) });
      const aviso = () => (tipo === "payment" ? x.aviso(pago.id) : x.aviso(pago.id, { tipo, dataId: "233000061680860000", cuerpo: { type: tipo, data: { id: 233000061680860000, payment_id: pago.id } } }));
      expect(await aviso()).toBe(200); await aviso();
      expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["reservado", "devuelto"]);
      expect(await x.tareas()).toEqual([expect.stringMatching(dice)]);
      // Un aviso viejo de cuando estaba aprobado no lo vuelve a dar por pagado.
      Object.assign(pago, { status: "approved", transaction_amount_refunded: 0 });
      await x.aviso(pago.id);
      expect((await x.cobro()).estado).toBe("devuelto");
    }
  });

  it("una devolución parcial o un reclamo quedan marcados", async () => {
    const x = await conSenas(); await x.retener();
    const pago = mp.paga((await x.cobro()).id, 10000);
    await x.aviso(pago.id);
    pago.status = "in_mediation"; await x.aviso(pago.id); await x.aviso(pago.id);
    expect((await x.cobro()).revisar).toContain("reclamo");
    Object.assign(pago, { status: "approved", transaction_amount_refunded: 4000 }); await x.aviso(pago.id);
    expect(await x.cobro()).toMatchObject({ estado: "pagado", revisar: expect.stringMatching(/6\.000/) });
    expect(await x.tareas()).toHaveLength(2);
    expect((await x.turno()).estado).toBe("reservado");
  });
});

describe("lo que hace una persona", () => {
  it("cobrada a mano confirma, y si además entra un pago avisa", async () => {
    const x = await conSenas(), t = await x.retener();
    expect(await x.abrir((c) => cobrarAMano(c, t.id))).toMatchObject({ estado: "reservado", vence_en: null, sena: { estado: "pagado", medio: "manual" } });
    await x.abrir((c) => cobrarAMano(c, t.id)); // dos toques
    await cerrarEnlace(x.id, t.id);
    expect(new Date(mp.preferencias[0].expiration_date_to).getTime()).toBeLessThanOrEqual(Date.now());
    const pago = mp.paga((await x.cobro()).id, 10000);
    await x.aviso(pago.id); await x.aviso(pago.id);
    expect(await x.cobro()).toMatchObject({ medio: "manual", revisar: expect.stringContaining("Mercado Pago") });
    expect(await x.tareas()).toHaveLength(1);
    await expect(x.abrir((c) => cobrarAMano(c, randomUUID()))).rejects.toMatchObject(codigo("no_esta"));
    await expect(x.abrir((c) => cobrarAMano(c, "x"))).rejects.toMatchObject(codigo("no_esta"));
  });

  it("a mano y el aviso a la vez: queda pagado una vez", async () => {
    for (let i = 0; i < 4; i++) {
      const x = await conSenas(), t = await x.retener(), pago = mp.paga((await x.cobro()).id, 10000);
      const r = await Promise.allSettled([x.abrir((c) => cobrarAMano(c, t.id)), x.aviso(pago.id), x.aviso(pago.id)]);
      expect(r.map((y) => y.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
      expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["reservado", "pagado"]);
    }
  });

  it("soltarlo anula la seña y libera el lugar; un vencido ya no se cobra a mano", async () => {
    const x = await conSenas(), t = await x.retener();
    await x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado"));
    expect(await x.cobro()).toMatchObject({ estado: "anulado" });
    await expect(x.abrir((c) => cobrarAMano(c, t.id))).rejects.toMatchObject(codigo("turno_cerrado"));
    expect(await x.abrir((c) => huecos(c, { servicioId: x.servicioId, desde: lunes, hasta: lunes }))).toHaveLength(7);
  });

  it("reprogramar conserva la seña, paga o por pagar", async () => {
    const x = await conSenas(), t = await x.retener(), vence = t.vence_en;
    const m = await x.abrir((c) => reprogramar(c, t.id, alas("12:00")));
    expect(m).toMatchObject({ estado: "retenido", vence_en: vence, sena: { enlace: t.sena!.enlace } });
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id);
    expect(await x.abrir((c) => reprogramar(c, t.id, alas("11:00")))).toMatchObject({ estado: "reservado", sena: { estado: "pagado" } });
    await x.abrir((c) => cambiarEstadoTurno(c, t.id, "cancelado"));
    expect((await x.cobro()).estado).toBe("pagado");
    const y = await conSenas(), v = await y.retener(); await y.vencer();
    await expect(y.abrir((c) => reprogramar(c, v.id, alas("12:00")))).rejects.toThrow("Se terminó el tiempo");
  });

  it("borrar a la persona anula lo pendiente, y un pago que entra después igual se avisa", async () => {
    const x = await conSenas(); await x.retener();
    const { id } = await x.cobro();
    await x.abrir((c) => borrarContacto(c, x.ana));
    expect(await x.aviso(mp.paga(id, 10000).id)).toBe(200);
    expect(await x.cobro()).toMatchObject({ estado: "pagado", contacto_id: null, turno_id: null });
    expect(await x.tareas()).toEqual([expect.stringContaining("un turno que ya no está")]);
  });
});

describe("deshacer lo que hizo el agente", () => {
  const conPedido = async () => {
    const x = await conSenas(), pedidoId = randomUUID();
    const t = await conSistema(x.id, (c) => registrar(c, { pedidoId, agente: "atencion", herramienta: "reservar_turno" }, async () => ({ valor: await reservarConSena(c, { servicioId: x.servicioId, contactoId: x.ana, inicio: alas("10:00"), origen: "atencion" }), resumen: "Guardó" })));
    await pedirEnlace(x.id, t.id);
    return { ...x, pedidoId };
  };
  it("si esperaba la seña, se va el turno y la seña queda anulada", async () => {
    const x = await conPedido(), { id } = await x.cobro();
    await x.abrir((c) => deshacerOExplicar(c, x.pedidoId));
    expect(await x.turno()).toBeUndefined();
    expect(await x.cobro()).toMatchObject({ estado: "anulado", turno_id: null });
    expect(await x.tareas()).toEqual([expect.stringContaining("Avisarle a Ana Prueba")]);
    await x.aviso(mp.paga(id, 10000).id); await termino();
    expect(await x.charla()).toMatchObject({ atiende: "persona" });
    expect(meta.mandados.at(-1).text.body).not.toMatch(/confirmad/);
  });
  it("si el agente interno soltó un lugar, al deshacer vuelve a esperar la seña y se puede pagar", async () => {
    const x = await conSenas(), t = await x.retener();
    const llamar = guion({ usa: [["ver_agenda", { desde: lunes, hasta: lunes }], ["cancelar_turno", { turno: t.id }]] }, "Listo.");
    const r = await atenderPedido({ usuarioId: x.usuario, negocioId: x.id, pedido: "cancelá el de Ana", llamar });
    expect(resultados(llamar.pedidos[1])[0].content).toMatch(/10\.000, sin pagar: el lugar se guarda hasta/);
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["cancelado", "anulado"]);
    await x.abrir((c) => deshacerOExplicar(c, r.pedidoId!));
    expect([(await x.turno()).estado, (await x.cobro()).estado]).toEqual(["retenido", "pendiente"]);
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id);
    expect((await x.turno()).estado).toBe("reservado");
    const otro = await atenderPedido({ usuarioId: x.usuario, negocioId: x.id, pedido: "cancelá el de Ana", llamar: guion({ usa: [["cancelar_turno", { turno: t.id }]] }, "Listo.") });
    expect(otro.hecho[0]).toMatch(/Ya había pagado la seña de \$\s10\.000: si corresponde, devolvela desde Mercado Pago/);
  });
  it("si ya está paga, no deja y explica qué hacer", async () => {
    const x = await conPedido();
    await x.aviso(mp.paga((await x.cobro()).id, 10000).id);
    await expect(x.abrir((c) => deshacerOExplicar(c, x.pedidoId))).rejects.toThrow(/Ana Prueba ya pagó la seña de \$\s10\.000.*cancelalo desde la Agenda.*Mercado Pago/);
    expect([(await x.turno()).estado, (await x.cobro()).turno_id]).toEqual(["reservado", (await x.turno()).id]);
  });
});

it("la agenda dice hasta cuándo espera, si venció y si hay que revisarlo", async () => {
  const x = await conSenas(); await x.retener();
  const ver = async () => {
    const v = await x.abrir(async (c) => armarVista({ dias: [lunes], zona: ZONA, recursos: await recursos(c), quien: "", turnos: await turnos(c, { desde: alas("00:00"), hasta: alas("23:00") }), telefonos: new Map(), horarios: [], bloqueos: [] }));
    return v.dias[0].filas.map((f) => (f.tipo === "turno" ? comoEsta(f.turno) : ""))[0];
  };
  expect(await ver()).toMatch(/^Espera la seña hasta .*\d\d:\d\d$/);
  await x.vencer(); expect(await ver()).toBe("Venció la espera de la seña");
  await x.aviso(mp.paga((await x.cobro()).id, 500).id); expect(await ver()).toBe("Revisar la seña");
  await x.abrir(async (c) => cobrarAMano(c, (await x.turno()).id)); expect(await ver()).toBe("Reservado");
});

it("nada de esto se ve desde otro negocio", async () => {
  const a = await conSenas(), b = await conSenas(), t = await a.retener();
  await b.abrir(async (c) => {
    expect(await c.q("select 1 from cobro")).toHaveLength(0);
    expect(await c.q("select 1 from cuenta_cobro where negocio_id = $1", [a.id])).toHaveLength(0);
    expect(await c.q("update cobro set estado = 'anulado' where turno_id = $1 returning 1", [t.id])).toHaveLength(0);
  });
  await expect(b.abrir((c) => cobrarAMano(c, t.id))).rejects.toMatchObject(codigo("no_esta"));
  await expect(b.abrir((c) => reservarConSena(c, { servicioId: a.servicioId, contactoId: b.ana, inicio: alas("10:00"), origen: "persona" }))).rejects.toThrow();
  await expect(b.abrir((c) => reservarConSena(c, { servicioId: b.servicioId, contactoId: a.ana, inicio: alas("10:00"), origen: "persona" }))).rejects.toMatchObject(codigo("no_esta"));
});
