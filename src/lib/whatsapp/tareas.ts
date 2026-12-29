import "server-only";
import { avisarPendientes, recordar } from "../avisos/avisar";
import { conSistema, suelta } from "../base";
import { revisarVencidos } from "../mercadopago/cobrar";
import { noSalio, procesar, type Opciones } from "./procesar";
import { seguir } from "./seguimientos";

/** Lo que hace la tarea programada: retoma lo que quedó colgado y hace los seguimientos. Se puede correr dos veces a la vez. */
export async function ponerseAlDia(o: Opciones = {}, limite = 240_000) {
  const hasta = Date.now() + limite, r = { contestadas: 0, sin_confirmar: 0, seguimientos: 0, senas_vencidas: 0, fallas: 0 };
  // Lo que falla en un negocio no frena a los demás.
  const cuidar = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { r.fallas++; console.error("Falló algo de la tarea programada:", e); } };

  const cola = await suelta<{ negocio_id: string; conversacion_id: string }>("select * from conversaciones_pendientes(100)");
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let x; Date.now() < hasta - 60_000 && (x = cola.shift());) {
      const { negocio_id, conversacion_id } = x;
      await cuidar(async () => { if (["contestada", "persona"].includes(await procesar(negocio_id, conversacion_id, { ...o, tiempos: { limite: hasta - 60_000 - Date.now(), ...o.tiempos } }))) r.contestadas++; });
    }
  }));

  for (const x of await suelta<{ negocio_id: string; mensaje_id: string }>("select * from mensajes_sin_confirmar(100)")) await cuidar(() => conSistema(x.negocio_id, async (c) => {
    const error = "No sabemos si salió: se cortó mientras se mandaba.";
    const [m] = await c.q<{ conversacion_id: string; autor: string }>("update mensaje set error = $2 where id = $1 and estado = 'pendiente' and error is null returning conversacion_id, autor", [x.mensaje_id, error]);
    if (!m) return;
    r.sin_confirmar++;
    if (m.autor !== "persona") await noSalio(c, m.conversacion_id, error);
  }));

  for (const { negocio_id } of await suelta<{ negocio_id: string }>("select * from negocios_con_senas_vencidas()")) {
    if (Date.now() > hasta) break;
    await cuidar(async () => { r.senas_vencidas += await revisarVencidos(negocio_id, hasta); });
  }

  for (const { negocio_id } of await suelta<{ negocio_id: string }>("select * from negocios_con_seguimientos()")) {
    if (Date.now() > hasta) break;
    await cuidar(async () => { r.seguimientos += await seguir(negocio_id, hasta); });
  }
  await cuidar(async () => { await suelta("select limpiar_registros()"); });
  await avisarPendientes();
  await recordar();
  // Lo último: si no se anota, la portada avisa que la tarea dejó de correr.
  await cuidar(async () => { await suelta("select anotar_corrida('pendientes', $1)", [r.fallas]); });
  return r;
}
