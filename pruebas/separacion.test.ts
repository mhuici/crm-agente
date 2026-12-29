import { describe, expect, it } from "vitest";
import { conNegocio, conSistema, suelta } from "@/lib/base";
import { anotar, buscarContactos, cambiarContacto, crearContacto, etapas, verContacto } from "@/lib/dominio/contactos";
import { aceptarInvitacion, copiarNegocio, crearNegocio, invitar, miembros, misNegocios, verNegocio } from "@/lib/dominio/negocios";
import { guardarSeguimiento, seguimientos } from "@/lib/dominio/seguimientos";
import { admin, negocio, persona } from "./base";

describe("un negocio no ve ni toca otro", () => {
  it("no entra quien no es miembro", async () => {
    const a = await negocio(), ajena = await persona({ implementa: true });
    await expect(conNegocio(ajena, a.id, verNegocio)).rejects.toMatchObject({ codigo: "sin_acceso" });
    await expect(conNegocio(a.usuario, "no-es-un-id", verNegocio)).rejects.toMatchObject({ codigo: "sin_acceso" });
    expect(await misNegocios(ajena)).toEqual([]);
  });

  it("aun la misma persona, con un negocio abierto, no alcanza al otro", async () => {
    const a = await negocio(), b = await negocio("agencia", a.usuario);
    const k = await a.abrir((c) => crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" }));
    const etapaA = (await a.abrir(etapas))[0].id;
    await b.abrir(async (c) => {
      expect(await buscarContactos(c)).toEqual([]);
      await expect(verContacto(c, k.id)).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(cambiarContacto(c, k.id, { nombre: "X" })).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(anotar(c, k.id, "hola", "persona")).rejects.toMatchObject({ codigo: "no_esta" });
      await expect(crearContacto(c, { nombre: "Beto", etapaId: etapaA })).rejects.toMatchObject({ codigo: "en_uso" });
      expect(await c.q("update contacto set nombre = 'X' where id = $1 returning id", [k.id])).toEqual([]);
      expect(await c.q("delete from contacto returning id")).toEqual([]);
      await expect(c.intentar(() => c.q("insert into nota (negocio_id, contacto_id, texto, autor) values ($1, $2, 'x', 'persona')", [a.id, k.id]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    });
    expect((await a.abrir((c) => verContacto(c, k.id))).nombre).toBe("Ana");
  });

  it("sin negocio abierto no se ve nada, en ninguna tabla", async () => {
    const a = await negocio();
    await a.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    const { rows } = await admin.query("select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('crm_app', c.oid, 'select')");
    expect(rows.length).toBeGreaterThan(20);
    for (const { t } of rows) expect(await suelta(`select * from "${t}"`), t).toEqual([]);
  });

  it("toda tabla con negocio_id tiene los permisos por fila prendidos", async () => {
    const { rows } = await admin.query("select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'negocio_id' join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity");
    expect(rows).toEqual([]);
  });

  it("la aplicación no llega a las claves ni a las sesiones", async () => {
    for (const t of ["user", "session", "account", "implementador"]) await expect(suelta(`select * from "${t}"`), t).rejects.toMatchObject({ codigo: "sin_permiso" });
  });

  it("lo que quedó abierto en una conexión no pasa a la siguiente", async () => {
    const a = await negocio();
    await a.abrir(verNegocio);
    await conSistema(a.id, verNegocio);
    for (let i = 0; i < 6; i++) expect((await suelta<{ n: string | null }>("select app_negocio() as n"))[0].n).toBeNull();
  });
});

describe("roles", () => {
  it("solo quien implementa crea negocios", async () => {
    await expect(crearNegocio(await persona(), { nombre: "X", plantilla: "vacia" })).rejects.toMatchObject({ codigo: "sin_permiso" });
  });

  it("se entra por invitación, una sola vez, y el dueño no ve lo que cobra quien implementa", async () => {
    const a = await negocio(), duenia = await persona(), otra = await persona();
    await a.abrir((c) => c.q("insert into abono (negocio_id, monto) values ($1, 90000)", [a.id]));
    const token = await a.abrir((c) => invitar(c, "duenio"));
    expect(await aceptarInvitacion(duenia, token)).toBe(a.id);
    await expect(aceptarInvitacion(otra, token)).rejects.toMatchObject({ codigo: "invitacion_vencida" });
    await conNegocio(duenia, a.id, async (c) => {
      expect(c.rol).toBe("duenio");
      expect(await c.q("select * from abono")).toEqual([]);
      expect((await miembros(c)).map((m) => m.rol)).toEqual(["implementador", "duenio"]);
      await expect(c.intentar(() => invitar(c, "implementador"))).rejects.toMatchObject({ codigo: "sin_permiso" });
      await expect(c.intentar(() => c.q("update miembro set rol = 'implementador' where usuario_id = $1", [duenia]))).rejects.toMatchObject({ codigo: "sin_permiso" });
    });
    expect((await misNegocios(duenia))[0]).toMatchObject({ rol: "duenio", abono: null });
    expect((await misNegocios(a.usuario))[0]).toMatchObject({ rol: "implementador", abono: 90000 });
  });

  it("el equipo no cambia la configuración ni invita", async () => {
    const a = await negocio(), e = await persona();
    await aceptarInvitacion(e, await a.abrir((c) => invitar(c, "equipo")));
    await conNegocio(e, a.id, async (c) => {
      expect(await c.q("update negocio set info = 'x' returning id")).toEqual([]);
      await expect(c.intentar(() => invitar(c, "equipo"))).rejects.toMatchObject({ codigo: "sin_permiso" });
    });
  });

  it("al copiar, un seguimiento pausado sigue pausado, el que manda mensajes llega pausado y el que nombra plata no se copia", async () => {
    const a = await negocio("estetica");
    await a.abrir(async (c) => {
      const [{ id }] = await etapas(c), de = (accion: "tarea" | "mensaje", texto: string, activo = true) => guardarSeguimiento(c, { etapaId: id, dias: 3, accion, texto, activo, plantilla: accion === "mensaje" ? "volve" : null });
      await c.q("delete from seguimiento");
      await de("tarea", "Llamar"); await de("tarea", "Pausada", false); await de("mensaje", "¡Hola! ¿Te esperamos en Estética Flor?");
      for (const x of ["Ofrecer la limpieza a $ 38.000", "Avisar que sale 38 lucas", "Contar el 20% de descuento"]) await de("tarea", x);
    });
    await conNegocio(a.usuario, await copiarNegocio(a.usuario, a.id, "Copia"), async (c) => {
      expect((await seguimientos(c)).map((s) => [s.texto, s.accion, s.activo, s.plantilla]).sort()).toEqual([["Llamar", "tarea", true, null], ["Pausada", "tarea", false, null], ["¡Hola! ¿Te esperamos en Estética Flor?", "mensaje", false, null]]);
    });
  });
  it("copiar un negocio no lleva contactos, precios ni información", async () => {
    const a = await negocio("estetica");
    await a.abrir(async (c) => {
      await crearContacto(c, { nombre: "Ana" });
      await c.q("update negocio set info = 'Limpieza $ 38.000' where id = $1", [a.id]);
      await c.q("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, 'Limpieza', 60, 38000)", [a.id]);
    });
    const b = await copiarNegocio(a.usuario, a.id, "Copia");
    await conNegocio(a.usuario, b, async (c) => {
      expect((await verNegocio(c)).info).toBe("");
      expect((await etapas(c)).map((e) => e.nombre)).toEqual(["Consulta", "Turno reservado", "Atendida", "No siguió"]);
      expect(await c.q("select dias from seguimiento")).toEqual([{ dias: 25 }]);
      for (const t of ["contacto", "servicio"]) expect(await c.q(`select * from ${t}`)).toEqual([]);
    });
  });
});
