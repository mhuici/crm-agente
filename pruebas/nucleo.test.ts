import { expect, it, vi } from "vitest";
import { z } from "zod";
import { ErrorNegocio } from "@/lib/errores";
import { correrAgente, herramienta } from "@/lib/ia/nucleo";
import { guion, resultados } from "./ia";
import { negocio } from "./base";

const base = { agente: "interno", sistema: "s", mensajes: [{ role: "user" as const, content: "hola" }] } as const;
const sumar = (ejecutar = vi.fn(async ({ a }: { a: number }) => `va ${a}`)) => ({ ejecutar, h: herramienta({ nombre: "sumar", descripcion: "Suma", esquema: z.object({ a: z.number() }), ejecutar }) });

it("corre las herramientas, devuelve el texto final y anota el uso", async () => {
  const n = await negocio(), { ejecutar, h } = sumar(), llamar = guion({ usa: [["sumar", { a: 1 }], ["sumar", { a: 2 }]] }, "Listo.");
  const r = await correrAgente({ ...base, mensajes: [...base.mensajes], negocioId: n.id, herramientas: [h], llamar });
  expect(r).toEqual({ texto: "Listo.", vueltas: 2, usadas: ["sumar", "sumar"] });
  expect(ejecutar).toHaveBeenCalledTimes(2);
  expect(resultados(llamar.pedidos[1]).map((x) => x.content)).toEqual(["va 1", "va 2"]);
  expect(await n.abrir((c) => c.q("select pedidos, entrada, salida from uso_ia"))).toEqual([{ pedidos: 2, entrada: 200, salida: 20 }]);
});

it("un dato inválido, una herramienta inventada o un rechazo vuelven como error, no cortan", async () => {
  const n = await negocio(), { ejecutar, h } = sumar(vi.fn(async () => { throw new ErrorNegocio("x", "No se puede."); }));
  const llamar = guion({ usa: [["sumar", { a: "uno" }], ["borrar_todo", {}], ["sumar", { a: 1 }]] }, "Bueno.");
  await correrAgente({ ...base, mensajes: [...base.mensajes], negocioId: n.id, herramientas: [h], llamar });
  const r = resultados(llamar.pedidos[1]);
  expect(r.every((x) => x.is_error)).toBe(true);
  expect(r[2].content).toBe("No se puede.");
  expect(ejecutar).toHaveBeenCalledTimes(1);
});

it.each([["refusal", "ia_rechazo"], ["max_tokens", "ia_cortada"]] as const)("si corta por %s no ejecuta nada", async (corte, codigo) => {
  const n = await negocio(), { h } = sumar();
  await expect(correrAgente({ ...base, mensajes: [...base.mensajes], negocioId: n.id, herramientas: [h], llamar: guion({ corte }) })).rejects.toMatchObject({ codigo });
});

it("no gira para siempre", async () => {
  const n = await negocio(), { h } = sumar();
  await expect(correrAgente({ ...base, mensajes: [...base.mensajes], negocioId: n.id, herramientas: [h], maxVueltas: 3, llamar: guion(...Array(3).fill({ usa: [["sumar", { a: 1 }]] })) })).rejects.toMatchObject({ codigo: "ia_cortada" });
});

it("sin clave lo dice en vez de romperse", async () => {
  const n = await negocio();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(correrAgente({ ...base, mensajes: [...base.mensajes], negocioId: n.id, herramientas: [] })).rejects.toMatchObject({ codigo: "ia_sin_clave" });
  vi.unstubAllEnvs();
});
