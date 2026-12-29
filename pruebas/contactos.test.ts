import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { deshacer, registrar } from "@/lib/dominio/acciones";
import { anotar, borrarContacto, borrarEtapa, buscarContactos, cambiarContacto, campos, crearContacto, crearEtapa, etapas, moverContacto, notas, verContacto } from "@/lib/dominio/contactos";
import { mostrarTelefono, normalizarTelefono } from "@/lib/telefono";
import { cifrar, descifrar } from "@/lib/cifrado";
import { negocio } from "./base";

describe("teléfonos", () => {
  it.each([
    ["11 5555-1234", "5491155551234"], ["011 15 5555-1234", "5491155551234"], ["15 5555-1234", null], ["+54 9 11 5555-1234", "5491155551234"], ["5491155551234", "5491155551234"],
    ["+54 11 5555 1234", "5491155551234"], ["0351 15 555-1234", "5493515551234"], ["2901 55 1234", "5492901551234"], ["+598 99 123 456", "59899123456"], ["hola", null], ["", null],
  ])("%s", (a, b) => expect(normalizarTelefono(a)).toBe(b));
  it("se muestra legible", () => expect(mostrarTelefono("5491155551234")).toBe("+54 9 11 5555-1234"));
});

describe("contactos", () => {
  it("no repite teléfonos y sigue andando después del rechazo", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      await crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" });
      await expect(crearContacto(c, { nombre: "Otra", telefono: "+5491155551234" })).rejects.toMatchObject({ codigo: "telefono_repetido" });
      expect(await buscarContactos(c, { texto: "5555" })).toHaveLength(1);
      expect(await buscarContactos(c, { texto: "%" })).toHaveLength(0);
    });
  });
  it("cambia solo lo que viene", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const [t, i] = await campos(c);
      const k = await crearContacto(c, { nombre: "Ana", valor: 1000, datos: { [t.id]: "Facial", [i.id]: "@ana" } });
      const n = await cambiarContacto(c, k.id, { datos: { [i.id]: "" } });
      expect(n).toMatchObject({ nombre: "Ana", valor: 1000, datos: { [t.id]: "Facial" } });
      expect(n.datos[i.id]).toBeUndefined();
    });
  });
  it("borra a la persona con todo lo suyo, y no borra una etapa en uso", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      const k = await crearContacto(c, { nombre: "Ana" });
      await anotar(c, k.id, "hola", "persona");
      await expect(borrarEtapa(c, k.etapa_id)).rejects.toMatchObject({ codigo: "en_uso" });
      await borrarContacto(c, k.id);
      expect(await c.q("select 1 from nota")).toEqual([]);
      await borrarEtapa(c, k.etapa_id);
      expect(await etapas(c)).toHaveLength(3);
    });
  });
});

describe("deshacer lo que hizo un agente", () => {
  const d = () => ({ pedidoId: randomUUID(), agente: "interno", herramienta: "prueba" }) as const;
  it("revierte todo el pedido junto", async () => {
    const a = await negocio();
    const ana = await a.abrir((c) => crearContacto(c, { nombre: "Ana" }));
    const x = d();
    await a.abrir(async (c) => {
      const e = await registrar(c, x, async () => ({ valor: await crearEtapa(c, "Seña paga"), resumen: "Creó la etapa" }));
      await registrar(c, x, async () => ({ valor: await moverContacto(c, ana.id, e.id), resumen: "Movió a Ana" }));
      await registrar(c, x, async () => ({ valor: await anotar(c, ana.id, "Pagó", "interno"), resumen: "Anotó" }));
    });
    await a.abrir(async (c) => {
      await deshacer(c, x.pedidoId);
      expect(await verContacto(c, ana.id)).toEqual(ana);
      expect(await etapas(c)).toHaveLength(4);
      expect(await notas(c, ana.id)).toEqual([]);
      expect(await deshacer(c, x.pedidoId)).toBe(0);
    });
  });
  it("no pisa lo que una persona cambió después", async () => {
    const a = await negocio(), x = d();
    const k = await a.abrir((c) => registrar(c, x, async () => ({ valor: await crearContacto(c, { nombre: "Ana" }), resumen: "Creó" })));
    await a.abrir((c) => anotar(c, k.id, "Llamó", "persona"));
    await expect(a.abrir((c) => deshacer(c, x.pedidoId))).rejects.toMatchObject({ codigo: "cambio_posterior" });
    await a.abrir((c) => cambiarContacto(c, k.id, { nombre: "Ana María" }));
    await expect(a.abrir((c) => deshacer(c, x.pedidoId))).rejects.toMatchObject({ codigo: "cambio_posterior" });
    expect((await a.abrir((c) => verContacto(c, k.id))).nombre).toBe("Ana María");
  });
  it("si la herramienta falla no queda nada", async () => {
    const a = await negocio();
    await a.abrir(async (c) => {
      await expect(registrar(c, d(), async () => { await crearContacto(c, { nombre: "Ana" }); throw new Error("x"); })).rejects.toThrow("x");
      expect(await buscarContactos(c)).toEqual([]);
      expect(await c.q("select 1 from accion")).toEqual([]);
      await crearContacto(c, { nombre: "Bea" });
      expect(await c.q("select 1 from accion_cambio")).toEqual([]);
    });
  });
});

it("un secreto cifrado para un negocio no abre en otro", () => {
  const s = cifrar("clave", "a");
  expect(descifrar(s, "a")).toBe("clave");
  expect(() => descifrar(s, "b")).toThrow();
});
