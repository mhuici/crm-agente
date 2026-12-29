import { beforeEach, describe, expect, it } from "vitest";
import { conNegocio } from "@/lib/base";
import { cambiarEstadoTurno, reservar, servicios } from "@/lib/dominio/agenda";
import { borrarContacto, crearContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, invitar } from "@/lib/dominio/negocios";
import { paraMandar, resumen, type Resumen } from "@/lib/dominio/resumen";
import { deLocal, ZONA } from "@/lib/fechas";
import { admin, negocio, persona } from "./base";

// Una semana fija de invierno, con todo el año anterior y siguiente libres: nada depende del día en que se corre.
const LUNES = "2026-08-10", AHORA = deLocal("2026-08-19T12:00");
const a = (dia: number, hora: string) => deLocal(`2026-08-${String(dia).padStart(2, "0")}T${hora}`);
let n = 0;

/** Un negocio que atiende de lunes a viernes de 10 a 19, abierto y con historia desde julio. */
async function armar(o: { horarios?: boolean } = {}) {
  const x = await negocio();
  await admin.query("update migracion set aplicada_en = '2026-07-01' where nombre = '100_segunda_etapa.sql'");
  await admin.query("update negocio set creado_en = '2026-07-01', agente_activo = true where id = $1", [x.id]);
  const [{ id: recurso }] = (await admin.query("select id from recurso where negocio_id = $1", [x.id])).rows;
  if (o.horarios !== false) await admin.query("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, $2, d, '10:00', '19:00' from generate_series(1, 5) d", [x.id, recurso]);
  const [{ id: servicio }] = (await admin.query("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000) returning id", [x.id])).rows;
  const contacto = async (nombre = `Persona ${++n}`) => {
    const { id } = await x.abrir((c) => crearContacto(c, { nombre }));
    return { id, conv: (await admin.query("insert into conversacion (negocio_id, contacto_id) values ($1, $2) returning id", [x.id, id])).rows[0].id as string };
  };
  const mensaje = (conv: string, autor: string, cuando: Date, m: { tipo?: string; estado?: string } = {}) =>
    admin.query("insert into mensaje (negocio_id, conversacion_id, autor, texto, tipo, estado, creado_en) values ($1, $2, $3, 'hola', $4, $5, $6)", [x.id, conv, autor, m.tipo ?? "texto", m.estado ?? (autor === "cliente" ? "recibido" : "enviado"), cuando]);
  const freno = (contactoId: string, en: Date) => admin.query("insert into evento (negocio_id, contacto_id, tipo, actor, en) values ($1, $2, 'freno', 'sistema', $3)", [x.id, contactoId, en]);
  const turno = async (contactoId: string, inicio: Date, t: { estado?: string; origen?: string; creado?: Date; servicio?: string | null; vence?: Date } = {}) =>
    (await admin.query("insert into turno (negocio_id, recurso_id, contacto_id, servicio_id, titulo, inicio, fin, estado, origen, creado_en, vence_en) values ($1, $2, $3, $4, 'Limpieza', $5, $5::timestamptz + interval '1 hour', $6, $7, $8, $9) returning id",
      [x.id, recurso, contactoId, t.servicio === undefined ? servicio : t.servicio, inicio, t.estado ?? "reservado", t.origen ?? "persona", t.creado ?? inicio, t.vence ?? null])).rows[0].id as string;
  return { ...x, recurso, servicio, contacto, mensaje, freno, turno, ver: (lunes = LUNES, ahora = AHORA) => x.abrir((c) => resumen(c, lunes, ZONA, ahora)) };
}
let x: Awaited<ReturnType<typeof armar>>;
beforeEach(async () => { x = await armar(); });

