import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as reloj } from "@/app/api/tareas/pendientes/route";
import { POST as pagos } from "@/app/api/mercadopago/[negocio]/route";
import { GET as verificar, POST as mensajes } from "@/app/api/whatsapp/route";
import { admin, negocio } from "./base";
import { conMercadoPago, conSenas, mp } from "./cobros";
import { aviso, entrante, firmar } from "./meta-falsa.mjs";
import { avisoDePago } from "./mp-falso.mjs";
import { foto } from "./roto-mundo";
import { conectado, conMeta } from "./whatsapp";

vi.mock("next/server", () => ({ after: () => {} }));
conMeta();
conMercadoPago();
afterEach(() => vi.unstubAllEnvs());

const mandar = (cuerpo: string, firma: string | null = firmar(cuerpo)) => mensajes(new Request("http://local/api/whatsapp", { method: "POST", body: cuerpo, headers: firma === null ? {} : { "x-hub-signature-256": firma } }));

describe("las puertas de internet", () => {
  it("sin la clave configurada en el servidor están cerradas, no abiertas", async () => {
    for (const k of ["WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "CRON_SECRET"]) vi.stubEnv(k, "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cuerpo = JSON.stringify(aviso({ mensajes: [entrante("hola")] }));
    for (const f of [null, "", "sha256=", firmar(cuerpo, ""), firmar(cuerpo, "undefined")]) expect((await mandar(cuerpo, f)).status).toBe(503);
    for (const t of ["", "undefined", "null"]) expect(verificar(new Request(`http://local/?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=1`)).status).toBe(403);
    for (const a of ["", "Bearer", "Bearer ", "Bearer undefined"]) expect((await reloj(new Request("http://local/", { headers: { authorization: a } }))).status).toBe(401);
  });

  it("un mensaje de WhatsApp firmado con otra clave, sin firma o cambiado en el camino no entra", async () => {
    const x = await conectado(), cuerpo = JSON.stringify(aviso({ mensajes: [entrante("hola")], numero: x.numero })), buena = firmar(cuerpo);
    for (const f of [null, "", "sha256=", buena.slice(7), buena.slice(0, -1), `${buena}0`, buena.toUpperCase(), firmar(cuerpo, "otra"), firmar(`${cuerpo} `), "sha256=ñ".normalize("NFD").replace(/[^\x20-\x7e]/g, ""), "x".repeat(8000)]) expect((await mandar(cuerpo, f)).status, String(f).slice(0, 80)).toBe(401);
    expect((await mandar(cuerpo.replace("hola", "chau"), buena)).status).toBe(401);
    expect(await x.mensajes()).toEqual([]);
  });

  it("un archivo con un nombre muy largo y un emoji justo donde se corta no se pierde", async () => {
    const x = await conectado();
    const m = [entrante({ type: "document", document: { id: "1", mime_type: "application/pdf", sha256: "x", filename: `${"a".repeat(199)}😀.pdf` } }), entrante("hola \ud83d")];
    expect((await mandar(JSON.stringify(aviso({ mensajes: m, numero: x.numero, nombre: `${"a".repeat(119)}😀` })))).status).toBe(200);
    expect((await x.mensajes()).map((y) => y.tipo).sort()).toEqual(["documento", "texto"]);
  });

  it("el aviso de un pago, firmado por un negocio, no mueve el turno de otro aunque compartan la cuenta de Mercado Pago", async () => {
    const a = await conSenas(), b = await conSenas(); await b.retener();
    const pago = mp.paga((await b.cobro()).id, 10000), antes = await foto(b.id);
    expect(await a.aviso(pago.id)).toBe(200);
    const deA = avisoDePago("http://local", b.id, pago.id, { firma: "la-clave-de-otro-negocio-distinto" });
    expect((await pagos(new Request(deA.url, deA.opciones), { params: Promise.resolve({ negocio: b.id }) })).status).toBe(401);
    expect(await foto(b.id)).toEqual(antes);
    expect((await a.turno())).toBeUndefined();
  });

  it("no se puede averiguar qué negocios existen ni cuáles cobran: todos contestan igual", async () => {
    const con = await conSenas(), sin = await negocio();
    const r = await Promise.all([con.id, sin.id, randomUUID(), "no-es-un-id", "\0"].map(async (n) => {
      const x = avisoDePago("http://local", "x", "123", { firma: "cualquiera" }), y = await pagos(new Request(x.url, x.opciones), { params: Promise.resolve({ negocio: n }) });
      return [y.status, await y.text(), [...y.headers.keys()]];
    }));
    expect(new Set(r.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(r[0][0]).toBe(401);
  });

  it("repetir un aviso viejo de un pago, con otro cuerpo, no cambia nada", async () => {
    const x = await conSenas(); await x.retener();
    const pago = mp.paga((await x.cobro()).id, 10000), r = avisoDePago("http://local", x.id, pago.id), otra = () => pagos(new Request(r.url, r.opciones), { params: Promise.resolve({ negocio: x.id }) });
    expect((await otra()).status).toBe(200);
    const antes = await foto(x.id);
    r.opciones.body = JSON.stringify({ type: "payment", data: { id: "999" }, action: "payment.refunded" });
    for (let i = 0; i < 3; i++) expect((await otra()).status).toBe(200);
    expect(await foto(x.id)).toEqual(antes);
    expect((await admin.query("select count(*)::int as n from cobro where negocio_id = $1", [x.id])).rows[0].n).toBe(1);
  });
});
