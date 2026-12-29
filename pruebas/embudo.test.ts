import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conNegocio, conSistema } from "@/lib/base";
import { filaVacia, hacerCsv, leerCsv, leerTexto } from "@/lib/csv";
import { deshacer, registrar } from "@/lib/dominio/acciones";
import { crearTarea, marcarTarea } from "@/lib/dominio/agenda";
import {
  anotar, borrarCampo, borrarContacto, borrarEtapa, buscarContactos, cambiarCampo, cambiarContacto, campos, correrEtapa, crearCampo, crearContacto, crearEtapa, etapas, importarContactos,
  leerMonto, moverContacto, notas, paginaContactos, tablero, verContacto, type FilaImportada,
} from "@/lib/dominio/contactos";
import { borrarSeguimiento, guardarSeguimiento, seguimientos } from "@/lib/dominio/seguimientos";
import { admin, negocio } from "./base";

const DIA = 864e5;
const nombres = (ks: { nombre: string }[]) => ks.map((k) => k.nombre);

describe("montos", () => {
  it.each([
    ["38000", 38000], ["$ 38.000", 38000], ["38.000,50", 38000.5], ["38,000.50", 38000.5], ["1.500.000", 1500000], ["38,5", 38.5], ["38.50", 38.5], ["ARS 1.200", 1200], ["$38.000.-", 38000], ["0", 0], ["  ", null], ["", null],
  ])("%s", (a, b) => expect(leerMonto(a)).toBe(b));
  it.each(["a convenir", "USD 100", "-5", "1.50.000", "38.000.50", "1e9", "9999999999999", "38 y pico"])("no adivina con %s", (a) => expect(leerMonto(a)).toBeNaN());
});

