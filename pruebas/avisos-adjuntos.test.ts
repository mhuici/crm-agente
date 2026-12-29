import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/n/[negocio]/chats/adjunto/[mensaje]/route";
import { desconectar } from "@/lib/whatsapp/canal";
import { verCharla } from "@/lib/whatsapp/chats";
import { leerTramo } from "@/lib/whatsapp/adjunto";
import { adjuntoDe } from "@/lib/whatsapp/recibir";
import { nombreSeguro, tratar } from "@/lib/whatsapp/tipos";
import config from "../next.config";
import { admin, persona } from "./base";
import { CLAVE, entrante } from "./meta-falsa.mjs";
import { conectado, conMeta, meta } from "./whatsapp";

const sesion = vi.hoisted(() => ({ id: "" }));
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: { getSession: async () => (sesion.id ? { user: { id: sesion.id, name: "X", email: "x@ejemplo.test" } } : null) } }) }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
conMeta();
beforeEach(() => { sesion.id = ""; });

const pedir = (negocio: string, mensaje: string, o: { tramo?: string; bajar?: boolean; corte?: AbortSignal } = {}) =>
  GET(new Request(`http://local/x${o.bajar ? "?bajar=1" : ""}`, { headers: o.tramo ? { Range: o.tramo } : {}, signal: o.corte }), { params: Promise.resolve({ negocio, mensaje }) });
let n = 0;
/** Un cliente manda un archivo. Devuelve con qué pedirlo desde la pantalla. */
async function llega(tipo: string, mime: string, datos: Buffer | null, extra: { filename?: string; tramos?: boolean; dice?: number; numero?: string } = {}) {
  const x = await conectado({ agente: false }), id = `90000${++n}`, { filename, ...archivo } = extra;
  if (datos) meta.archivos[id] = { datos, ...archivo };
  await x.entra(entrante({ type: tipo, [tipo]: { id, mime_type: mime, sha256: "x", url: "https://lookaside.fbsbx.com/x", ...(filename && { filename }) } }));
  const [m] = await x.mensajes();
  sesion.id = x.usuario;
  return { ...x, m, archivo: id, ver: (o?: Parameters<typeof pedir>[2]) => pedir(x.id, m.id, o) };
}
const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());

it("guarda solo cómo pedirlo, no el archivo ni el enlace", async () => {
  const x = await llega("document", "application/pdf", Buffer.from("x"), { filename: "Factura.pdf" });
  expect(x.m.adjunto).toEqual({ id: x.archivo, mime: "application/pdf", nombre: "Factura.pdf" });
  expect((await x.abrir(async (c) => verCharla(c, (await x.charla()).contacto_id)))!.mensajes[0].adjunto).toEqual(x.m.adjunto);
  for (const m of [{ type: "audio", audio: { voice: true } }, { type: "audio", audio: { id: "../../me?fields=x" } }, { type: "audio", audio: { id: "a".repeat(300) } }, { type: "audio", audio: "x" }, { type: "audio" }, { type: "text", text: { body: "x" }, id: "1" }, { type: "location", location: { id: "123" } }, {}]) expect(adjuntoDe(m), JSON.stringify(m)).toBeNull();
  expect(adjuntoDe({ type: "image", image: { id: 123, mime_type: { a: 1 }, filename: "a\0b" } })).toEqual({ id: "123", mime: "", nombre: "ab" });
});

describe("quién lo puede pedir", () => {
  it("solo quien está en ese negocio", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto")), otro = await conectado();
    expect((await x.ver()).status).toBe(200);
    // Alguien de otro negocio, por el suyo y por el ajeno; alguien sin negocio; alguien sin sesión.
    sesion.id = otro.usuario;
    for (const id of [x.id, otro.id, "x"]) { const r = await pedir(id, x.m.id); expect([r.status, await r.text()]).toEqual([404, "Ese archivo no existe o ya no está."]); }
    sesion.id = await persona(); expect((await x.ver()).status).toBe(404);
    sesion.id = ""; expect((await x.ver()).status).toBe(401);
    sesion.id = x.usuario;
    for (const id of ["x", "00000000-0000-0000-0000-000000000000", "' or 1=1"]) expect((await pedir(x.id, id)).status).toBe(404);
    expect(meta.pedidos.filter((p) => p.metodo === "GET")).toHaveLength(2); // los rechazados no llegaron a WhatsApp
  });
  it("lo pide para su número: con la misma clave no se llega al archivo de otro", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto"), { numero: "10000000009999" });
    expect((await x.ver()).status).toBe(410);
    expect(meta.pedidos.at(-1)!.buscar).toEqual({ phone_number_id: x.numero });
  });
  it("un mensaje que escribió el negocio no sirve para pedir archivos", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto"));
    await admin.query("update mensaje set autor = 'persona' where id = $1", [x.m.id]);
    expect((await x.ver()).status).toBe(404);
  });
});