describe("sin datos no hay ceros", () => {
  it("un negocio nuevo no muestra ningún número", async () => {
    const r = await x.ver();
    expect(r.semana).toEqual({ nuevas: null, fuera: null, charlas: null, reservas: null, agenda: null, senas: null });
    expect(r.tiene).toEqual({ whatsapp: false, horarios: true, servicios: true, agente: true, cobros: false });
    expect(paraMandar(r, "X", "s")).toBeNull();
  });

  it("antes de que empezara a haber datos es null; después, un cero es un cero", async () => {
    const k = await x.contacto();
    await x.mensaje(k.conv, "cliente", a(12, "11:00"));
    expect((await x.ver("2026-08-03")).semana.nuevas).toBeNull();
    const r = await x.ver();
    expect(r.semana.nuevas).toBe(1);
    expect(r.anterior.nuevas).toBeNull(); // no hay con qué comparar
    // La semana siguiente tampoco se compara: la anterior se contó a medias, desde el miércoles.
    expect(await x.ver("2026-08-17")).toMatchObject({ semana: { nuevas: 0 }, anterior: { nuevas: null } });
    expect(await x.ver("2026-08-24", a(31, "12:00"))).toMatchObject({ semana: { nuevas: 0 }, anterior: { nuevas: 0 } });
  });

  it("lo que hizo el agente antes de que se anotara la historia no se cuenta", async () => {
    await admin.query("update migracion set aplicada_en = $1 where nombre = '100_segunda_etapa.sql'", [a(12, "00:00")]);
    const k = await x.contacto(), z = await x.contacto();
    await x.mensaje(k.conv, "agente", a(10, "22:00")); // pudo ser un "te contesta una persona": no hay cómo saberlo
    await x.mensaje(z.conv, "agente", a(13, "22:00"));
    expect((await x.ver()).semana).toMatchObject({ fuera: 1, charlas: { solas: 1, conAyuda: 0 } });
    expect((await x.ver("2026-08-03")).semana).toMatchObject({ fuera: null, charlas: null });
  });
});

describe("mensajes", () => {
  it("una persona es nueva una sola vez, y una reacción no es escribir", async () => {
    const vieja = await x.contacto(), nueva = await x.contacto(), reacciona = await x.contacto(), muda = await x.contacto();
    await x.mensaje(vieja.conv, "cliente", a(3, "00:00")); await x.mensaje(vieja.conv, "cliente", a(11, "11:00"));
    await x.mensaje(nueva.conv, "cliente", a(11, "11:00")); await x.mensaje(nueva.conv, "cliente", a(12, "11:00"));
    await x.mensaje(reacciona.conv, "cliente", a(11, "11:00"), { tipo: "reaccion" });
    await x.mensaje(muda.conv, "persona", a(11, "11:00")); // le escribió el negocio
    const r = await x.ver();
    expect([r.anterior.nuevas, r.semana.nuevas]).toEqual([1, 1]);
  });

  it("la semana va de lunes a domingo en la hora del negocio", async () => {
    const justo = await x.contacto(), domingo = await x.contacto(), lunes = await x.contacto(), despues = await x.contacto();
    await x.mensaje(justo.conv, "cliente", a(9, "23:59")); await x.mensaje(lunes.conv, "cliente", a(10, "00:00"));
    await x.mensaje(domingo.conv, "cliente", a(16, "23:59")); await x.mensaje(despues.conv, "cliente", a(17, "00:00"));
    expect((await x.ver()).semana.nuevas).toBe(2);
    const madrid = await x.abrir((c) => resumen(c, LUNES, "Europe/Madrid", AHORA));
    expect(madrid.semana.nuevas).toBe(2); // corrida cinco horas: entra el del domingo 9 y sale el del 16
  });

  it("fuera de horario: cuenta charlas y no mensajes, y mira la agenda", async () => {
    const k = await x.contacto(), z = await x.contacto(), w = await x.contacto();
    for (const h of ["18:59", "19:00", "19:05", "23:50"]) await x.mensaje(k.conv, "agente", a(11, h)); // una consulta que empezó al cerrar
    await x.mensaje(k.conv, "agente", a(12, "00:10")); // la misma, pasada la medianoche
    await x.mensaje(k.conv, "agente", a(12, "10:00")); // abierto
    await x.mensaje(k.conv, "agente", a(13, "21:00")); // otra
    await x.mensaje(z.conv, "agente", a(15, "12:00")); // sábado: no atienden
    await x.mensaje(z.conv, "agente", a(12, "22:00"), { estado: "fallido" }); // no salió
    await x.mensaje(z.conv, "agente", a(13, "22:00"), { estado: "pendiente" }); // no se sabe
    await x.mensaje(w.conv, "sistema", a(13, "22:00")); await x.mensaje(w.conv, "persona", a(13, "22:01"));
    expect((await x.ver()).semana.fuera).toBe(3);
  });

  it("avisar que sigue una persona no es contestar", async () => {
    const k = await x.contacto(), z = await x.contacto();
    await x.freno(k.id, a(11, "22:00")); await x.mensaje(k.conv, "agente", new Date(+a(11, "22:00") + 900));
    await x.mensaje(z.conv, "agente", a(11, "22:00")); await x.freno(z.id, a(11, "22:03")); // contestó y recién después hizo falta alguien
    expect((await x.ver()).semana).toMatchObject({ fuera: 1, charlas: { solas: 0, conAyuda: 2 } });
  });

  it("un feriado cuenta como cerrado; las vacaciones de una sola persona no, si atiende otra", async () => {
    const k = await x.contacto(), otra = (await admin.query("insert into recurso (negocio_id, nombre) values ($1, 'Sala 2') returning id", [x.id])).rows[0].id;
    await admin.query("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, 2, '10:00', '19:00')", [x.id, otra]);
    await x.mensaje(k.conv, "agente", a(11, "12:00"));
    expect((await x.ver()).semana.fuera).toBe(0);
    await admin.query("insert into bloqueo (negocio_id, recurso_id, inicio, fin) values ($1, $2, $3, $4)", [x.id, x.recurso, a(11, "00:00"), a(12, "00:00")]);
    expect((await x.ver()).semana.fuera).toBe(0);
    await admin.query("insert into bloqueo (negocio_id, inicio, fin) values ($1, $2, $3)", [x.id, a(11, "00:00"), a(12, "00:00")]);
    expect((await x.ver()).semana.fuera).toBe(1);
  });

  it("sin horarios cargados no inventa qué es fuera de horario", async () => {
    x = await armar({ horarios: false });
    const k = await x.contacto(); await x.mensaje(k.conv, "agente", a(11, "03:00"));
    expect(await x.ver()).toMatchObject({ semana: { fuera: null, charlas: { solas: 1 } }, tiene: { horarios: false } });
  });

  it("una charla la llevó sola si nadie del equipo escribió ni el agente frenó en esa semana", async () => {
    const sola = await x.contacto(), escribio = await x.contacto(), freno = await x.contacto(), antes = await x.contacto(), sinAgente = await x.contacto();
    for (const k of [sola, escribio, freno, antes]) await x.mensaje(k.conv, "agente", a(12, "12:00"));
    await x.mensaje(escribio.conv, "persona", a(13, "12:00")); await x.freno(freno.id, a(13, "12:00"));
    await x.freno(antes.id, a(5, "12:00")); await x.mensaje(antes.conv, "persona", a(5, "13:00")); // la semana anterior
    await x.mensaje(sinAgente.conv, "persona", a(12, "12:00"));
    expect((await x.ver()).semana.charlas).toEqual({ solas: 2, conAyuda: 2 });
  });
});