describe("csv", () => {
  it("lee comas, punto y coma y tabulaciones", () => {
    for (const s of [",", ";", "\t"]) expect(leerCsv(`a${s}b\r\n1${s}2\r\n`)).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("una coma dentro de comillas no confunde el separador", () => expect(leerCsv('"Pérez, Ana, Bea";tel\n"x";1')).toEqual([["Pérez, Ana, Bea", "tel"], ["x", "1"]]));
  it("respeta comillas dobles, saltos adentro de una celda y filas vacías", () => {
    expect(leerCsv('nombre,nota\n"Ana ""la Colo"" Paz","dos\nrenglones"\n\nJuan "Tito" Sosa,')).toEqual([["nombre", "nota"], ['Ana "la Colo" Paz', "dos\nrenglones"], [""], ['Juan "Tito" Sosa', ""]]);
    expect(filaVacia(leerCsv(",,\n")[0])).toBe(true);
  });
  it("avisa en qué fila quedó una comilla abierta", () => expect(() => leerCsv('a,b\n"x,1\ny,2')).toThrow("fila 2"));
  it("entiende UTF-8, con y sin marca, Windows-1252 y UTF-16", () => {
    const t = "Peña;Güemes";
    expect(leerCsv(leerTexto(new TextEncoder().encode("\uFEFF" + t)))).toEqual([["Peña", "Güemes"]]);
    expect(leerCsv(leerTexto(new TextEncoder().encode(t)))).toEqual([["Peña", "Güemes"]]);
    expect(leerCsv(leerTexto(new Uint8Array(Buffer.from(t, "latin1"))))).toEqual([["Peña", "Güemes"]]);
    expect(leerCsv(leerTexto(new Uint8Array([0xff, 0xfe, ...Buffer.from(t, "utf16le")])))).toEqual([["Peña", "Güemes"]]);
    // Los acentos separados de su letra, como los guarda una Mac.
    expect(leerTexto(new TextEncoder().encode("Pen\u0303a"))).toBe("Peña");
  });
  it("rechaza un Excel con una explicación", () => expect(() => leerTexto(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow("Guardar como"));
  it("lo que exporta no se ejecuta como fórmula y se vuelve a leer igual", () => {
    const malos = ['=HYPERLINK("http://malo.test";"x")', "+1+1", "-2", "@SUM(A1)", "\t=1", " =1"];
    const t = hacerCsv([...malos.map((m) => [m, "x"]), [38000.5, "x"], ['con ; y "comillas"\ny salto', "x"], [null, "x"]]);
    for (const l of t.slice(1).split("\r\n").slice(0, 6)) expect(l.replace(/^"/, "")).toMatch(/^'/);
    const v = leerCsv(t).map((f) => f[0]);
    expect(v.slice(0, 4)).toEqual(malos.slice(0, 4));
    expect(v.slice(6)).toEqual(["38000,5", 'con ; y "comillas"\ny salto', ""]);
  });
});

describe("tablero", () => {
  it("trae 50 por etapa, más si se pide, y los totales son de toda la etapa", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [e, otra] = await etapas(c);
      await c.q("insert into contacto (negocio_id, nombre, valor, etapa_id) select $1, 'Persona ' || i, 100, $2 from generate_series(1, 120) i", [a.id, e.id]);
      const [x, y] = await tablero(c);
      expect([x.tarjetas.length, x.cantidad, x.suma, y.tarjetas.length, y.suma]).toEqual([50, 120, 12000, 0, 0]);
      expect((await tablero(c, { ver: { [e.id]: 100 } }))[0].tarjetas).toHaveLength(100);
      const raro = await tablero(c, { ver: { [e.id]: -5, "x'; drop table contacto": 100, [otra.id]: NaN } });
      expect(raro[0].tarjetas).toHaveLength(50);
      const [b] = await tablero(c, { texto: "persona 11" });
      expect([b.cantidad, b.suma, b.cantidad_total, b.suma_total]).toEqual([11, 1100, 120, 12000]);
    });
  });
  it("muestra lo próximo: la tarea vencida antes que el turno, y no lo ya hecho ni lo pasado", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const k = await crearContacto(c, { nombre: "Ana" });
      const tarjeta = async () => (await tablero(c))[0].tarjetas[0];
      expect(await tarjeta()).toMatchObject({ dias: 0, proximo_tipo: null, proximo_en: null });
      const [r] = await c.q<{ id: string }>("select id from recurso");
      const turno = (titulo: string, h: number, estado = "reservado") => c.q("insert into turno (negocio_id, recurso_id, contacto_id, titulo, inicio, fin, estado) values ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz + interval '1 hour', $6)", [a.id, r.id, k.id, titulo, new Date(Date.now() + h * 36e5), estado]);
      await turno("Pasado", -48); await turno("Cancelado", 2, "cancelado"); await turno("Limpieza", 24);
      expect(await tarjeta()).toMatchObject({ proximo_tipo: "turno", proximo_texto: "Limpieza" });
      const t = await crearTarea(c, { texto: "Llamar", vence: new Date(Date.now() - DIA), contactoId: k.id, origen: "persona" });
      expect(await tarjeta()).toMatchObject({ proximo_tipo: "tarea", proximo_texto: "Llamar" });
      await marcarTarea(c, t, true);
      expect(await tarjeta()).toMatchObject({ proximo_texto: "Limpieza" });
    });
  });
  it("cuenta los días de calendario en la zona del negocio", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const k = await crearContacto(c, { nombre: "Ana" });
      await c.q("update contacto set etapa_desde = ((date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') - interval '1 minute') at time zone 'America/Argentina/Buenos_Aires') where id = $1", [k.id]);
      expect((await tablero(c))[0].tarjetas[0].dias).toBe(1);
    });
  });
  it("mover dos veces a la vez no pierde lo que cambió la otra persona", async () => {
    const a = await negocio();
    const k = await a.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    const [, visita] = await a.abrir(etapas);
    await Promise.all([a.abrir((c) => moverContacto(c, k.id, visita.id)), a.abrir((c) => cambiarContacto(c, k.id, { telefono: "11 5555-1234" })), a.abrir((c) => cambiarContacto(c, k.id, { valor: 500 }))]);
    expect(await a.abrir((c) => verContacto(c, k.id))).toMatchObject({ etapa_id: visita.id, telefono: "5491155551234", valor: 500 });
  });
  it("no se mueve a una etapa de otro negocio, ni a una que no existe, ni un contacto ajeno", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    const k = await a.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    const [ajena] = await b.abrir(etapas);
    for (const e of [ajena.id, randomUUID(), "cualquiera"]) await expect(a.abrir((c) => moverContacto(c, k.id, e)), e).rejects.toMatchObject({ codigo: "no_esta" });
    await expect(b.abrir((c) => moverContacto(c, k.id, ajena.id))).rejects.toMatchObject({ codigo: "no_esta" });
    await expect(a.abrir((c) => moverContacto(c, "no-es-id", k.etapa_id))).rejects.toMatchObject({ codigo: "no_esta" });
    expect((await b.abrir((c) => tablero(c))).flatMap((e) => e.tarjetas)).toEqual([]);
  });
});

