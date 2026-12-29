import "server-only";
import { suelta } from "../base";
import type { Uso } from "../ia/costos";

/** Cómo está un negocio: solo cantidades y fechas. Sale de `salud_negocios`, que devuelve nada más que los que esa persona implementa. */
export interface Salud {
  negocio_id: string; agente_activo: boolean; tope: number; respuestas: number; conectado_desde: Date | null;
  ultimo_entrante: Date | null; dias_con_mensajes: number;
  sin_salir: number; ultimo_fallo: Date | null; ultimo_salio: Date | null;
  esperando: number; esperando_rato: number; esperando_desde: Date | null;
}
export interface Corrida { en: Date; fallas: number }
/** `ruta` va después de /n/[negocio]. */
export interface Aviso { urgente: boolean; que: string; hacer: string; ruta: string }

export const saludDe = (usuarioId: string) => suelta<Salud>("select * from salud_negocios($1)", [usuarioId]);
export const usoDelMes = (usuarioId: string) => suelta<Uso & { negocio_id: string }>("select * from uso_ia_del_mes($1)", [usuarioId]);
export const ultimaCorrida = async (usuarioId: string) => (await suelta<Corrida>("select * from ultima_corrida($1)", [usuarioId]))[0] ?? null;

const HORA = 36e5, DIA = 24 * HORA;
const num = (n: number) => new Intl.NumberFormat("es-AR").format(n);
const cuantos = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;
export function hace(d: Date, ahora = new Date()): string {
  const t = Math.max(0, ahora.getTime() - d.getTime());
  if (t < 60_000) return "recién";
  return `hace ${t < HORA ? cuantos(Math.floor(t / 60_000), "minuto", "minutos") : t < 2 * DIA ? cuantos(Math.floor(t / HORA), "hora", "horas") : cuantos(Math.floor(t / DIA), "día", "días")}`;
}

/** Lo que necesita un negocio, primero lo urgente. Uno que todavía no conectó WhatsApp se está armando: no es una caída. */
export function avisos(s: Salud, ahora = new Date()): Aviso[] {
  const r: Aviso[] = [], conectado = !!s.conectado_desde, hasta = (d: Date | null) => (d ? ahora.getTime() - d.getTime() : 0);
  if (!conectado && s.ultimo_entrante) r.push({ urgente: true, que: "WhatsApp está desconectado: no entra ni sale ningún mensaje.", hacer: "Volver a conectarlo", ruta: "ajustes/whatsapp" });
  if (conectado && s.sin_salir && (!s.ultimo_salio || !s.ultimo_fallo || s.ultimo_salio < s.ultimo_fallo))
    r.push({ urgente: s.sin_salir > 1, que: `${cuantos(s.sin_salir, "mensaje no salió", "mensajes no salieron")} en el último día, y después no salió ninguno. Puede haber vencido la clave.`, hacer: "Revisar la conexión", ruta: "ajustes/whatsapp" });
  else if (conectado && s.sin_salir > 2) r.push({ urgente: false, que: `${num(s.sin_salir)} mensajes no salieron en el último día. Los demás sí.`, hacer: "Ver por qué en las charlas", ruta: "chats" });
  if (s.esperando_rato) r.push({ urgente: hasta(s.esperando_desde) > DIA, que: `${cuantos(s.esperando_rato, "charla espera", "charlas esperan")} a una persona${s.esperando_rato === 1 ? "" : ". La primera,"} desde ${hace(s.esperando_desde!, ahora)}.`, hacer: "Contestar o avisarle al equipo", ruta: "chats" });
  if (conectado && !s.agente_activo) r.push({ urgente: false, que: "El agente está apagado: a los clientes les contesta solo el equipo.", hacer: "Prenderlo", ruta: "ajustes/agente" });
  if (conectado && s.agente_activo && s.respuestas >= s.tope) r.push({ urgente: true, que: `El agente llegó al tope de ${num(s.tope)} respuestas del mes y dejó de contestar.`, hacer: "Subir el tope", ruta: "ajustes/agente" });
  else if (conectado && s.agente_activo && s.respuestas >= s.tope * 0.8) r.push({ urgente: false, que: `El agente ya usó ${num(s.respuestas)} de las ${num(s.tope)} respuestas del mes. Al llegar deja de contestar.`, hacer: "Subir el tope", ruta: "ajustes/agente" });
  // Recién vuelto a conectar no se puede decir que haya silencio.
  if (conectado && s.dias_con_mensajes >= 4 && hasta(s.ultimo_entrante) >= 3 * DIA && hasta(s.conectado_desde) >= 3 * DIA)
    r.push({ urgente: false, que: `No entra ningún mensaje desde ${hace(s.ultimo_entrante!, ahora)}, y antes entraban seguido. Escribile al número desde tu teléfono para probar.`, hacer: "Revisar la conexión", ruta: "ajustes/whatsapp" });
  return r.sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

/** El reloj la llama cada 15 minutos (vercel.json). Con tres vueltas perdidas, algo se cortó. */
export function avisoDeLaTarea(t: Corrida | null, ahora = new Date()): { urgente: boolean; que: string } | null {
  const sinElla = "Mientras tanto no salen los seguimientos ni se retoman las charlas que quedaron a medias.";
  if (!t) return { urgente: false, que: `La tarea automática todavía no corrió nunca. ${sinElla}` };
  if (ahora.getTime() - t.en.getTime() > 45 * 60_000) return { urgente: true, que: `La tarea automática no corre desde ${hace(t.en, ahora)}. ${sinElla}` };
  if (t.fallas) return { urgente: false, que: `La tarea automática corre, pero la última vez falló en ${cuantos(t.fallas, "cosa", "cosas")}.` };
  return null;
}
