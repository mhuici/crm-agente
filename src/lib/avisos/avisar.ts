import "server-only";
import { conSistema, esUuid, suelta, type Ctx } from "../base";
import { ErrorNegocio } from "../errores";
import { local } from "../fechas";
import { claves, mandarAviso, suscripcionValida, type Suscripcion } from "./push";

/** Condición de SQL sobre `conversacion v`: el agente frenó y nadie contestó, o hay algo sin leer en una charla que no lleva el agente. */
export const ESPERA = "(v.espera_desde is not null and (v.atiende = 'persona' or not (select agente_activo from negocio where id = v.negocio_id)))";
export const MINUTOS_RECORDATORIO = 30, DESDE = 9, HASTA = 21; // el recordatorio respeta estas horas, en la zona del negocio

/** Lo que le llega al aparato. Nunca lleva el nombre del cliente ni lo que escribió: se ve con el celular bloqueado. */
export interface Aviso { titulo: string; texto: string; ir: string; tema: string /* uno nuevo con el mismo tema reemplaza al anterior */ }

type Aparato = Suscripcion & { id: string };
const APARATOS = "select id, direccion, clave, secreto from suscripcion";

async function repartir(negocioId: string, aparatos: Aparato[], avisos: Aviso[]): Promise<number> {
  let salieron = 0;
  const muertos = new Set<string>(), cola = aparatos.flatMap((a) => avisos.map((v) => ({ a, v })));
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let x; (x = cola.shift()); ) {
      const r = await mandarAviso(x.a, x.v, { tema: x.v.tema.replaceAll("-", "") });
      if (r === "salio") salieron++; else if (r === "ya_no_esta") muertos.add(x.a.id);
    }
  }));
  if (muertos.size) await conSistema(negocioId, (c) => c.q("delete from suscripcion where id = any($1)", [[...muertos]]));
  return salieron;
}

/** Nunca lanza: que falle un aviso no puede romper la atención del chat. */
const cuidar = async (fn: () => Promise<number>) => { try { return await fn(); } catch (e) { console.error("Falló un aviso al celular:", e); return 0; } };

const TEXTOS = { freno: "El agente frenó. Alguien espera que le conteste una persona.", escribio: "Te escribieron. Alguien espera tu respuesta." };
/**
 * Manda lo que haya para avisar, de cualquier negocio. Se puede llamar de más y a la vez: cada aviso lo toma uno solo, y sale después de
 * cerrar la transacción. Si se corta en el medio, no se repite: para eso está el recordatorio.
 */
export const avisarPendientes = () => cuidar(async () => {
  if (!claves()) return 0;
  let n = 0;
  for (const { negocio_id: id } of await suelta<{ negocio_id: string }>("select * from negocios_por_avisar()")) n += await cuidar(async () => {
    const d = await conSistema(id, async (c) => ({
      // Lo que quedó de hace rato (por ejemplo, de antes de configurar la clave) ya no es novedad.
      xs: (await c.q<{ contacto_id: string; aviso: keyof typeof TEXTOS; reciente: boolean }>(
        `with x as (select id, aviso from conversacion where aviso is not null order by id for update)
         update conversacion v set aviso = null from x where v.id = x.id returning v.contacto_id, x.aviso, v.aviso_en > now() - interval '1 hour' as reciente`)).filter((x) => x.reciente),
      aparatos: await c.q<Aparato>(APARATOS), nombre: (await c.q<{ nombre: string }>("select nombre from negocio"))[0].nombre,
    }));
    return repartir(id, d.aparatos, d.xs.map((x) => ({ titulo: d.nombre, texto: TEXTOS[x.aviso], ir: `/n/${id}/chats?contacto=${x.contacto_id}`, tema: x.contacto_id })));
  });
  return n;
});

