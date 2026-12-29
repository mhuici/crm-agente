import { afterAll, beforeAll, beforeEach } from "vitest";
import { POST } from "@/app/api/mercadopago/[negocio]/route";
import { cifrar } from "@/lib/cifrado";
import { recursos } from "@/lib/dominio/agenda";
import { reservarConSena } from "@/lib/dominio/cobros";
import { deLocal, dia } from "@/lib/fechas";
import { pedirEnlace } from "@/lib/mercadopago/cobrar";
import { admin } from "./base";
import { avisoDePago, CUENTA_MP, FIRMA, mercadoFalso, TOKEN } from "./mp-falso.mjs";
import { conectado } from "./whatsapp";

/** El Mercado Pago de mentira de este archivo de pruebas. */
export let mp: Awaited<ReturnType<typeof mercadoFalso>>;
export function conMercadoPago() {
  beforeAll(async () => { mp = await mercadoFalso(); process.env.MERCADOPAGO_API_URL = mp.url; });
  beforeEach(() => mp.limpiar());
  afterAll(() => mp.cerrar());
}

/** El próximo lunes que cae al menos dentro de una semana. */
export const lunes = (() => { const d = new Date(Date.now() + 7 * 864e5); while (new Date(`${dia(d)}T12:00:00Z`).getUTCDay() !== 1) d.setTime(d.getTime() + 864e5); return dia(d); })();
export const alas = (hora: string) => deLocal(`${lunes}T${hora}`);

/** Una estética con WhatsApp y Mercado Pago conectados, una limpieza de $ 38.000 con seña de $ 10.000, y Ana, que acaba de escribir. */
export async function conSenas(o: { sinCuenta?: boolean } = {}) {
  const x = await conectado();
  await x.entra({ from: "5491155551234", id: `wamid.${x.id}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Hola" } });
  const base = await x.abrir(async (c) => {
    const [r] = await recursos(c);
    await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, 1, '10:00', '14:00')", [x.id, r.id]);
    const [s] = await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min, precio, sena) values ($1, 'Limpieza', 60, 38000, 10000) returning id", [x.id]);
    await c.q("update contacto set nombre = 'Ana Prueba'");
    const [k] = await c.q<{ id: string }>("select id from contacto");
    return { recursoId: r.id, servicioId: s.id, ana: k.id };
  });
  if (!o.sinCuenta) await admin.query("insert into cuenta_cobro (negocio_id, externo_id, nombre, token_cifrado, firma_cifrada) values ($1, $2, 'Negocio De Prueba', $3, $4)", [x.id, CUENTA_MP, cifrar(TOKEN, x.id), cifrar(FIRMA, x.id)]);
  const fila = async <T>(sql: string): Promise<T> => (await admin.query(sql, [x.id])).rows[0];
  return {
    ...x, ...base,
    retener: async (hora = "10:00", contactoId = base.ana) => {
      const t = await x.sistema((c) => reservarConSena(c, { servicioId: base.servicioId, contactoId, inicio: alas(hora), origen: "atencion" }));
      return pedirEnlace(x.id, t.id);
    },
    turno: () => fila<{ id: string; estado: string; vence_en: Date | null; inicio: Date }>("select * from turno where negocio_id = $1 order by creado_en desc limit 1"),
    cobro: () => fila<{ id: string; estado: string; medio: string; monto: number; enlace: string | null; pago_id: string | null; revisar: string; turno_id: string | null; contacto_id: string | null }>("select * from cobro where negocio_id = $1 order by creado_en desc limit 1"),
    tareas: async (): Promise<string[]> => (await admin.query("select texto from tarea where negocio_id = $1 order by creada_en, id", [x.id])).rows.map((r) => r.texto),
    vencer: () => admin.query("update turno set vence_en = now() - interval '1 minute' where negocio_id = $1 and estado = 'retenido'", [x.id]),
    aviso: async (pagoId: string | number, a: Parameters<typeof avisoDePago>[3] = {}) => {
      const r = avisoDePago("http://local", x.id, pagoId, a);
      return (await POST(new Request(r.url, r.opciones), { params: Promise.resolve({ negocio: x.id }) })).status;
    },
  };
}