describe("turnos y señas", () => {
  it("los del agente cuentan por cuándo los sacó, con lo que valían, y sin los que no quedaron", async () => {
    const k = await x.contacto(), creado = a(12, "12:00"), sinPrecio = (await admin.query("insert into servicio (negocio_id, nombre, duracion_min) values ($1, 'Otro', 30) returning id", [x.id])).rows[0].id;
    await x.mensaje(k.conv, "agente", deLocal("2026-07-30T12:00"));
    await x.turno(k.id, a(25, "10:00"), { origen: "atencion", creado });
    await x.turno(k.id, a(25, "11:00"), { origen: "atencion", creado, estado: "cancelado" });
    await x.turno(k.id, a(25, "12:00"), { origen: "atencion", creado, estado: "retenido", vence: a(12, "13:00") });
    await x.turno(k.id, a(25, "13:00"), { origen: "atencion", creado, servicio: sinPrecio });
    await x.turno(k.id, a(25, "14:00"), { origen: "interno", creado });
    await x.turno(k.id, a(12, "15:00"), { origen: "atencion", creado: a(4, "12:00") });
    const r = await x.ver();
    expect(r.semana.reservas).toEqual({ n: 2, plata: 38000, sinPrecio: 1, cancelados: 1, esperanSena: 1 });
    expect(r.anterior.reservas).toMatchObject({ n: 1, plata: 38000 });
  });

  it("subir un precio no cambia las semanas que ya pasaron, y ponerlo después sí las completa", async () => {
    const k = await x.contacto(), conPrecio = x.servicio, sin = (await admin.query("insert into servicio (negocio_id, nombre, duracion_min) values ($1, 'Otro', 30) returning id", [x.id])).rows[0].id;
    await x.turno(k.id, a(12, "10:00"), { estado: "cumplido", servicio: conPrecio }); await x.turno(k.id, a(12, "12:00"), { estado: "cumplido", servicio: sin });
    expect((await x.ver()).semana.agenda!.vinieron).toEqual({ n: 2, plata: 38000, sinPrecio: 1 });
    await admin.query("update servicio set precio = 50000 where negocio_id = $1", [x.id]);
    expect((await x.ver()).semana.agenda!.vinieron).toEqual({ n: 2, plata: 88000, sinPrecio: 0 });
  });

  it("reservar de verdad guarda el precio del momento", async () => {
    const k = await x.contacto(), inicio = new Date(Math.ceil(Date.now() / 36e5) * 36e5 + 48 * 36e5);
    const [t] = await x.abrir(async (c) => { const t = await reservar(c, { servicioId: (await servicios(c))[0].id, contactoId: k.id, inicio, origen: "persona", aunqueNoEsteLibre: true }); await cambiarEstadoTurno(c, t.id, "cancelado"); return c.q("select precio from turno where id = $1", [t.id]); });
    expect(t.precio).toBe(38000);
  });

  it("vinieron, faltaron y los que nadie marcó van por el día del turno", async () => {
    const k = await x.contacto();
    await x.turno(k.id, a(10, "10:00"), { estado: "cumplido", creado: a(1, "10:00") }); await x.turno(k.id, a(16, "10:00"), { estado: "ausente" });
    await x.turno(k.id, a(14, "10:00")); await x.turno(k.id, a(14, "12:00"), { estado: "cancelado" }); await x.turno(k.id, a(17, "10:00"), { estado: "cumplido" });
    expect((await x.ver()).semana.agenda).toEqual({ vinieron: { n: 1, plata: 38000, sinPrecio: 0 }, faltaron: { n: 1, plata: 38000, sinPrecio: 0 }, sinMarcar: 1 });
  });

  it("una seña cuenta el día que se pagó, y la devuelta no", async () => {
    const cobro = (monto: number, estado: string, pagado: Date | null) => admin.query("insert into cobro (negocio_id, monto, estado, pagado_en, creado_en) values ($1, $2, $3, $4, $5)", [x.id, monto, estado, pagado, a(2, "10:00")]);
    await cobro(5000, "pagado", a(12, "10:00")); await cobro(7000, "pagado", a(5, "10:00")); await cobro(9000, "devuelto", a(12, "10:00")); await cobro(11000, "pendiente", null);
    expect(await x.ver()).toMatchObject({ semana: { senas: { n: 1, plata: 5000 } }, anterior: { senas: { n: 1, plata: 7000 } } });
  });
});