describe("buscar y paginar", () => {
  it("encuentra sin acentos ni mayúsculas, por teléfono escrito de cualquier forma y por correo", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      await crearContacto(c, { nombre: "Ángela Gómez Ñandú", telefono: "11 5555-1234", correo: "Angela@ejemplo.test" });
      await crearContacto(c, { nombre: "Otra persona" });
      for (const t of ["angela", "ÁNGELA", "gomez", "Gómez", "nandu", "ÑANDÚ", "11 5555", "011 15 5555-1234", "+54 9 11 5555-1234", "angela@EJEMPLO"]) expect(nombres(await buscarContactos(c, { texto: t })), t).toEqual(["Ángela Gómez Ñandú"]);
      for (const t of ["%", "_", "\\", "'", "Depto 5555", "\0x"]) expect(await buscarContactos(c, { texto: t }), t).toEqual([]);
    });
  });
  it("ordena alfabéticamente con acentos y no se pasa de página", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      for (const n of ["Zoe", "Álvaro", "beto", "Ana"]) await crearContacto(c, { nombre: n });
      expect(nombres((await paginaContactos(c)).filas)).toEqual(["Álvaro", "Ana", "beto", "Zoe"]);
      await c.q("insert into contacto (negocio_id, nombre, etapa_id) select $1, 'Persona ' || i, (select id from etapa order by orden limit 1) from generate_series(1, 100) i", [a.id]);
      expect(await paginaContactos(c, { pagina: 99 })).toMatchObject({ total: 104, pagina: 3, paginas: 3 });
      for (const p of [-1, 0, NaN, 1.7]) expect((await paginaContactos(c, { pagina: p })).pagina).toBe(1);
      expect(await paginaContactos(c, { texto: "nadie" })).toEqual({ filas: [], total: 0, pagina: 1, paginas: 1 });
    });
  });
});

describe("importar", () => {
  const filas = (xs: Omit<FilaImportada, "fila">[]) => xs.map((x, i) => ({ fila: i + 2, ...x }));
  it("separa los que entran, los repetidos y los que tienen problemas, y guarda lo mismo que mostró", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      await crearContacto(c, { nombre: "Ya cargada", telefono: "11 5555-0000" });
      const [t] = await campos(c);
      const fs = filas([
        { nombre: "Ana", telefono: "11 5555-1234", valor: "$ 38.000", correo: "ana@ejemplo.test", etapa: "TURNO reservado", nota: "Viene de Instagram", datos: { [t.id]: "Facial", [randomUUID()]: "x" } },
        { nombre: "Otra Ana", telefono: "+54 9 11 5555-1234" }, { nombre: "Repetida", telefono: "1155550000" },
        { nombre: "Sin teléfono", telefono: "-", correo: "s/d" }, { nombre: "", telefono: "11 5555-9999" }, { nombre: "Corto", telefono: "5555-1234" },
        { nombre: "Excel", telefono: "5,49116E+12" }, { nombre: "Mal correo", correo: "no tiene" }, { nombre: "Mal valor", valor: "a convenir" }, { nombre: "Mal etapa", etapa: "Inventada" }, { nombre: "No molestar", acepta: "No" },
      ]);
      const antes = await importarContactos(c, fs);
      expect((await paginaContactos(c)).total).toBe(1);
      expect(antes).toMatchObject({ entran: 3, sinTelefono: 2 });
      expect(antes.muestra[0]).toEqual({ nombre: "Ana", telefono: "+54 9 11 5555-1234", correo: "ana@ejemplo.test", valor: 38000, etapa: "Turno reservado" });
      expect(antes.repetidos.map((r) => [r.fila, r.motivo])).toEqual([[3, "Mismo teléfono que la fila 2."], [4, "Mismo teléfono que Ya cargada, que ya está cargado."]]);
      expect(antes.problemas.map((p) => p.fila)).toEqual([6, 7, 8, 9, 10, 11]);
      expect(antes.problemas[2].motivo).toContain("como texto");
      expect(await importarContactos(c, fs, { guardar: true })).toEqual(antes);
      const [ana] = await buscarContactos(c, { texto: "Ana" }), [nm] = await buscarContactos(c, { texto: "molestar" });
      expect(ana).toMatchObject({ telefono: "5491155551234", valor: 38000, datos: { [t.id]: "Facial" }, etapa_id: (await etapas(c))[1].id });
      expect((await notas(c, ana.id))[0]).toMatchObject({ texto: "Viene de Instagram", autor: "persona" });
      expect(nm.acepta_mensajes).toBe(false);
      expect(await importarContactos(c, fs.slice(0, 1), { guardar: true })).toMatchObject({ entran: 0 });
      expect(await notas(c, ana.id)).toHaveLength(1);
    });
  });
  it("aguanta 2.000 filas y rechaza 2.001", async () => {
    const a = await negocio();
    const fs = filas(Array.from({ length: 2001 }, (_, i) => ({ nombre: `Persona ${i}`, telefono: `11 5${String(i).padStart(7, "0")}` })));
    await expect(a.abrir((c) => importarContactos(c, fs, { guardar: true }))).rejects.toMatchObject({ codigo: "dato_invalido" });
    expect((await a.abrir((c) => importarContactos(c, fs.slice(0, 2000), { guardar: true }))).entran).toBe(2000);
    expect((await a.abrir((c) => paginaContactos(c))).total).toBe(2000);
  });
  it("el mismo archivo dos veces a la vez, en distinto orden, no duplica ni falla", async () => {
    const a = await negocio();
    const fs = filas(Array.from({ length: 300 }, (_, i) => ({ nombre: `Persona ${i}`, telefono: `11 5${String(i).padStart(7, "0")}`, nota: "x" })));
    const r = await Promise.all([a.abrir((c) => importarContactos(c, fs, { guardar: true })), a.abrir((c) => importarContactos(c, [...fs].reverse(), { guardar: true }))]);
    expect(r[0].entran + r[1].entran).toBe(300);
    expect(r[0].repetidos.length + r[1].repetidos.length).toBe(300);
    expect((await a.abrir((c) => c.q("select 1 from nota"))).length).toBe(300);
  });
  it("no mira los teléfonos de otro negocio ni entra en su etapa", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    await a.abrir((c) => crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" }));
    const [ajena] = await a.abrir(etapas);
    await b.abrir(async (c) => {
      expect(await importarContactos(c, filas([{ nombre: "Ana", telefono: "11 5555-1234" }]))).toMatchObject({ entran: 1, repetidos: [] });
      await expect(importarContactos(c, filas([{ nombre: "Ana" }]), { etapaId: ajena.id })).rejects.toMatchObject({ codigo: "no_esta" });
    });
  });
  it("textos raros no rompen la carga", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [t] = await campos(c);
      const r = await importarContactos(c, filas([{ nombre: "a".repeat(119) + "😀", datos: { [t.id]: "b".repeat(499) + "😀\0" }, nota: "\0" }, { nombre: "'); drop table contacto; --" }]), { guardar: true });
      expect(r.entran).toBe(2);
    });
  });
});