/** Recuerda lo que lleva mucho sin que nadie lo mire: un solo aviso por negocio con todo junto, una vez por espera y a lo sumo uno por hora. */
export const recordar = (ahora = new Date()) => cuidar(async () => {
  if (!claves()) return 0;
  let n = 0;
  for (const { negocio_id: id } of await suelta<{ negocio_id: string }>("select * from negocios_esperando($1)", [MINUTOS_RECORDATORIO])) n += await cuidar(async () => {
    const d = await conSistema(id, async (c) => {
      // Trabar el negocio evita que dos corridas a la vez recuerden cada una la mitad.
      await c.q("select pg_advisory_xact_lock(hashtextextended('recordar:' || $1, 0))", [id]);
      const [g] = await c.q<{ nombre: string; zona: string; hace_poco: boolean }>("select nombre, zona, exists (select 1 from conversacion where recordada_en > now() - interval '1 hour') as hace_poco from negocio");
      const hora = Number(local(ahora, g.zona).slice(11, 13));
      if (g.hace_poco || hora < DESDE || hora >= HASTA) return null;
      const xs = await c.q<{ contacto_id: string }>(
        `update conversacion v set recordada_en = now() where ${ESPERA} and v.espera_desde between now() - interval '2 days' and now() - make_interval(mins => $1)
         and (v.recordada_en is null or v.recordada_en < v.espera_desde) returning v.contacto_id`, [MINUTOS_RECORDATORIO]);
      return { xs, nombre: g.nombre, aparatos: await c.q<Aparato>(APARATOS) };
    });
    if (!d?.xs.length) return 0;
    const una = d.xs.length === 1;
    return repartir(id, d.aparatos, [{ titulo: d.nombre, texto: una ? "Alguien espera respuesta hace más de media hora." : `${d.xs.length} personas esperan respuesta hace más de media hora.`, ir: `/n/${id}/chats${una ? `?contacto=${d.xs[0].contacto_id}` : ""}`, tema: una ? d.xs[0].contacto_id : id }]);
  });
  return n;
});

/** Deja a este aparato avisando de esos negocios y de ningún otro. Sin negocios, no avisa más. */
export async function elegirAvisos(usuarioId: string, s: Suscripcion, negocios: string[]): Promise<void> {
  if (!suscripcionValida(s)) throw new ErrorNegocio("dato_invalido", "Este navegador usa un servicio de avisos que no conocemos. Probá con Chrome, Edge, Firefox o Safari.");
  await suelta("select elegir_avisos($1, $2, $3, $4, $5)", [usuarioId, s.direccion, s.clave, s.secreto, negocios.filter(esUuid)]);
}
export const misAvisos = (usuarioId: string, direccion: string) => suelta<{ negocio_id: string; clave: string; secreto: string }>("select * from mis_avisos($1, $2)", [usuarioId, direccion]);

/** Uno de prueba, solo al aparato de quien lo pide. */
export async function probarAviso(usuarioId: string, direccion: string): Promise<void> {
  const [s] = await misAvisos(usuarioId, direccion);
  if (!s) throw new ErrorNegocio("no_esta", "Los avisos no están prendidos en este aparato.");
  const r = await mandarAviso({ direccion, clave: s.clave, secreto: s.secreto }, { titulo: "Aviso de prueba", texto: "Así te vamos a avisar cuando alguien espere tu respuesta.", ir: "/avisos", tema: "prueba" } satisfies Aviso, { dura: 60 });
  if (r === "ya_no_esta") await suelta("select elegir_avisos($1, $2, $3, $4, '{}')", [usuarioId, direccion, s.clave, s.secreto]);
  if (r !== "salio") throw new ErrorNegocio("avisos", r === "ya_no_esta" ? "Este aparato dejó de recibir avisos. Apagalos y volvé a prenderlos." : "No pudimos mandar el aviso. Probá de nuevo en un rato.");
}

/** Cuántas charlas esperan a una persona. */
export const cuantasEsperan = async (c: Ctx) => (await c.q<{ n: number }>(`select count(*) as n from conversacion v where ${ESPERA}`))[0].n;
