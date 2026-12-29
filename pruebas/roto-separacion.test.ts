import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { conNegocio, suelta, type Rol } from "@/lib/base";
import { anotarPedido, deshacer, historial, registrar } from "@/lib/dominio/acciones";
import { crearTarea } from "@/lib/dominio/agenda";
import { anotar, borrarContacto, cambiarContacto, crearContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, copiarNegocio, invitar, miembros, verInvitacion, verNegocio } from "@/lib/dominio/negocios";
import { guardarSaber } from "@/lib/dominio/saber";
import { admin, negocio, persona } from "./base";
import { conMercadoPago, conSenas, mp } from "./cobros";
import { conMeta } from "./whatsapp";

vi.mock("next/server", () => ({ after: () => {} }));
conMeta();
conMercadoPago();

type N = Awaited<ReturnType<typeof negocio>>;
const sumar = async (n: N, rol: Exclude<Rol, "sistema">) => { const p = await persona(); await admin.query("insert into miembro (negocio_id, usuario_id, rol) values ($1, $2, $3)", [n.id, p, rol]); return p; };
const sacar = (n: N, p: string) => n.abrir((c) => c.q("delete from miembro where usuario_id = $1", [p]));
const rolDe = async (n: N, p: string) => (await n.abrir(miembros)).find((m) => m.usuario_id === p)?.rol;

describe("invitaciones", () => {
  it("un enlace que dejó hecho alguien que ya sacaron no sirve para volver a entrar", async () => {
    const a = await negocio(), enojado = await sumar(a, "duenio"), complice = await persona();
    const enlaces = await conNegocio(enojado, a.id, async (c) => [await invitar(c, "duenio"), await invitar(c, "equipo")]);
    const deOtro = await a.abrir((c) => invitar(c, "equipo"));
    await sacar(a, enojado);
    for (const [i, quien] of [enojado, complice].entries()) {
      expect(await verInvitacion(enlaces[i])).toBeNull();
      await expect(aceptarInvitacion(quien, enlaces[i])).rejects.toMatchObject({ codigo: "invitacion_vencida" });
    }
    await expect(conNegocio(enojado, a.id, verNegocio)).rejects.toMatchObject({ codigo: "sin_acceso" });
    expect(await aceptarInvitacion(complice, deOtro)).toBe(a.id);
  });
  it("quien ya está no gasta la invitación: era para otra persona", async () => {
    const a = await negocio(), duenia = await persona(), enlace = await a.abrir((c) => invitar(c, "duenio"));
    expect(await aceptarInvitacion(a.usuario, enlace)).toBe(a.id);
    expect(await rolDe(a, a.usuario)).toBe("implementador");
    expect(await aceptarInvitacion(duenia, enlace)).toBe(a.id);
    expect(await rolDe(a, duenia)).toBe("duenio");
    await expect(aceptarInvitacion(await persona(), enlace)).rejects.toMatchObject({ codigo: "invitacion_vencida" });
  });
  it("a alguien del equipo, una invitación de responsable lo sube; una de equipo no baja a nadie", async () => {
    const a = await negocio(), p = await sumar(a, "equipo");
    await aceptarInvitacion(p, await a.abrir((c) => invitar(c, "duenio")));
    expect(await rolDe(a, p)).toBe("duenio");
    await aceptarInvitacion(p, await a.abrir((c) => invitar(c, "equipo")));
    expect(await rolDe(a, p)).toBe("duenio");
  });
  it("dos personas que la aceptan a la vez: entra una sola", async () => {
    const a = await negocio(), enlace = await a.abrir((c) => invitar(c, "equipo")), dos = [await persona(), await persona()];
    const r = await Promise.allSettled(dos.map((p) => aceptarInvitacion(p, enlace)));
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await a.abrir(miembros)).length).toBe(2);
  });
});

