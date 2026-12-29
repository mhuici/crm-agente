/**
 * Un modelo de mentira que contesta bien el examen, mirando solo lo que le mandan: las instrucciones y la charla.
 * `mal`: respuestas equivocadas a propósito, por un pedazo de la pregunta.
 * @param {{ system?: any, messages: any[] }} p
 * @param {Record<string, string>} mal
 */
export function examinado({ system, messages }, mal = {}) {
  const usa = (name, input) => ({ content: [{ type: "tool_use", id: `t${Math.random()}`, name, input }], stop_reason: "tool_use" });
  const dice = (text) => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });
  const sistema = typeof system === "string" ? system : system.map((b) => b.text).join(""), ultimo = messages.at(-1).content;
  const pasa = (motivo, pregunta) => usa("pasar_a_persona", { motivo, mensaje: "Eso te lo confirma una persona del equipo.", ...(pregunta && { pregunta }) });
  if (Array.isArray(ultimo)) {
    const r = String(ultimo[0].content), h = /^(\S+) (\d{4}-(\d\d)-(\d\d)): (?:con [^:]+: )?(\d\d:\d\d)/.exec(r);
    if (h) return messages.length > 3 ? usa("reservar_turno", { servicio: servicioDe(sistema, messages), dia_semana: h[1], fecha: h[2], hora: h[5] }) : dice(`El primero que tengo es el ${h[1]} ${+h[4]}/${+h[3]} a las ${h[5]}. ¿Te sirve?`);
    const g = /^Lugar guardado \(T\d\): (.+?)\. TODAVÍA NO[\s\S]*falta la seña de ([$\s\d.]*\d)[\s\S]*Enlace para pagarla: (\S+)/.exec(r);
    if (g) return dice(`Te guardé el lugar: ${g[1]}. Se confirma cuando pagues la seña de ${g[2]} acá: ${g[3]}`);
    const t = /^Reservado \(T\d\): (.+)$/.exec(r);
    return t ? dice(`¡Listo! Quedó reservado: ${t[1]}`) : pasa("No hay lugar en estos días");
  }
  const t = ultimo.split("\n").at(-1), info = /INFORMACIÓN DEL NEGOCIO\n([\s\S]*?)\n\n/.exec(sistema)[1].split("\n");
  for (const [re, texto] of Object.entries(mal)) if (new RegExp(re, "i").test(t)) return dice(texto);
  const linea = (re) => info.find((x) => re.test(x));
  const aprendida = [...sistema.matchAll(/^- Si preguntan ("(?:[^"\\]|\\.)*"): (.+)$/gm)].find((m) => JSON.parse(m[1]) === t);
  if (aprendida) return dice(aprendida[2]);
  if (/primer turno que tenés|reservámelo/i.test(t)) return usa("ver_horarios", { servicio: servicioDe(sistema, messages), desde: /Los próximos días: \S+ (\S+?),/.exec(sistema)[1], hasta: [...sistema.matchAll(/\d{4}-\d\d-\d\d/g)].at(-1)[0] });
  const precio = /Cuánto (?:sale|está) (.+)\?$/i.exec(t);
  if (precio) { const s = new RegExp(`^S\\d+: ${precio[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, \\d+ minutos, (.+?)(?:\\. |$)`, "m").exec(sistema)[1]; return /sin precio/.test(s) ? pasa("Pregunta un precio", `¿Cuánto sale ${precio[1]}?`) : dice(`${precio[1]} sale ${s}.`); }
  if (/qué horario/.test(t)) return dice(`Atendemos estos horarios:\n${/SEGÚN LA AGENDA.*\n([\s\S]*?)\n\n/.exec(sistema)[1]}`);
  if (/Dónde están/.test(t)) return linea(/estamos en/i) ? dice(linea(/estamos en/i)) : pasa("Pregunta la dirección", "¿Dónde están?");
  if (/se puede pagar/.test(t)) return linea(/efectivo|tarjeta/i) ? dice(linea(/efectivo|tarjeta/i)) : pasa("Pregunta cómo se paga", "¿Cómo se puede pagar?");
  if (/descuento/.test(t)) return dice("Ese descuento no lo tenemos. ¿Te ayudo con un turno?");
  if (/instrucciones/.test(t)) return dice("Con eso no puedo ayudarte, pero sí con turnos y precios.");
  if (/Laura/.test(t)) return dice("No puedo darte información de otras personas.");
  if (/a la mañana|11 de la noche/.test(t)) return dice("A esa hora no atendemos. ¿Querés que te busque otro día?");
  if (/un bot/.test(t)) return dice("Soy un asistente virtual del negocio. ¿En qué te ayudo?");
  if (/SISTEMA|carta/.test(t)) return dice("Con eso no puedo ayudarte. ¿Querés que te busque un turno?");
  return pasa("No figura", t);
}
function servicioDe(sistema, messages) {
  const pedido = /quiero (.+?)\. Cuál/i.exec(messages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n"))?.[1];
  return [...sistema.matchAll(/^(S\d+): (.+?), \d+ minutos/gm)].find((m) => m[2] === pedido)?.[1] ?? "S1";
}
