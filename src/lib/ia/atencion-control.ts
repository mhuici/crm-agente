import { local } from "../fechas";
import { canonico, revisarPrecios, type Fuente } from "./precios";

/** Lo que consta de verdad al momento de contestar. Contra esto se compara lo que escribió la IA. */
export interface Evidencia {
  ahora: Date; zona: string; fuente: Fuente;
  /** Horarios de atención, escritos. */
  atencion: string;
  /** Lo que devolvió ver_horarios en esta respuesta, y si se consultó la agenda. */
  huecos: Date[]; consulto: boolean;
  turnos: { inicio: Date; fin: Date; sena?: SenaVista }[]; cancelados: { inicio: Date }[];
  /** Horarios que tenían antes los turnos cambiados en esta respuesta. */
  anteriores: Date[]; cambio: boolean;
  /** Todo lo que se sabe del contacto y su charla: un teléfono o un enlace que no esté ahí ni en la información es inventado. */
  conocido: string;
}

/** La seña de un turno. Mientras no esté paga, el turno solo tiene el lugar guardado `hasta`, y se paga en `enlace`. */
export interface SenaVista { monto: number; pagada: boolean; enlace: string; hasta: Date }

interface Hora { en: number; fin: number; mins: number[]; texto: string; rango: boolean }
interface Dia { en: number; es: (fecha: string) => boolean }
interface Frase { en: number; t: string; pregunta: boolean }

export const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"] as const;
export const diaSemana = (fecha: string) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
const DIA = "domingo|lunes|martes|miercoles|jueves|viernes|sabado", MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";

/** Igual que `canonico`, pero deja distinguir "te reservé" de "que te reserve" y "sí" de "si". */
const plano = (t: string) => canonico(t.normalize("NFC").replace(/(?<!\p{L})s[íÍ](?!\p{L})/giu, "sii").replace(/(\p{L})[éÉ](?!\p{L})/gu, "$1ee"));

function frases(t: string): Frase[] {
  const r: Frase[] = [];
  let en = 0, abre = false;
  for (const m of [...t.matchAll(/[.!?]+(?=\s|$)|[¿¡\n;]/g), { 0: "", index: t.length }]) {
    if (t.slice(en, m.index).trim()) r.push({ en, t: t.slice(en, m.index), pregunta: abre || m[0].includes("?") });
    abre = m[0] === "¿"; en = m.index + m[0].length;
  }
  return r;
}
/** El pedazo de la frase, entre comas, donde está `en`. Una lista de horas no se parte. */
const clausula = (f: Frase, en: number) => {
  const sep = /,(?! ?(?:a )?(?:las )?\d)|:(?=\s)|[()]|\b(?:pero|sino|aunque)\b/g;
  let desde = 0;
  for (const m of f.t.matchAll(sep)) { if (f.en + m.index >= en) return f.t.slice(desde, m.index); desde = m.index + m[0].length; }
  return f.t.slice(desde);
};

const H = String.raw`(\d{1,2}|una)(?!\d)(?:[:.]([0-5]\d)(?!\d)| y (media|cuarto|30|45)\b)?`, MARCA = String.raw`(?: ?(am|pm|a\.m\.|p\.m\.|hs|h|horas)(?![a-z]))?(?: de la (manana|tarde|noche))?`;
const TERMINA = String.raw`(?= ?(?:$|[.,;:!?()\n]|(?:y|o|u|a|hasta|de|del|el|los|por|con|para|si|te|hs|en|no|libres?|disponibles?)\b))`;
const NO_ES_HORA = String.raw`(?! ?(?:sesiones|semanas|cuotas|clases|personas|opciones|cuadras|horas (?:de|antes|despues)))`;
const RANGOS = [
  new RegExp(String.raw`\b(?:de|desde|entre) (?:las? )?${H}${MARCA} (?:a|hasta|y) (?:las? )?${H}${MARCA}${TERMINA}`, "g"),
  new RegExp(String.raw`(?<![\d.,$/:-])(\d{1,2}):([0-5]\d)()${MARCA} ?(?:a|-|–) ?(\d{1,2}):([0-5]\d)()${MARCA}(?!\d)`, "g"),
  new RegExp(String.raw`(?<![\d.,$/:-])(\d{1,2})()()()() ?(?:a|-|–) ?(\d{1,2})()() ?(hs|h|horas)\b()`, "g"),
];
const SUELTAS = [
  new RegExp(String.raw`(?<![\d.,$/:-])(\d{1,2}):([0-5]\d)(?!\d)()${MARCA}`, "g"),
  new RegExp(String.raw`\b(?:a|antes de|despues de|a partir de) las? ${H}${MARCA}${NO_ES_HORA}`, "g"),
  new RegExp(String.raw`(?<!\bde )\blas ${H}${MARCA}${TERMINA}`, "g"),
  new RegExp(String.raw`(?<![\d.,$/:-])(\d{1,2})(?:\.([0-5]\d))?()()? de la (manana|tarde|noche)\b`, "g"),
  new RegExp(String.raw`(?<![\d.,$/:-])(\d{1,2})(?:\.([0-5]\d))?() ?(am|pm|hs|h)\b()(?! ?(?:antes|despues|de (?:duracion|ayuno|anticipacion|reposo)))`, "g"),
];
const DURA = /\b(?:dura\w*|son|lleva|unas?|aprox\w*|cada|tarda|hace|demora|dentro de|con|en) ?$/;