describe("borrar a una persona", () => {
  it("se lleva también lo que quedó en el registro para deshacer, sin tocar lo de otros", async () => {
    const a = await negocio(), pedido = { pedidoId: randomUUID(), agente: "interno", herramienta: "prueba" } as const;
    const [ana, bea] = await a.abrir((c) => registrar(c, pedido, async () => {
      const ana = await crearContacto(c, { nombre: "Ana Secreta", telefono: "11 5555-1234" }), bea = await crearContacto(c, { nombre: "Bea" });
      await anotar(c, ana.id, "Dato delicado", "interno");
      return { valor: [ana, bea], resumen: "Creó a Ana Secreta y a Bea" };
    }));
    await a.abrir((c) => c.q("insert into conversacion (negocio_id, contacto_id) values ($1, $2)", [a.id, ana.id]));
    await a.abrir((c) => c.q("insert into mensaje (negocio_id, conversacion_id, autor, texto) select $1, id, 'cliente', 'hola' from conversacion", [a.id]));
    await a.abrir((c) => borrarContacto(c, ana.id));
    const { rows } = await admin.query("select (select coalesce(string_agg(a::text, ' '), '') from accion a where negocio_id = $1) || (select coalesce(string_agg(k::text, ' '), '') from accion_cambio k where negocio_id = $1) as todo", [a.id]);
    expect(rows[0].todo).not.toMatch(/Secreta|delicado|5555/);
    expect(rows[0].todo).toContain("Bea");
    await a.abrir(async (c) => {
      for (const t of ["mensaje", "conversacion", "nota"]) expect(await c.q(`select 1 from ${t}`), t).toEqual([]);
      expect(await deshacer(c, pedido.pedidoId)).toBe(1);
      await expect(verContacto(c, bea.id)).rejects.toMatchObject({ codigo: "no_esta" });
    });
  });
  it("esa limpieza no sirve para borrar el registro de alguien que sigue, ni de otro negocio", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    const k = await a.abrir((c) => registrar(c, { pedidoId: randomUUID(), agente: "interno", herramienta: "x" }, async () => ({ valor: await crearContacto(c, { nombre: "Ana" }), resumen: "Creó" })));
    for (const n of [a, b]) await expect(n.abrir((c) => c.q("select olvidar_contacto($1)", [k.id]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    await b.abrir((c) => c.q("select olvidar_contacto($1)", [randomUUID()]));
    expect((await a.abrir((c) => c.q("select 1 from accion_cambio"))).length).toBe(1);
  });
  it("si justo entra un mensaje, o se borra todo o no se borra nada", async () => {
    const a = await negocio();
    for (let i = 0; i < 8; i++) {
      const k = await a.abrir((c) => crearContacto(c, { nombre: "Ana" }));
      const [borrado] = await Promise.allSettled([
        a.abrir((c) => borrarContacto(c, k.id)),
        conSistema(a.id, async (c) => {
          const [v] = await c.q<{ id: string }>("insert into conversacion (negocio_id, contacto_id) values ($1, $2) returning id", [a.id, k.id]);
          await c.q("insert into mensaje (negocio_id, conversacion_id, autor, texto) values ($1, $2, 'cliente', 'hola')", [a.id, v.id]);
        }),
      ]);
      expect(borrado.status).toBe("fulfilled");
    }
    expect(await a.abrir((c) => c.q("select 1 from mensaje"))).toEqual([]);
  });
});

describe("configurar etapas y datos", () => {
  it("corre una etapa de a un lugar y en la punta no hace nada", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [e1] = await etapas(c);
      await crearEtapa(c, "Seña", { despuesDe: e1.id });
      await correrEtapa(c, e1.id, 1);
      expect(nombres(await etapas(c))).toEqual(["Seña", "Consulta", "Turno reservado", "Atendida", "No siguió"]);
      await correrEtapa(c, (await etapas(c))[0].id, -1);
      await correrEtapa(c, (await etapas(c))[4].id, 1);
      expect(nombres(await etapas(c))[0]).toBe("Seña");
      await expect(correrEtapa(c, randomUUID(), 1)).rejects.toMatchObject({ codigo: "no_esta" });
    });
  });
  it("dos personas ordenando a la vez no dejan etapas repetidas ni perdidas", async () => {
    const a = await negocio();
    const es = await a.abrir(etapas);
    await Promise.all(es.map((e) => a.abrir((c) => correrEtapa(c, e.id, 1))));
    const orden = (await a.abrir(etapas)).map((e) => e.orden);
    expect(new Set(orden).size).toBe(4);
  });
  it("al borrar una etapa pasa sus contactos a la que se eligió y se lleva sus reglas", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    const [ajena] = await b.abrir(etapas);
    await a.abrir(async (c) => {
      const [e1, e2] = await etapas(c);
      const k = await crearContacto(c, { nombre: "Ana" });
      await guardarSeguimiento(c, { etapaId: e1.id, dias: 3, accion: "tarea", texto: "Llamar" });
      for (const mala of [e1.id, ajena.id, "x"]) await expect(borrarEtapa(c, e1.id, mala), mala).rejects.toMatchObject({ codigo: "no_esta" });
      await borrarEtapa(c, e1.id, e2.id);
      expect((await verContacto(c, k.id)).etapa_id).toBe(e2.id);
      expect((await seguimientos(c)).map((s) => s.etapa)).toEqual(["Atendida"]);
    });
  });
  it("renombra y borra un dato con lo que tenía cada contacto", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [t, i] = await campos(c);
      const k = await crearContacto(c, { nombre: "Ana", datos: { [t.id]: "Facial", [i.id]: "@ana" } });
      await expect(cambiarCampo(c, t.id, "instagram")).rejects.toMatchObject({ codigo: "nombre_repetido" });
      await expect(cambiarCampo(c, t.id, "  ")).rejects.toMatchObject({ codigo: "dato_invalido" });
      expect((await cambiarCampo(c, t.id, "Servicio")).nombre).toBe("Servicio");
      await borrarCampo(c, t.id);
      expect((await verContacto(c, k.id)).datos).toEqual({ [i.id]: "@ana" });
      await expect(borrarCampo(c, t.id)).rejects.toMatchObject({ codigo: "no_esta" });
      await crearCampo(c, "Servicio");
    });
  });
  it("no se cambia ni se borra la configuración de otro negocio", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    const [e, d, s] = await a.abrir(async (c) => [(await etapas(c))[0].id, (await campos(c))[0].id, (await seguimientos(c))[0].id]);
    await b.abrir(async (c) => {
      const [propia] = await etapas(c);
      for (const f of [() => borrarEtapa(c, e), () => correrEtapa(c, e, 1), () => borrarCampo(c, d), () => cambiarCampo(c, d, "x"), () => borrarSeguimiento(c, s), () => guardarSeguimiento(c, { etapaId: propia.id, dias: 1, accion: "tarea", texto: "x" }, { id: s })])
        await expect(f()).rejects.toMatchObject({ codigo: "no_esta" });
    });
    expect(await a.abrir(etapas)).toHaveLength(4);
  });
});