describe("borrar a una persona", () => {
  const NOMBRE = "Zulema Quiñónez", CORREO = "zulema.q@ejemplo.test", TEL = "5491155551234";
  /** Dónde quedó algo suyo, tabla por tabla. */
  const rastros = async (negocioId: string) => {
    const { rows } = await admin.query<{ t: string }>("select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'negocio_id' join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    const r: string[] = [];
    for (const { t } of rows) for (const { x } of (await admin.query(`select t::text as x from "${t}" t where negocio_id = $1`, [negocioId])).rows) if (/zulema|qui[nñ][oó]nez|5555-?1234|alergia/i.test(x)) r.push(`${t}: ${x}`);
    return r;
  };
  it("no queda nada suyo en ninguna tabla, tampoco lo que se le pidió al agente ni lo viejo del historial", async () => {
    const x = await conSenas(), prueba = { agente: "interno", herramienta: "prueba" } as const;
    await x.entra({ from: TEL, id: `wamid.otra.${x.id}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Soy Zulema, tengo alergia" } });
    await x.retener();
    const p = mp.paga((await x.cobro()).id, 9000); await x.aviso(p.id);
    const viejo = randomUUID();
    const [otra, conCambio] = await x.abrir(async (c) => {
      await cambiarContacto(c, x.ana, { nombre: NOMBRE, correo: CORREO });
      await anotar(c, x.ana, "Alergia a la lidocaína", "persona");
      const conCambio = await anotarPedido(c, "Agendá llamar a la de la alergia");
      await registrar(c, { ...prueba, pedidoId: conCambio }, async () => ({ valor: await crearTarea(c, { texto: "Llamar", vence: new Date(), contactoId: x.ana, origen: "interno" }), resumen: `Tarea para ${NOMBRE}` }));
      // Las que solo preguntan no dejan ningún cambio del que tirar para encontrarlas.
      for (const t of ["¿Cuándo viene zulema quiñonez?", `¿De quién es el 11 5555-1234?`, `Buscame ${CORREO.toUpperCase()}`]) await anotarPedido(c, t);
      await registrar(c, { ...prueba, pedidoId: viejo }, async () => ({ valor: await anotar(c, x.ana, "Vino", "interno"), resumen: `Anotó en ${NOMBRE}` }));
      const otra = await crearContacto(c, { nombre: "Zulma Quiroga", telefono: "11 5555-9999" });
      await registrar(c, { ...prueba, pedidoId: await anotarPedido(c, "Anotá que Zulma Quiroga vino") }, async () => ({ valor: await anotar(c, otra.id, "Vino", "interno"), resumen: "Anotó en Zulma Quiroga" }));
      return [otra, conCambio];
    });
    // A los 91 días se borran las copias para deshacer, pero el renglón del historial sigue.
    await admin.query("update accion set creada_en = now() - interval '100 days' where pedido_id = $1", [viejo]);
    await suelta("select limpiar_registros()");
    expect((await rastros(x.id)).length).toBeGreaterThan(5);
    await x.abrir((c) => borrarContacto(c, x.ana));
    expect(await rastros(x.id)).toEqual([]);
    const h = await x.abrir((c) => historial(c));
    expect(h.pedidos.find((q) => q.cambios.includes("Anotó en Zulma Quiroga"))?.texto).toBe("Anotá que Zulma Quiroga vino");
    expect(h.pedidos.find((q) => q.id === conCambio)?.texto).toBe("Pedido sobre un contacto que se borró");
    expect((await x.abrir((c) => c.q<{ nombre: string }>("select nombre from contacto")))).toEqual([{ nombre: otra.nombre }]);
  });
  it("si queda otra que se llama igual, lo que la nombra no se toca: no se sabe de cuál habla", async () => {
    const a = await negocio();
    const [una] = await a.abrir(async (c) => [await crearContacto(c, { nombre: "Ana" }), await crearContacto(c, { nombre: "Ana López" }), await anotarPedido(c, "¿Cuándo viene Ana López?"), await anotarPedido(c, "Mañana gana Anabel")]);
    await a.abrir((c) => borrarContacto(c, una.id));
    expect((await a.abrir((c) => c.q<{ texto: string }>("select texto from pedido order by texto"))).map((x) => x.texto).sort()).toEqual(["Mañana gana Anabel", "¿Cuándo viene Ana López?"].sort());
  });
  it("un nombre con signos raros no rompe el borrado ni se lleva lo de otros", async () => {
    for (const nombre of [".", "(", "Ana (la de los lunes) [x] \\ %", "🌸", "a|b", "$1"]) {
      const a = await negocio();
      const k = await a.abrir(async (c) => { await anotarPedido(c, "Hola. ¿Cómo venimos (este mes)?"); return crearContacto(c, { nombre }); });
      await a.abrir((c) => borrarContacto(c, k.id));
      expect(await a.abrir((c) => c.q("select texto from pedido")), nombre).toEqual([{ texto: "Hola. ¿Cómo venimos (este mes)?" }]);
    }
  });
  it("deshacer un pedido viejo no la trae de vuelta", async () => {
    const a = await negocio(), pedidoId = randomUUID();
    const k = await a.abrir((c) => registrar(c, { pedidoId, agente: "interno", herramienta: "x" }, async () => ({ valor: await crearContacto(c, { nombre: NOMBRE }), resumen: `Creó a ${NOMBRE}` })));
    await a.abrir((c) => borrarContacto(c, k.id));
    await a.abrir((c) => deshacer(c, pedidoId));
    expect(await rastros(a.id)).toEqual([]);
  });
});

describe("copiar un negocio", () => {
  it("con todo cargado, a la copia pasan solo las etapas, los datos de la ficha y los seguimientos", async () => {
    const x = await conSenas();
    await x.retener();
    await sumar(x, "duenio");
    await x.abrir(async (c) => {
      await c.q("insert into respuesta (negocio_id, titulo, texto) values ($1, 'Dirección', 'Calle 1')", [x.id]);
      await c.q("insert into abono (negocio_id, monto) values ($1, 1)", [x.id]);
      await guardarSaber(c, { pregunta: "¿Atienden a Ana?", respuesta: "Sí" });
      await anotarPedido(c, "Hola"); await invitar(c, "equipo");
    });
    await admin.query("insert into examen (negocio_id, huella, modelo, total, bien, resultado) values ($1, 'x', 'x', 1, 1, '[]')", [x.id]);
    const copia = await copiarNegocio(x.usuario, x.id, "Copia"), con: string[] = [];
    const { rows } = await admin.query("select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'negocio_id' join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1");
    for (const { t } of rows) if ((await admin.query(`select 1 from "${t}" where negocio_id = $1`, [copia])).rowCount) con.push(t);
    expect(con).toEqual(["campo", "etapa", "miembro", "recurso", "seguimiento"]);
    expect((await admin.query("select usuario_id from miembro where negocio_id = $1", [copia])).rows).toEqual([{ usuario_id: x.usuario }]);
  });
  it("no la copia el responsable, ni alguien que implementa pero no está en ese negocio", async () => {
    const a = await negocio();
    await expect(copiarNegocio(await sumar(a, "duenio"), a.id, "X")).rejects.toMatchObject({ codigo: "sin_permiso" });
    await expect(copiarNegocio(await persona({ implementa: true }), a.id, "X")).rejects.toMatchObject({ codigo: "sin_acceso" });
  });
});