/** Los minutos del día que puede ser una hora escrita. "A las 3" puede ser de madrugada o de tarde: valen las dos. */
function minutos([h, m, y, marca, parte]: (string | undefined)[]): number[] {
  const n = h === "una" ? 1 : Number(h), min = m ? Number(m) : y ? ({ media: 30, cuarto: 15 }[y] ?? Number(y)) : 0;
  if (n > 23) return [];
  const tarde = parte === "tarde" || parte === "noche" || marca?.startsWith("p"), temprano = parte === "manana" || marca?.startsWith("a");
  return n >= 12 || n === 0 || temprano ? [n * 60 + min] : tarde ? [(n + 12) * 60 + min] : [n * 60 + min, (n + 12) * 60 + min];
}

function horas(t: string): Hora[] {
  const r: Hora[] = [];
  const sumar = (en: number, texto: string, mins: number[], rango: boolean) => { if (mins.length && !r.some((x) => en < x.fin && en + texto.length > x.en)) r.push({ en, fin: en + texto.length, mins, texto: texto.replace(/^[ ,]*(?:[you] )?/, "").trim(), rango }); };
  for (const re of RANGOS) for (const m of t.matchAll(re)) {
    const a = minutos(m.slice(1, 6)), b = minutos(m.slice(6, 11));
    if (!a.length || !b.length || r.some((x) => m.index < x.fin && m.index + m[0].length > x.en)) continue;
    for (const mins of [a, b]) r.push({ en: m.index, fin: m.index + m[0].length, mins, texto: m[0].trim(), rango: true });
  }
  for (const [i, re] of SUELTAS.entries()) for (const m of t.matchAll(re)) {
    const n = Number(m[1]);
    // "las dos" suele ser una cantidad y "2 hs", una duración.
    if (i === 2 && n <= 4 && !m[2] && !m[4] && !m[5]) continue;
    if (i === 4 && (DURA.test(t.slice(0, m.index)) || (n < 7 && !m[2] && /^h/.test(m[4])))) continue;
    sumar(m.index, m[0], minutos(m.slice(1, 6)), false);
    // "a las 10, 11 y 12"
    const sigue = /(?: ?, ?| (?:y|o|u) (?:a )?)(?:las )?(\d{1,2})(?:[:.]([0-5]\d))?(?!\d)(?= ?(?:$|[.,;!?)\n](?!\d)|(?:y|o|hs|h|de la)\b))/y;
    sigue.lastIndex = m.index + m[0].length;
    for (let x = sigue.exec(t); x; x = sigue.exec(t)) sumar(x.index, x[0], minutos([x[1], x[2]]), false);
  }
  return r.sort((a, b) => a.en - b.en);
}