describe("con qué tipo sale", () => {
  it("una foto se ve; lo que puede traer código se baja sin decir qué es", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto")), r = await x.ver();
    expect(Object.fromEntries(r.headers)).toMatchObject({ "content-type": "image/jpeg", "content-disposition": "inline; filename=\"imagen.jpg\"; filename*=UTF-8''imagen.jpg", "x-content-type-options": "nosniff", "content-length": "4", "cross-origin-resource-policy": "same-origin", "cache-control": "private, max-age=3600, no-transform", vary: "Cookie" });
    // Entre las cabeceras de next.config.ts, la última que coincide gana: tiene que ser la que no deja correr nada.
    const ultima = (await config.headers!()).at(-1)!;
    expect([ultima.source, ultima.headers[0].key, ultima.headers[0].value]).toEqual(["/n/:negocio/chats/adjunto/:mensaje", "Content-Security-Policy", expect.stringMatching(/^default-src 'none'.*sandbox$/)]);
    expect((await bytes(r)).toString()).toBe("foto");
    expect((await x.ver({ bajar: true })).headers.get("content-disposition")).toMatch(/^attachment/);

    for (const [tipo, mime, filename] of [["image", "image/svg+xml", undefined], ["document", "text/html", "pagina.html"], ["document", "image/svg+xml", "logo.svg"], ["video", "text/html; charset=utf-8", undefined], ["audio", "application/xhtml+xml", undefined], ["image", "__proto__", undefined], ["image", "", undefined]] as const) {
      const y = await llega(tipo, mime, Buffer.from("<script>alert(1)</script>"), { filename }), z = await y.ver();
      expect([z.status, z.headers.get("content-type"), z.headers.get("content-disposition")?.split(";")[0]], mime).toEqual([200, "application/octet-stream", "attachment"]);
    }
    const doc = await (await llega("document", "application/pdf", Buffer.from("%PDF"), { filename: "Análisis \"final\"\r\nX-Malo: 1.pdf" })).ver();
    expect([doc.headers.get("content-type"), doc.headers.get("x-malo")]).toEqual(["application/pdf", null]);
    expect(doc.headers.get("content-disposition")).toBe("attachment; filename=\"Analisis final X-Malo 1.pdf\"; filename*=UTF-8''An%C3%A1lisis%20final%20X-Malo%201.pdf");
  });
  it("el tipo sale de la lista, aunque el mensaje diga otra cosa", () => {
    expect(tratar("audio", { mime: "Audio/OGG; codecs=opus" })).toMatchObject({ mime: "audio/ogg", clase: "audio" });
    expect(tratar("sticker", { mime: "image/webp" }).clase).toBe("imagen");
    expect(tratar("documento", { mime: "image/jpeg" })).toMatchObject({ mime: "image/jpeg", clase: "archivo" });
    expect(tratar("imagen", { mime: "video/mp4" }).clase).toBe("archivo");
  });
  it("el nombre no engaña ni se sale de la carpeta", () => {
    const nombre = (x: string, mime = "application/pdf", tipo = "documento") => nombreSeguro(x, tipo, { mime });
    expect(nombre("../../etc/passwd")).toBe("passwd.pdf");
    expect(nombre("C:\\Users\\x\\Factura.PDF")).toBe("Factura.PDF");
    expect(nombre("factura.exe")).toBe("factura.exe.pdf");
    expect(nombre("factura\u202Efdp.exe")).toBe("facturafdp.exe.pdf"); // el carácter que da vuelta el texto
    expect(nombre("", "image/jpeg", "imagen")).toBe("imagen.jpg");
    expect(nombre("foto.JPEG", "image/jpeg")).toBe("foto.JPEG");
    for (const x of ["", ".", "..", "///", "\u200b"]) expect(nombre(x)).toBe("archivo.pdf");
    expect(nombre("a".repeat(500)).length).toBeLessThan(100);
    expect(nombre("pagina.html", "text/html")).toBe("pagina.html");
  });
});

