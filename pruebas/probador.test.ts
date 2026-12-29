import { describe, expect, it } from "vitest";
import { huecos, recursos } from "@/lib/dominio/agenda";
import { leerNegocio } from "@/lib/ia/atencion";
import { armar } from "@/lib/ia/examen-charlas";
import { dia } from "@/lib/fechas";
import { EJEMPLOS } from "../probador/ejemplo";
import { huecos as huecosDeLaPagina } from "../probador/navegador/agenda";
import { abrirCon, leer } from "../probador/navegador/negocio";
import { negocio } from "./base";

const en = (n: number) => dia(new Date(Date.now() + n * 864e5));

describe("la página de prueba", () => {
  it("ofrece los mismos horarios que la agenda de verdad", async () => {
    const a = await negocio("estetica");
    await a.abrir(async (c) => {
      const [r] = await recursos(c), [otra] = await c.q<{ id: string }>("insert into recurso (negocio_id, nombre) values ($1, 'Zoe') returning id", [a.id]);
      const horario = (quien: string, d: number, desde: string, hasta: string) => c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) values ($1, $2, $3, $4, $5)", [a.id, quien, d, desde, hasta]);
      // Cortado al mediodía, dos tramos pegados, uno que no cae justo en el paso y uno que cruza la medianoche.
      for (const d of [1, 2, 3]) { await horario(r.id, d, "09:00", "13:00"); await horario(r.id, d, "15:00", "19:00"); }
      await horario(r.id, 4, "10:10", "12:00"); await horario(r.id, 4, "12:00", "14:00");
      await horario(otra.id, 5, "20:00", "24:00"); await horario(otra.id, 6, "00:00", "02:00"); await horario(otra.id, 1, "11:00", "16:00");
      const servicio = async (nombre: string, minutos: number) => (await c.q<{ id: string }>("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, $2, $3, 1000) returning id", [a.id, nombre, minutos]))[0].id;
      const ids = [await servicio("Corto", 30), await servicio("Largo", 180), await servicio("Solo Zoe", 60)];
      await c.q("insert into servicio_recurso (negocio_id, servicio_id, recurso_id) values ($1, $2, $3)", [a.id, ids[2], otra.id]);
      const n = await leerNegocio(c);
      for (const servicioId of ids) for (const f of [{ desde: en(0), hasta: en(13) }, { desde: en(3), hasta: en(3) }, { desde: en(1), hasta: en(8), recursoId: otra.id }, { desde: en(0), hasta: en(90), limite: 40 }]) {
        const real = await huecos(c, { servicioId, ...f }), pagina = await abrirCon(n)((x) => huecosDeLaPagina(x, { servicioId, ...f }));
        expect(pagina).toEqual(real);
      }
      expect((await huecos(c, { servicioId: ids[1], desde: en(0), hasta: en(13) })).length).toBeGreaterThan(10);
    });
  });
  it.each(EJEMPLOS.map((x) => [x.rubro, x] as const))("el ejemplo de %s se puede usar sin cargar nada, y tiene su examen", async (_, ficha) => {
    const n = leer(ficha), en7 = await abrirCon(n)((c) => huecosDeLaPagina(c, { servicioId: n.servicios[0].id, desde: en(1), hasta: en(7) }));
    expect(ficha.dias).toHaveLength(7);
    expect(n.servicios.every((s) => s.duracion_min > 0)).toBe(true);
    expect(en7.length).toBeGreaterThan(20);
    const casos = armar({ ...n, conLugar: n.servicios[0].id });
    expect(casos.length).toBeGreaterThanOrEqual(14);
    // Lo que se le enseñó y lo que está escrito se pregunta esperando que lo sepa, no que frene.
    expect(casos.filter((x) => ["direccion", "pago"].includes(x.clave) && x.falta)).toEqual([]);
  });
});