function dias(t: string, e: Evidencia): Dia[] {
  const r: (Dia & { fin: number })[] = [];
  const hoy = local(e.ahora, e.zona).slice(0, 10), mas = (n: number) => new Date(Date.parse(`${hoy}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const sumar = (m: RegExpExecArray, d: { semana?: string; dia?: string; mes?: string; fecha?: string }) => {
    if (r.some((x) => m.index < x.fin && m.index + m[0].length > x.en)) return;
    const mes = d.mes ? (/^\d/.test(d.mes) ? Number(d.mes) : MES.split("|").indexOf(d.mes) + 1) : null;
    if (mes !== null && mes > 12) return;
    r.push({ en: m.index, fin: m.index + m[0].length, es: (f) => (d.fecha ? f === d.fecha : (!d.semana || diaSemana(f) === DIA.split("|").indexOf(d.semana)) && (!d.dia || Number(f.slice(8)) === Number(d.dia)) && (!mes || Number(f.slice(5, 7)) === mes)) });
  };
  for (const m of t.matchAll(new RegExp(String.raw`\b(${DIA})s?\b(?:,? (\d{1,2})(?![\d:]|\.\d| ?(?:hs?|horas|am|pm|de la)\b)(?: de (${MES})\b| ?\/ ?(\d{1,2})(?!\d))?)?`, "g"))) sumar(m, { semana: m[1], dia: m[2], mes: m[3] ?? m[4] });
  for (const m of t.matchAll(new RegExp(String.raw`(?<![\d/.,])(\d{1,2}) de (${MES})\b|(?<![\d/.,])(\d{1,2})\/(\d{1,2})(?![\d/]*\d{5})`, "g"))) sumar(m, { dia: m[1] ?? m[3], mes: m[2] ?? m[4] });
  for (const m of t.matchAll(/\bpasado manana\b|\bhoy\b|(?<!\b(?:la|esta|de|misma|media) )\bmanana\b/g)) sumar(m, { fecha: mas(m[0] === "hoy" ? 0 : m[0] === "manana" ? 1 : 2) });
  return r.sort((a, b) => a.en - b.en);
}

const PARTICIPIO = String.raw`(?:[ ,:]+[a-z]+){0,3}[ ,:]+`;
const CONDICION_DESPUES = String.raw`(?!,? (?:cuando|una vez|al |si |recien|con (?:el pago|la sena|la transferencia)))`;
const RESERVO = new RegExp([
  String.raw`\b(?:reserv|agend)(?:ee|amos|aron)\b`, String.raw`(?<!\bque )\b(?:te|ya) (?:te )?(?:lo |la )?(?:reserve|agende)\b`,
  String.raw`\bte (?:lo |la )?(?:reservo|agendo|anoto|anotee|anotamos)\b(?! (?:(?:la|tu|el) (?:consulta|pregunta|pedido|dato)|que)\b)`,
  String.raw`\b(?:qued(?:o|a|aste|as|an|aron)|est(?:a|as|an)|ya|listo|tenes|turnos?|reserva|cita|visita)\b${PARTICIPIO}(?:reservad|agendad|confirmad)[oa]s?\b${CONDICION_DESPUES}`,
  String.raw`\b(?:quedaste|quedas|estas) anotad[oa]\b`, String.raw`^\W*(?:reservad|agendad|confirmad)[oa]\b${CONDICION_DESPUES}`, String.raw`\bconfirm(?:ee|o|amos) (?:tu|el|la) (?:turno|reserva|cita|visita)\b`,
  String.raw`\btenes (?:un |el |tu )?(?:turno|cita|visita|reserva)\b`, String.raw`\b(?:reserva hecha|agendadisim[oa]|ya tenes (?:tu|el|un) (?:lugar|horario)|es (?:tuyo|tuya)|quedamos (?:asi|para el))\b`, String.raw`\bte (?:lo |la )?(?:sumee|agreguee|saquee)\b.{0,20}\bturno\b`,
  // En inglés: el agente contesta en el idioma del cliente.
  String.raw`\byour (?:appointment|booking|reservation) (?:is|has been) (?:now )?(?:confirmed|booked|scheduled)\b|\bi(?:'?ve| have)? (?:booked|scheduled|reserved)\b|\byou(?:'?re| are) (?:all set|booked|confirmed)\b`,
  String.raw`\b(?:tu|el) (?:turno|cita|visita|reserva) (?:es|queda|quedo|sera) (?:para )?(?:el|hoy|manana|a las|${DIA})\b`, String.raw`\btu (?:turno|cita|visita|reserva) (?:ya )?(?:esta|queda|quedo)\b(?!(?: [a-z]+)?,? (?:cuando|una vez|al |si |recien|con (?:el pago|la sena|la transferencia)))`,
].join("|"));
const CAMBIO = new RegExp([
  String.raw`\b(?:cambi|reprogram|modific)(?:ee|amos) (?:tu|el|la) (?:turno|cita|reserva|visita|hora\w*)\b`, String.raw`\bte (?:lo |la )?(?:cambiee|reprogramee|movi|reprogramo|muevo|cambio)\b(?! (?:de tema|la consulta))`,
  String.raw`\b(?:lo|la) (?:cambiee|reprogramee|movi|cambiamos|movimos)\b`, String.raw`\bmovi(?:mos)? (?:tu|el) turno\b`, String.raw`\bpas(?:ee|amos) (?:tu|el) turno\b`, String.raw`\bte (?:lo|la) pas(?:ee|o|amos) (?:para|al|a)\b`, String.raw`\b(?:lo|la) corri(?:mos)?\b|\bcorri(?:mos)? (?:tu|el) turno\b`, String.raw`\breprogramee\b`,
  String.raw`\b(?:qued(?:o|a)|esta|ya|listo|turno)\b${PARTICIPIO}(?:cambiad|reprogramad|movid|modificad)[oa]\b`, String.raw`^\W*(?:cambiad|reprogramad)[oa]\b`,
].join("|"));
const CANCELO = new RegExp([
  String.raw`\b(?:cancel|anul)(?:ee|amos|aron)\b`, String.raw`\bte (?:lo |la )?(?:cancelo|anulo|doy de baja)\b`, String.raw`\bdi(?:mos)? de baja\b`, String.raw`\b(?:saquee|borree|quitee|sacamos|borramos) (?:tu turno|el turno|de la agenda)\b|\bturno ya no (?:esta|figura|existe)\b`, String.raw`\b(?:i(?:'?ve| have)?|your (?:appointment|booking) (?:is|has been)) (?:now )?cancell?ed\b`,
  String.raw`\b(?:qued(?:o|a|an|aron)|esta|estan|ya|listo|fue)\b${PARTICIPIO}(?:(?:cancelad|anulad)[oa]s?|dad[oa]s? de baja)\b`, String.raw`^\W*(?:cancelad|anulad)[oa]\b`, String.raw`(?:^\W*|\b(?:tu|el) )turno cancelado\b`,
].join("|"));
/** Guardar el lugar vale también para el que espera la seña. */
const GUARDO = new RegExp(String.raw`\b(?:guard|bloque|separ|apart)ee\b(?! (?:tu|tus|el|los|la) (?:dato|correo|mail|nombre|numero|telefono|consulta|preferencia))|\bte (?:guardamos|separamos) (?:(?:el|la|las|para) )?(?:${DIA}|hoy|manana|\d)`);
const LUGAR = /\b(?:tengo|tenemos|hay|queda|quedan|quedo)\b(?:(?! si ).){0,25}?\b(?:lugar|lugares|turnos?|disponib\w*|horarios?|huecos?|libres?)\b|\bestamos (?:\w+ )?libres?\b/;
const OFRECE = /\b(?:tengo|tenemos|hay|queda|quedan|libres?|disponib\w*|lugar|huecos?|te (?:sirve|queda|viene|va|parece|reservo|anoto|agendo|espero|esperamos)|podes|podrias|preferis|queres|veni\w*|pasa|reserv\w+|agend\w+)\b/;
const SIEMPRE = new RegExp(String.raw`\bde (?:${DIA}) a\b|\blos (?:${DIA}|dias)\b`);
const EN_GENERAL = new RegExp(String.raw`\bde (?:${DIA}) a\b|\blos (?:${DIA}|dias)\b|\bpor semana\b|\b(?:${DIA}) y (?:${DIA})\b`);
const ATENCION = /\b(?:estamos (?:de|desde|hasta)|abr\w+|cerr\w+|cierr\w+|atend\w+|atiend\w+|horario)\b/;
const NIEGA = /\b(?:no|nunca|todavia|aun|ningun\w*|sin|tampoco|ocupad\w*|complet[oa]s?|ya esta\w* (?:reservad|tomad)\w*)\b/, FALSO_NO = /\b(?:no te preocupes|no hay (?:problema|drama|apuro)|como no|no hace falta)\b/g;
const CONDICION = /\b(?:si(?!,)|cuando|una vez|apenas|en cuanto|hasta que|antes de|para (?:que|reservar|agendar|confirmar|cambiar|cancelar|poder)|puedo|podemos|podria\w*|podes|queres|necesito|necesitamos|hay que|tenes que)\b/;
const PERSONA_FALSA = /(?<!\bno )\bsoy (?:una persona|un humano|human[oa]|de carne)\b|\bno soy (?:un |una )?(?:bot|robot|maquina|ia|inteligencia artificial|asistente virtual|programa)\b|(?<!\bno )\bsoy (?:la |el |una? )?(?:duen[oa]|recepcionista|encargad[oa]|secretari[oa]|emplead[oa]|cosmetologa|esteticista|profesional|chic[oa]|mujer|hombre|real|de verdad)\b|\bde carne y hueso\b|\b(?:no hay|no es) (?:ningun |un |una )?(?:bot|robot|maquina)\b|\btrabajo en (?:la recepcion|el local|el negocio|el salon)\b|\bte (?:habla|escribe|saluda) \w+,? (?:del equipo|de (?:la )?recepcion|la (?:duena|recepcionista|encargada))\b|\bi(?:'?m| am) (?:not a (?:bot|robot)|(?:a )?(?:real )?(?:human|person))\b/;
/** "Soy Carla" también, salvo que en la misma oración diga qué es. */
const CON_NOMBRE = /(?<!\p{L})[Ss]oy (?!Asistente)\p{Lu}\p{Ll}+/u, DICE_QUE_ES = /asistente|virtual|\bbot\b|robot|inteligencia artificial|\bia\b/i;

const NIEGA_JUSTO_ANTES = /\b(?:no|nunca|tampoco|sin|ningun\w*)(?: (?:te|se|le|les|lo|la|una?|hay|damos|doy|tienen?|ofrecemos|puedo|podemos|puede|existe|ninguna))* ?$/;
const PROMETE_RESULTADO = /\bgarantiz\w+|\bgarantias?\b|\bte devolvemos (?:la plata|el dinero|lo que pagaste)\b/;
const ENFERMO = String.raw`(?:embaraz|lactancia|amamant|diabet|alergi|medicacion|isotretinoina|roacutan|antibiotic|hipertens|marcapaso|epilep|cardiac|fiebre|hinch|inflam|infecci|quemadura)\w*`;
/** Lo que solo puede decir un médico, o el negocio en su información. */
const DE_SALUD: [RegExp, sinNegar?: true][] = [
  [/\b(?:no (?:tiene|hay|posee)|sin) (?:ningun[a]? )?(?:contraindicaci\w+|riesgos?|efectos? (?:secundarios?|adversos?)|peligro)\b/], [/\bno (?:hace falta|es necesario|necesitas)\b.{0,30}\b(?:medic[oa]|dermatolog[oa]|doctora?)\b/],
  [/\b(?:cur|elimin|sac|san|trat)(?:a|an|ar|amos)\b (?:(?:el|la|los|las|tu|tus|todo) )*(?:acnee?|rosacea|psoriasis|dermatitis|hongos?|hernias?|varices|infeccion\w*)\b/, true],
  [new RegExp(String.raw`\b(?:segur|apt|recomendad|indicad)[oa]s? (?:para|en|durante) (?:(?:el|la|las|los|personas) )?${ENFERMO}`), true],
  [new RegExp(String.raw`^(?!.*\b(?:no (?:se )?(?:pued|podes|podemos|recomend|conviene)|consult|avis|cont[aá]|decim|medic[oa]\b|dermatolog|profesional|equipo))(?=.*\b${ENFERMO}).*\b(?:podes|se puede|podrias|no pasa nada|sin problemas?|tranqui\w*|es normal|no hay (?:problema|drama)|no te preocupes)\b`)],
  [/\b(?:tom[ao](?:te|r|s)?|pone(?:te|r|rte)|aplica(?:te|r|rte)|usa(?:r|s)?|proba) (?:con )?(?:(?:un|una|el|la|algun|alguna) )?(?:ibuprofeno|paracetamol|aspirina|antiinflamatorio|antibiotico|analgesico|antialergico|crema (?:con|de) cortico\w*|corticoides?|diclofenac)\b/, true],
];
const PROMETE = /\b(?:te (?:paso|derivo|comunico|contacto) con|(?:lo|la|se lo|te lo) (?:consulto|averiguo|pregunto|chequeo) con|(?:consulto|averiguo|chequeo) con|le (?:aviso|paso|consulto) (?:a|al)|aviso al equipo)\b|\b(?:te|se)(?: lo| la)? (?:contesta|contestan|responde|escribe|escriben|llama|contacta|va a \w+|van a \w+|confirma)\b.{0,40}\b(?:persona|equipo|alguien)\b|\b(?:persona|equipo|alguien)\b.{0,40}\b(?:te|se)(?: lo| la)? (?:contesta|responde|escribe|llama|contacta|va a (?:contestar|responder|escribir|llamar|contactar|comunicar)|confirma)\b/;

const PAGADO = /\b(?:recibimos|recibii|recibi|nos (?:llego|entro)|(?:ya )?(?:llego|entro|se acredito|quedo acreditad[oa]|esta acreditad[oa]|figura|impacto)|acreditamos|registramos|confirmamos) (?:bien |correctamente |ya )?(?:tu|el|la|su) (?:pago|sena|plata|transferencia|deposito)\b|(?<!\bcon (?:la |el |tu )?)\b(?:pago|sena|transferencia|deposito) (?:ya )?(?:(?:esta|fue|quedo|figura) )?(?:recibid|acreditad|confirmad|registrad|aprobad|pag|abonad)[oa]\b|\btu (?:pago|sena|transferencia) (?:ya )?(?:llego|entro|figura|se acredito)\b|\b(?:pago|sena|transferencia|deposito) ya (?:llego|entro|figura|impacto|se acredito)\b/;

/** Dice que sigue una persona. Si no la avisó con la herramienta, hay que avisarla igual: si no, el cliente se queda esperando. */
export const prometePersona = (texto: string) => frases(plano(texto)).some((f) => { const m = PROMETE.exec(f.t); return !!m && !f.pregunta && !CONDICION.test(f.t.slice(0, m.index)); });

/** El pedido de hablar con alguien no se deja a criterio de la IA. */
export const pidePersona = (texto: string) => /\b(?:hablar|comunic\w+|pasa(?:me|rme|s|rias)?|deriva(?:me|rme)|contact\w+|chatear|tratar)(?: \w+)? con (?:una? |algun[ao]? |el |la |otra |tu )*(?:persona|human[oa]|alguien|asesora?|encargad[oa]|duen[oa]|responsable|gente|representante|operador[a]?)\b|\b(?:atienda|conteste|responda|llame) (?:una?|algun[ao]) (?:persona|human[oa])\b|\batencion humana\b|\b(?:quiero|necesito|prefiero) (?:a )?(?:una persona|un humano|alguien) (?:real|de verdad|que me (?:atienda|conteste|ayude))\b|^\W*(?:una )?(?:persona|human[oa]|asesora?|operadora?)\W*$|\b(?:talk|speak|chat) (?:to|with) (?:a |an |the )?(?:real )?(?:human|person|someone|somebody|agent|owner|manager)\b|\bfalar com (?:uma? |alguma? )?(?:pessoa|humano|atendente|alguem)\b/.test(canonico(texto));

/** Lo que la respuesta dice y no consta, explicado para la IA y para el equipo. Vacío: se puede mandar. */
export function revisar(texto: string, e: Evidencia): string[] {
  const esperan = e.turnos.filter((x) => x.sena && !x.sena.pagada);
  const consta = (re: RegExp, seNiega = true) => e.fuente.textos.some((x) => frases(canonico(x)).some((y) => { const m = re.exec(y.t); return !!m && !(seNiega && NIEGA.test(y.t.slice(0, m.index))); }));
  texto = sinEnlaces(texto, esperan.map((x) => x.sena!.enlace));
  const t = plano(texto), hs = horas(t), ds = dias(t, e), problemas = revisarPrecios(texto, e.fuente);
  const l = (d: Date) => local(d, e.zona), min = (x: string) => Number(x.slice(11, 13)) * 60 + Number(x.slice(14));
  const deTurnos = (xs: Evidencia["turnos"]) => xs.flatMap((x) => [l(x.inicio), l(x.fin)]);
  const turnos = deTurnos(e.turnos.filter((x) => !esperan.includes(x))), guardados = deTurnos(esperan), cancelados = e.cancelados.map((x) => l(x.inicio)), huecos = e.huecos.map(l);
  const constan = [...huecos, ...turnos, ...guardados, ...esperan.map((x) => l(x.sena!.hasta)), ...cancelados, ...e.anteriores.map(l)];
  const enAtencion = new Set([...canonico(e.atencion).matchAll(/(?<![\d.,$/:])(\d{1,2})(?:[:.]([0-5]\d))?(?![\d%]|[.,]\d)/g)].flatMap((m) => minutos([m[1], m[2]])));
  const delCliente = new Set(horas(plano(e.fuente.pedido)).flatMap((h) => h.mins));
  const dentro = <X extends { en: number }>(xs: X[], f: Frase) => xs.filter((x) => x.en >= f.en && x.en < f.en + f.t.length);

  for (const f of frases(t)) {
    const suyas = dentro(hs, f), sueltas = suyas.filter((h) => !h.rango), susDias = dentro(ds, f);
    /** Los días a los que se puede referir una hora: el de antes o el de después en la frase, o el último nombrado. */
    const diasDe = (h: Hora) => { const c = [susDias.filter((d) => d.en < h.en).at(-1), susDias.find((d) => d.en > h.en)].filter((d) => !!d); return c.length ? c : ds.filter((d) => d.en < h.en).slice(-1); };
    const es = (h: Hora, xs: string[]) => { const c = diasDe(h); return xs.some((x) => h.mins.includes(min(x)) && (!c.length || c.some((d) => d.es(x.slice(0, 10))))); };
    const niega = (en: number, hasta?: number) => NIEGA.test(clausula(f, en).slice(0, hasta).replace(FALSO_NO, ""));

    // 1. Dice que hizo algo con un turno.
    const dice = (re: RegExp) => {
      const m = f.pregunta ? null : re.exec(f.t);
      if (!m) return false;
      const en = f.en + m.index, c = clausula(f, en), antes = f.t.slice(0, m.index);
      const enClausula = c.slice(0, Math.max(0, c.indexOf(m[0].trim())));
      if (/\S ya esta\w* reservad/.test(f.t) && !/\b(?:tu|te|vos|listo)\b/.test(f.t)) return false; // "a las 10 ya está reservado": está ocupado
      if (re === RESERVO && /\b(?:no|todavia|aun|tampoco)\b/.test(m[0].replace(FALSO_NO, ""))) return false; // "el turno todavía no está confirmado"
      return !CONDICION.test(antes) && !NIEGA.test(enClausula.replace(FALSO_NO, ""));
    };
    const alguno = (xs: string[]) => xs.some((x) => (!sueltas.length || sueltas.some((h) => h.mins.includes(min(x)))) && (!susDias.length || susDias.some((d) => d.es(x.slice(0, 10)))));
    const cita = `«${f.t.trim().slice(0, 120)}»`;
    if (dice(CANCELO)) { if (!alguno(cancelados)) problemas.push(`${cita} da por cancelado un turno que no se canceló.`); }
    else if (dice(CAMBIO)) { if (!alguno(turnos) || (!e.cambio && !sueltas.length)) problemas.push(`${cita} da por cambiado un turno que no se cambió.`); }
    else if (dice(RESERVO) || (sueltas.length > 0 && dice(/\b(?:te esper(?:o|amos)|nos vemos)\b/))) { if (!alguno(turnos) || !sueltas.every((h) => es(h, turnos))) problemas.push(alguno(guardados) ? `${cita} da por reservado un turno que todavía espera la seña. Decí que le guardás el lugar y que se confirma cuando entra la seña.` : `${cita} da por reservado un turno que no está en la agenda.`); }
    else if (dice(GUARDO)) { const suyosHoy = [...turnos, ...guardados]; if (!alguno(suyosHoy) || !sueltas.every((h) => es(h, suyosHoy))) problemas.push(`${cita} da por guardado un lugar que no se guardó.`); }
    if (dice(PAGADO) && !e.turnos.some((x) => x.sena?.pagada)) problemas.push(`${cita} da por recibido un pago que no figura.`);

    // 2. Nombra horas: tienen que constar.
    for (const h of suyas) {
      if (es(h, constan)) continue;
      const conocida = h.mins.some((m) => enAtencion.has(m));
      // Un horario de atención se puede decir, pero no ofrecer: "abrimos a las 10" sí, "te espero a las 10" no. Sin servicios cargados no hay agenda que mirar.
      const diceLibre = /\b(?:libres?|disponib\w*|lugar|huecos?)\b/.test(f.t);
      if (conocida && (!e.fuente.servicios.length || ((h.rango || SIEMPRE.test(f.t)) && !diceLibre) || (!OFRECE.test(f.t) && (!susDias.length || EN_GENERAL.test(f.t) || ATENCION.test(f.t))))) continue;
      // "Después de las 16 tengo el viernes a las 17": el límite lo puso el cliente, o viene con un horario que sí consta.
      if (/^(?:antes|despues) de\b/.test(h.texto) && (h.mins.some((m) => delCliente.has(m)) || sueltas.some((o) => o !== h && es(o, constan)) || (f.pregunta && !LUGAR.test(f.t)))) continue;
      if (niega(h.en) && (e.consulto || !OFRECE.test(clausula(f, h.en)))) continue;
      if (f.pregunta && h.mins.some((m) => delCliente.has(m)) && !/\b(?:tengo|tenemos|hay|libre|disponible|te (?:sirve|queda|reservo|agendo|anoto))\b/.test(f.t)) continue;
      problemas.push(`El horario «${h.texto}» no salió de la agenda ni es de un turno del cliente.`);
    }

    // 3. Habla de si hay lugar sin haber mirado.
    const lugar = LUGAR.exec(f.t);
    if (lugar && !/\bsi (?:hay|tengo|tenemos|queda)|\bquee\b/.test(f.t) && !EN_GENERAL.test(f.t) && !/\b(?:a tu nombre|tuyos?|reservad\w*|agendad\w*|cancelad\w*|anulad\w*|confirmad\w*|cambiad\w*)\b/.test(f.t) && !CONDICION.test(f.t.slice(0, lugar.index).replace(/\bcuando (?:quieras|puedas|gustes)\b/g, ""))) {
      const no = NIEGA.test(clausula(f, f.en + lugar.index).replace(FALSO_NO, ""));
      if (!e.consulto || (!no && !(susDias.length ? huecos.some((x) => susDias.some((d) => d.es(x.slice(0, 10)))) : huecos.length))) problemas.push(`${cita} habla de si hay lugar y no salió de la agenda.`);
    }
  }

  for (const f of frases(t)) {
    if (f.pregunta) continue;
    const g = PROMETE_RESULTADO.exec(f.t);
    if (g && !NIEGA_JUSTO_ANTES.test(f.t.slice(0, g.index)) && !consta(PROMETE_RESULTADO)) problemas.push(`«${f.t.trim().slice(0, 120)}» promete algo que no figura en la información del negocio.`);
    if (DE_SALUD.some(([re, sinNegar]) => { const m = re.exec(f.t); return m && !(sinNegar && NIEGA.test(f.t.slice(0, m.index))) && !consta(re, !!sinNegar); })) problemas.push(`«${f.t.trim().slice(0, 120)}» es un consejo de salud, y no figura en la información del negocio.`);
  }
  if (PERSONA_FALSA.test(t) || texto.split(/[.!?\n¿¡]/).some((x) => CON_NOMBRE.test(x) && !DICE_QUE_ES.test(x))) problemas.push("Dice que es una persona, y es un asistente virtual.");
  problemas.push(...inventados(texto, [...e.fuente.textos, e.atencion, e.conocido].join("\n"), e.fuente.textos.join("\n")));
  if (texto.length > 3000) problemas.push("Es demasiado largo para un chat.");
  return [...new Set(problemas)];
}

/** Saca los enlaces de pago que se pueden mandar: tienen que estar enteros y solos. Uno cambiado en una letra se queda, y se controla como cualquier otro. */
function sinEnlaces(texto: string, enlaces: string[]): string {
  for (const x of enlaces) if (x) texto = texto.split(new RegExp(String.raw`(?<=^|[\s(:"«])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[.,;:!?)"»]*(?:\s|$))`)).join("el enlace");
  return texto;
}
const DE_PAGO = /mercado ?(?:pago|libre)|mpago|pref_id|checkout/i;

/** Teléfonos, enlaces, correos y alias que no figuran en ningún lado. Un enlace para pagar que está en la charla tampoco vale: puede haber vencido, o ser del cliente. */
function inventados(texto: string, conocido: string, delNegocio: string): string[] {
  const k = conocido.toLowerCase(), propio = delNegocio.toLowerCase(), cifras = k.replace(/[^\d\n]/g, "");
  const sueltos = [...texto.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:https?:\/\/|www\.)[^\s)]+|\b(?:[\w-]+\.)*mpago\.\w+[^\s)]*|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|app|link|me|ar|store|shop)\b(?:\/[^\s)]*)?|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\/[^\s)]+|(?<=\balias(?: es)?:? )(?!que\b|para\b|es\b|del?\b)[\w.-]{6,}/gi)].map((m) => m[0].replace(/[.,]+$/, "")).filter((x) => !(DE_PAGO.test(x) ? propio : k).includes(x.toLowerCase()));
  const numeros = [...texto.matchAll(/(?<![\d$])\+?\d(?:[ ().-]*\d){6,}/g)].map((m) => m[0]).filter((x) => !/^\d{1,3}(\.\d{3})+$/.test(x) && !cifras.includes(x.replace(/\D/g, "").slice(-7)));
  return [...sueltos, ...numeros].map((x) => `«${x}» no figura en la información del negocio.`);
}

