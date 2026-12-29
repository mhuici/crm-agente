import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { correrAgente, herramienta, type Mensaje } from "@/lib/ia/nucleo";
import { negocio } from "./base";

/** Una API de Claude de mentira, en esta máquina: contesta lo que se le diga y guarda lo que recibió. Como la de verdad, rechaza un texto con medio emoji. */
type Contesta = { estado: number; tipo?: string; codigo?: string; mensaje?: string; cuerpo?: object };
let contestar: (Contesta | "corta")[] = [];
const recibido: { cuerpo: Record<string, unknown> & { messages: Mensaje[] }; beta: string | undefined; clave: string | undefined }[] = [];
const bien = (text = "Hola"): Contesta => ({ estado: 200, cuerpo: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } } });
const servidor = createServer(async (req, res) => {
  let t = "";
  for await (const x of req) t += x;
  recibido.push({ cuerpo: JSON.parse(t), beta: req.headers["anthropic-beta"] as string, clave: req.headers["x-api-key"] as string });
  const medio = /\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i.test(t) || /(?<!\\ud[89ab][0-9a-f]{2})\\ud[c-f][0-9a-f]{2}/i.test(t);
  const r = medio ? { estado: 400, tipo: "invalid_request_error", mensaje: "The request body is not valid JSON: no low surrogate in string" } : (contestar.length > 1 ? contestar.shift()! : contestar[0]);
  if (r === "corta") return void req.socket.destroy();
  res.writeHead(r.estado, { "content-type": "application/json", "retry-after-ms": "1", "request-id": "req_1" });
  res.end(JSON.stringify(("cuerpo" in r && r.cuerpo) || { type: "error", error: { type: r.tipo, message: r.mensaje ?? "x", ...("codigo" in r && r.codigo && { details: { error_code: r.codigo } }) }, request_id: "req_1" }));
});
beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`); vi.stubEnv("ANTHROPIC_API_KEY", "clave-de-prueba");
});
afterAll(() => { vi.unstubAllEnvs(); servidor.closeAllConnections(); servidor.close(); });
beforeEach(() => { recibido.length = 0; contestar = [bien()]; vi.spyOn(console, "error").mockImplementation(() => {}); });

const correr = async (mensajes: Mensaje[] = [{ role: "user", content: "hola" }], herramientas = [] as Parameters<typeof correrAgente>[0]["herramientas"]) =>
  correrAgente({ agente: "atencion", negocioId: (await negocio()).id, sistema: { fijo: "fijo", cambia: "cambia" }, mensajes, herramientas, esfuerzo: "low" });

it("lo que se manda es lo que admite el modelo", async () => {
  const mirar = herramienta({ nombre: "mirar", descripcion: "Mira", esquema: z.object({ que: z.string().optional() }), ejecutar: async () => "nada" });
  expect((await correr(undefined, [mirar])).texto).toBe("Hola");
  const [{ cuerpo: c, beta }] = recibido;
  expect(c).toMatchObject({ model: "claude-opus-5-6", max_tokens: 8000, output_config: { effort: "low" }, fallbacks: "default" });
  expect(beta).toContain("server-side-fallback-2026-07-01");
  // Con esto la API contesta 400 en los modelos de hoy.
  for (const x of ["temperature", "top_p", "top_k", "thinking", "tool_choice", "betas"]) expect(c).not.toHaveProperty(x);
  expect(JSON.stringify(c).match(/cache_control/g)!.length).toBeLessThanOrEqual(4);
  expect((c.tools as { input_schema: object }[])[0].input_schema).toMatchObject({ type: "object" });
});

it.each<[string, Contesta | "corta"]>([["está saturada", { estado: 529, tipo: "overloaded_error" }], ["pide que se espere", { estado: 429, tipo: "rate_limit_error" }], ["falla", { estado: 500, tipo: "api_error" }], ["corta la conexión", "corta"]])("si %s se vuelve a pedir, y si sigue así lo dice", async (_, mal) => {
  contestar = [mal, bien("ahora sí")];
  expect((await correr()).texto).toBe("ahora sí");
  contestar = [mal];
  await expect(correr()).rejects.toMatchObject({ codigo: "ia_caida" });
});

it.each<[string, Contesta]>([
  ["la clave no sirve", { estado: 401, tipo: "authentication_error" }], ["la clave no tiene permiso", { estado: 403, tipo: "permission_error" }], ["falta pagar", { estado: 402, tipo: "billing_error" }],
  ["se llegó al límite de gasto del mes", { estado: 429, tipo: "rate_limit_error", codigo: "enforced_spend_limit_reached" }], ["el modelo no existe", { estado: 404, tipo: "not_found_error" }], ["el pedido no es válido", { estado: 400, tipo: "invalid_request_error" }],
])("si %s no promete que se arregla en un rato", async (_, mal) => {
  contestar = [mal];
  const e = await correr().catch((x) => x);
  expect(e.codigo).not.toBe("ia_caida");
  expect(e.message).not.toMatch(/en un rato/);
});

it("un texto que termina en la mitad de un emoji no deja a la IA sin contestar", async () => {
  expect((await correr([{ role: "user", content: "a".repeat(9) + "😀".slice(0, 1) }])).texto).toBe("Hola");
  const usa: Contesta = { estado: 200, cuerpo: { ...(bien().cuerpo as object), content: [{ type: "tool_use", id: "t1", name: "mirar", input: {} }], stop_reason: "tool_use" } };
  contestar = [usa, bien("listo")];
  expect((await correr(undefined, [herramienta({ nombre: "mirar", descripcion: "Mira", esquema: z.object({}), ejecutar: async () => "nota 💜".slice(0, 6) })])).texto).toBe("listo");
});