describe("la semana en curso", () => {
  it("se compara con la anterior hasta la misma altura", async () => {
    const [w, k, z, y] = [await x.contacto(), await x.contacto(), await x.contacto(), await x.contacto()];
    await x.mensaje(w.conv, "cliente", a(3, "11:00"));
    await x.mensaje(k.conv, "cliente", a(12, "11:59")); await x.mensaje(z.conv, "cliente", a(12, "12:01")); await x.mensaje(y.conv, "cliente", a(18, "10:00"));
    const r = await x.ver("2026-08-17");
    expect(r).toMatchObject({ enCurso: true, semana: { nuevas: 1 }, anterior: { nuevas: 1 } });
    expect((await x.ver()).enCurso).toBe(false);
  });

  it("esperando es lo de ahora: lo que frenó y lo que el agente apagado no va a contestar", async () => {
    const [f, s, t] = [await x.contacto(), await x.contacto(), await x.contacto()];
    await admin.query("update conversacion set atiende = 'persona', motivo_persona = 'Pidió una persona' where id = $1", [f.conv]);
    await admin.query("update conversacion set sin_leer = 2 where id = $1", [s.conv]);
    await admin.query("update conversacion set atiende = 'persona' where id = $1", [t.conv]); // la lleva alguien y no hay nada sin leer
    expect((await x.ver()).esperando).toBe(1);
    await admin.query("update negocio set agente_activo = false where id = $1", [x.id]);
    expect((await x.ver()).esperando).toBe(2);
  });
});