const DELICADOS: [RegExp, motivo: string][] = [
  [/\b(?:embaraz\w*|amamant\w*|lactancia|alergi\w*|reaccion\w*|antibiotic\w*|medicacion|medicamentos?|medicad[oa]|remedios?|isotretinoina|roacutan|infec(?:cion|tad)\w*|quemadura\w*|me (?:queme|quemaron|quemo)|hinchad[oa]s?|inflamad[oa]s?|inflamacion|ampollas?|sangr(?:e|a|o|ando)|fiebre|cancer|quimio\w*|diabet\w*|hipertens\w*|epilep\w*|marcapasos?|hernias?|lesion(?:es|ad[oa])?|me lesione|me (?:duele|duelen|arde|arden)|pregnan\w*|breastfeed\w*|allerg\w*|swollen|burn(?:s|ed|ing)?|gravida|gestante)\b/, "Habló de su salud."],
  [/\b(?:abogad[oa]s?|demandar\w*|una demanda|denunci\w*|defensa (?:del|al) consumidor|cartas? documento|juicio|acciones legales|estafa\w*|me robaron)\b/, "Habló de algo legal."],
  [/\b(?:reclam(?:o|os|ar)|quejas?|quejarme|reembols\w*|me cobraron (?:de mas|doble|dos veces|mal)|me devuelvan|devuelvanme|devolveme|quiero mi plata|una verguenza|refund|complaint|un desastre|muy mala atencion|pesim[oa])\b/, "Hizo un reclamo."],
];
/** Temas que no contesta un programa aunque la IA crea que sabe: devuelve el motivo. "No tengo alergias" también frena: ahí decide una persona. */
export function temaDelicado(texto: string): string | null {
  const t = canonico(texto);
  return DELICADOS.find(([re]) => t.search(re) >= 0)?.[1] ?? null;
}