describe("reglas de seguimiento", () => {
  const regla = { dias: 3, accion: "tarea", texto: "Llamar" } as const;
  it("una regla nueva no se dispara de golpe para los que ya estaban quietos, salvo que se pida", async () => {
    const a = await negocio("vacia");
    await a.abrir(async (c) => {
      const [e] = await etapas(c);
      const vieja = await crearContacto(c, { nombre: "Vieja" });
      await crearContacto(c, { nombre: "Nueva" });
      await c.q("update contacto set etapa_desde = now() - interval '10 days' where id = $1", [vieja.id]);
      const hechos = async () => (await c.q<{ contacto_id: string }>("select contacto_id from seguimiento_hecho")).map((x) => x.contacto_id);
      expect(await guardarSeguimiento(c, { ...regla, etapaId: e.id }, { conAtrasados: true })).toBe(0);
      expect(await hechos()).toEqual([]);
      expect(await guardarSeguimiento(c, { ...regla, etapaId: e.id })).toBe(1);
      expect(await hechos()).toEqual([vieja.id]);
    });
  });
  it("corregir el texto no deja afuera a nadie; pausar y volver a activar, sí", async () => {
    const a = await negocio("vacia");
    await a.abrir(async (c) => {
      const [e] = await etapas(c);
      await guardarSeguimiento(c, { ...regla, etapaId: e.id });
      const [{ id }] = await seguimientos(c);
      const k = await crearContacto(c, { nombre: "Ana" });
      await c.q("update contacto set etapa_desde = now() - interval '10 days' where id = $1", [k.id]);
      expect(await guardarSeguimiento(c, { ...regla, etapaId: e.id, texto: "Llamar hoy" }, { id })).toBe(0);
      expect(await guardarSeguimiento(c, { ...regla, etapaId: e.id, activo: false }, { id })).toBe(0);
      expect(await guardarSeguimiento(c, { ...regla, etapaId: e.id }, { id })).toBe(1);
      expect((await seguimientos(c))[0]).toMatchObject({ activo: true, texto: "Llamar" });
    });
  });
  it("valida lo que llega", async () => {
    const a = await negocio("vacia"), b = await negocio("agencia", a.usuario);
    const [ajena] = await b.abrir(etapas);
    await a.abrir(async (c) => {
      const [e] = await etapas(c);
      for (const mal of [{ dias: 0 }, { dias: 366 }, { dias: 1.5 }, { dias: NaN }, { texto: "  " }, { accion: "borrar" as "tarea" }, { accion: "mensaje" as const, plantilla: "Hola que tal" }]) await expect(guardarSeguimiento(c, { ...regla, etapaId: e.id, ...mal }), JSON.stringify(mal)).rejects.toMatchObject({ codigo: "dato_invalido" });
      await expect(guardarSeguimiento(c, { ...regla, etapaId: ajena.id })).rejects.toMatchObject({ codigo: "no_esta" });
      await guardarSeguimiento(c, { ...regla, etapaId: e.id, plantilla: "recordatorio_1" });
      await guardarSeguimiento(c, { ...regla, etapaId: e.id, accion: "mensaje", plantilla: "recordatorio_1" });
      expect((await seguimientos(c)).map((s) => s.plantilla).sort()).toEqual([null, "recordatorio_1"]);
    });
  });
});

it("nadie de afuera alcanza estas operaciones", async () => {
  const a = await negocio(), x = await negocio();
  for (const f of [tablero, paginaContactos, seguimientos] as const) await expect(conNegocio(x.usuario, a.id, (c) => f(c) as Promise<unknown>)).rejects.toMatchObject({ codigo: "sin_acceso" });
});