describe("por tramos, como lo pide el iPhone", () => {
  const datos = randomBytes(300_000);
  for (const tramos of [false, true]) it(tramos ? "si WhatsApp entrega por tramos, los pasa" : "si WhatsApp manda todo, recorta acá", async () => {
    const x = await llega("audio", "audio/ogg; codecs=opus", datos, { tramos });
    const probar = async (tramo: string, desde: number, hasta: number) => {
      const r = await x.ver({ tramo });
      expect([r.status, r.headers.get("content-range"), r.headers.get("content-length"), r.headers.get("content-type")], tramo).toEqual([206, `bytes ${desde}-${hasta}/${datos.length}`, String(hasta - desde + 1), "audio/ogg"]);
      expect((await bytes(r)).equals(datos.subarray(desde, hasta + 1)), tramo).toBe(true);
    };
    await probar("bytes=0-1", 0, 1); // la primera pregunta de Safari
    await probar("bytes=0-", 0, 299_999); await probar("bytes=70000-200000", 70_000, 200_000); await probar("bytes=299999-", 299_999, 299_999); await probar("bytes=5-9999999", 5, 299_999);
    if (!tramos) await probar("bytes=-100", 299_900, 299_999);
    const entero = await x.ver();
    expect([entero.status, entero.headers.get("accept-ranges"), (await bytes(entero)).equals(datos)]).toEqual([200, "bytes", true]);
  });
  it("un tramo imposible o raro no rompe nada", async () => {
    const x = await llega("audio", "audio/mpeg", datos);
    const r = await x.ver({ tramo: "bytes=300000-" }); expect([r.status, r.headers.get("content-range")]).toEqual([416, "bytes */300000"]);
    for (const tramo of ["bytes=", "bytes=-", "bytes=9-2", "bytes=0-1,5-9", "lineas=1-2", "bytes=a-b"]) { const z = await x.ver({ tramo }); expect(z.status, tramo).toBe(200); await z.body?.cancel(); }
    expect(leerTramo("bytes=0-1", null)).toBeNull();
    expect(leerTramo("bytes=0-0", 1)).toEqual({ desde: 0, hasta: 0 });
    expect([leerTramo("bytes=-0", 10), leerTramo("bytes=0-", 0), leerTramo("bytes=-50", 10)]).toEqual(["fuera", "fuera", { desde: 0, hasta: 9 }]);
  });
});

describe("cuando no se puede", () => {
  const frase = async (r: Response) => [r.status, await r.text(), r.headers.get("cache-control")];
  it("dice claro que ya no está", async () => {
    const x = await llega("image", "image/jpeg", null);
    expect(await frase(await x.ver())).toEqual([410, "Este archivo ya no está. WhatsApp los guarda 7 días.", "no-store"]);
    const y = await llega("image", "image/jpeg", null);
    meta.responder = (p) => (p.ruta === `/${y.archivo}` ? { estado: 200, datos: { url: `${meta.url}/bajar/nada`, file_size: 5 } } : p.ruta === "/bajar/nada" ? { estado: 404, datos: {} } : undefined);
    expect((await y.ver()).status).toBe(410);
  });
  it("si es demasiado grande no lo empieza a bajar", async () => {
    const x = await llega("document", "application/pdf", Buffer.from("x"), { dice: 101 * 1024 * 1024 });
    expect((await x.ver()).status).toBe(413);
    expect(meta.pedidos.some((p) => p.ruta.startsWith("/bajar/"))).toBe(false);
  });
  it("con WhatsApp caído, la clave vencida o sin número lo explica", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto"));
    meta.responder = () => "corta"; expect(await frase(await x.ver())).toEqual([502, "WhatsApp no contestó. Probá de nuevo en un rato.", "no-store"]);
    meta.responder = () => ({ estado: 401, datos: { error: { code: 190 } } }); expect((await frase(await x.ver()))[1]).toContain("venció");
    // La clave no viaja a otro sitio ni sin cifrar.
    for (const url of ["http://malo.test/x", "ftp://x", "nada", undefined]) { meta.responder = () => ({ estado: 200, datos: { url, id: "1" } }); expect((await x.ver()).status, url).toBe(502); }
    meta.responder = null;
    await x.abrir(desconectar);
    expect((await frase(await x.ver()))[1]).toContain("número de WhatsApp conectado");
  });
  it("si se cierra la charla a mitad de camino, deja de bajarlo", async () => {
    const x = await llega("video", "video/mp4", randomBytes(8_000_000)), corte = new AbortController();
    const lector = (await x.ver({ corte: corte.signal })).body!.getReader();
    await lector.read(); corte.abort();
    await expect((async () => { while (!(await lector.read()).done); })()).rejects.toThrow();
  });
  it("no junta el archivo en memoria: si nadie lee, no lo sigue pidiendo", async () => {
    const x = await llega("video", "video/mp4", randomBytes(30_000_000)), antes = process.memoryUsage().arrayBuffers;
    const r = await x.ver(); await new Promise((f) => setTimeout(f, 300));
    expect(process.memoryUsage().arrayBuffers - antes).toBeLessThan(10_000_000);
    await r.body!.cancel();
  });
  it("la clave no aparece en lo que vuelve", async () => {
    const x = await llega("image", "image/jpeg", Buffer.from("foto")), r = await x.ver();
    expect(JSON.stringify([...r.headers])).not.toContain(CLAVE);
  });
});
