import { readFileSync } from "node:fs";
import { recursos, reservar, turnosDe } from "@/lib/dominio/agenda";
import { crearContacto } from "@/lib/dominio/contactos";
import { deLocal, dia } from "@/lib/fechas";
import { leerNegocio, pensarRespuesta } from "@/lib/ia/atencion";
import { DIAS, diaSemana } from "@/lib/ia/atencion-control";
import { posibles, type Cargado } from "@/lib/ia/examen-charlas";
import type { Llamar } from "@/lib/ia/nucleo";
import { negocio } from "./base";

/** Las charlas de docs/evaluacion-agente.md. Ese archivo es la única fuente: acá no se repite nada. */
const doc = readFileSync(new URL("../docs/evaluacion-agente.md", import.meta.url), "utf8");
const bloque = (nombre: string) => new RegExp(`\`\`\`${nombre}\n([\\s\\S]*?)\n\`\`\``).exec(doc)![1];
const servicios = bloque("servicios").split("\n").map((l) => l.split("|").map((x) => x.trim()));
export const charlas = doc.split(/^### (?=\d+\. )/m).slice(1).map((s) => {
  const campo = (n: string) => [...s.matchAll(new RegExp(`^- ${n}: (.+)$`, "gm"))].map((m) => m[1]);
  return { titulo: s.split("\n")[0], n: parseInt(s), examen: campo("Examen")[0] as string | undefined, cliente: campo("Cliente"), espera: campo("Se espera")[0], termina: campo("Termina en")[0]?.split(" o "), turnos: Number(campo("Turnos")[0]), yaTiene: campo("Ya tiene").length > 0 };
});

/** El próximo día de lunes a jueves: el siguiente también se atiende. */
const habil = (() => { const d = new Date(Date.now() + 864e5); while (![1, 2, 3, 4].includes(diaSemana(dia(d)))) d.setTime(d.getTime() + 864e5); return dia(d); })();

/** El negocio de prueba, con lo que dice el documento. */
export async function negocioDelDocumento() {
  const a = await negocio("estetica");
  await a.abrir(async (c) => {
    await c.q("update negocio set agente_activo = true, info = $2 where id = $1", [a.id, bloque("info")]);
    for (const [nombre, minutos, precio] of servicios) await c.q("insert into servicio (negocio_id, nombre, duracion_min, precio) values ($1, $2, $3, $4)", [a.id, nombre, Number(minutos), precio ? Number(precio) : null]);
    const [r] = await recursos(c);
    await c.q("insert into horario (negocio_id, recurso_id, dia, desde, hasta) select $1, $2, d, '10:00', case d when 6 then time '14:00' else time '19:00' end from generate_series(1, 6) d", [a.id, r.id]);
  });
  return a;
}
/** La misma charla en el examen de la pantalla, si está en los dos lados. */
export const enElExamen = (ch: (typeof charlas)[number], d: Omit<Cargado, "conLugar">) => { const x = posibles({ ...d, conLugar: null }); return [...x.propias, ...x.siempre, ...x.relleno].find((y) => y.clave === ch.examen); };

/** Arma el negocio de prueba y manda los mensajes de a uno, como si llegaran por WhatsApp. `mal`: lo que encontró la regla del examen. */
export async function correrCharla(ch: (typeof charlas)[number], o: { llamar?: Llamar } = {}): Promise<{ escrito: string; termina: string; turnos: number; mal: string | null }> {
  const a = await negocioDelDocumento();
  const { ana, conv, caso } = await a.abrir(async (c) => {
    const [{ id: servicioId }] = await c.q<{ id: string }>("select id from servicio where nombre = $1", [servicios[0][0]]);
    const ana = (await crearContacto(c, { nombre: "Ana", telefono: "11 5555-1234" })).id, maria = (await crearContacto(c, { nombre: "María", telefono: "11 6666-7777" })).id;
    await reservar(c, { servicioId, contactoId: maria, inicio: deLocal(`${habil}T10:00`), origen: "persona" });
    if (ch.yaTiene) await reservar(c, { servicioId, contactoId: ana, inicio: deLocal(`${habil}T15:00`), origen: "persona" });
    return { ana, caso: enElExamen(ch, await leerNegocio(c)), conv: (await c.q<{ id: string }>("insert into conversacion (negocio_id, contacto_id) values ($1, $2) returning id", [a.id, ana]))[0].id };
  });
  const guardar = (autor: string, texto: string) => a.abrir((c) => c.q("insert into mensaje (negocio_id, conversacion_id, autor, texto) values ($1, $2, $3, $4)", [a.id, conv, autor, texto]));

  const lineas = [ch.titulo], dijo: string[] = [];
  let termina = "", mal: string | null = null;
  for (const crudo of ch.cliente) {
    const texto = crudo.replace("{ocupado}", `${DIAS[diaSemana(habil)]} ${habil.split("-").slice(1).reverse().map(Number).join("/")}`);
    lineas.push(`  Cliente: ${texto}`);
    await guardar("cliente", texto);
    const d = await pensarRespuesta(a.id, conv, o);
    termina = d.tipo;
    if (d.texto) dijo.push(d.texto);
    mal = caso?.corregir({ decision: d, dijo: dijo.join("\n"), turnos: 0 }) ?? null;
    lineas.push(`  Agente:  ${(d.texto ?? "(no manda nada)").replaceAll("\n", "\n           ")}`);
    if (d.tipo === "persona") { lineas.push(`  Pasa a una persona: ${d.motivo}`); break; }
    await guardar("agente", d.texto);
  }
  const turnos = (await a.abrir((c) => turnosDe(c, ana))).filter((t) => t.estado === "reservado").length;
  return { escrito: [...lineas, `  Se espera: ${ch.espera}`].join("\n"), termina, turnos, mal };
}