describe("quién ve qué", () => {
  const conTodo = async () => {
    const k = await x.contacto();
    await x.mensaje(k.conv, "agente", a(12, "22:00")); await x.turno(k.id, a(12, "10:00"), { estado: "cumplido", origen: "atencion", creado: a(11, "10:00") });
    await admin.query("insert into cobro (negocio_id, monto, estado, pagado_en, creado_en) values ($1, 12345, 'pagado', $2, $2)", [x.id, a(12, "10:00")]);
    return k;
  };
  const como = async (rol: "duenio" | "equipo") => { const p = await persona(); await aceptarInvitacion(p, await x.abrir((c) => invitar(c, rol))); return conNegocio(p, x.id, (c) => resumen(c, LUNES, ZONA, AHORA)); };

  it("al equipo no le llega nada de plata, ni escondido", async () => {
    await conTodo();
    const r = await como("equipo");
    expect(r.semana).toMatchObject({ senas: null, reservas: { n: 1, plata: null }, agenda: { vinieron: { n: 1, plata: null } } });
    expect(JSON.stringify(r)).not.toMatch(/38000|12345/);
    expect((await como("duenio")).semana).toMatchObject({ senas: { plata: 12345 }, reservas: { plata: 38000 } });
  });

  it("no suma nada de otro negocio, aunque sea de la misma persona", async () => {
    await conTodo();
    const b = await negocio("estetica", x.usuario);
    await admin.query("update negocio set creado_en = '2026-07-01' where id = $1", [b.id]);
    expect((await b.abrir((c) => resumen(c, LUNES, ZONA, AHORA))).semana).toEqual({ nuevas: null, fuera: null, charlas: null, reservas: null, agenda: null, senas: null });
  });

  it("si se borra a la persona, sus datos salen de la cuenta y no se rompe nada", async () => {
    const k = await conTodo();
    await x.abrir((c) => borrarContacto(c, k.id));
    expect((await x.ver()).semana).toMatchObject({ reservas: null, agenda: null, senas: { n: 1 } });
  });
});

describe("el texto para mandar", () => {
  const base: Resumen = {
    enCurso: false, esperando: 3, desde: { nuevas: null, fuera: null, charlas: null, reservas: null, agenda: null, senas: null }, tiene: { whatsapp: true, horarios: true, servicios: true, agente: true, cobros: true }, anterior: {} as never,
    semana: { nuevas: 25, fuera: 18, charlas: { solas: 1, conAyuda: 0 }, reservas: { n: 12, plata: 456000, sinPrecio: 2, cancelados: 1, esperanSena: 0 }, agenda: { vinieron: { n: 0, plata: 0, sinPrecio: 0 }, faltaron: { n: 1, plata: 38000, sinPrecio: 0 }, sinMarcar: 0 }, senas: { n: 1, plata: 5000 } },
  };
  it("va de lo más importante a lo menos, sin ceros", () => {
    const t = paraMandar(base, "Estética Sol", "10 de agosto al 16 de agosto")!.replaceAll("\u00a0", " ");
    expect(t).toBe(`*Estética Sol*, semana del 10 de agosto al 16 de agosto

El agente reservó 12 turnos, por $ 456.000 (2 sin precio cargado).
Se cobró 1 seña: $ 5.000.
Con el negocio cerrado, el agente contestó 18 consultas.
Escribieron 25 personas nuevas.
El agente llevó 1 charla sin que hiciera falta una persona.
Faltaron a 1 turno, por $ 38.000.`);
  });
  it("lo que espera ahora se dice solo en la semana en curso", () => {
    expect(paraMandar(base, "X", "s")).not.toContain("esperando");
    expect(paraMandar({ ...base, enCurso: true }, "X", "s")).toMatch(/\(hasta hoy\)[\s\S]*Ahora hay 3 charlas esperando que alguien las conteste\.$/);
  });
  it("si lo único que hay son charlas esperando, no hay nada para mandar", () => {
    expect(paraMandar({ ...base, enCurso: true, semana: { nuevas: 0, fuera: null, charlas: null, reservas: null, agenda: null, senas: null } }, "X", "s")).toBeNull();
  });
});
