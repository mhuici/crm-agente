/**
 * Encuentra la plata que se menciona en un texto (montos, descuentos, cuotas, promociones) y la compara con lo que cobra el negocio.
 * No le pregunta nada a la IA: es el control de lo que la IA escribió.
 */
export type Moneda = "ARS" | "USD" | "EUR";
export interface Monto { tipo: "monto"; valor: number; moneda: Moneda; /** "sale 38": pueden ser 38 o 38.000. */ enMiles?: boolean; texto: string; en: number }
export type Dicho =
  | Monto
  | { tipo: "porcentaje"; valor: number; texto: string; en: number }
  | { tipo: "cuotas"; valor: number; texto: string; en: number }
  | { tipo: "promo"; clase: string; texto: string; en: number };

/** De dónde puede salir un precio. `pedido` es lo último que escribió el cliente: sirve para saber de qué servicio se habla, nunca como fuente. */
export interface Fuente { servicios: { nombre: string; precio: number | null }[]; /** Señas que se piden: el servicio y su monto. */ senas?: { nombre: string; precio: number | null }[]; textos: string[]; pedido: string }

// Sin prototipo: "constructor" es una palabra que puede aparecer en un chat.
const tabla = (o: Record<string, number>): Record<string, number> => Object.assign(Object.create(null), o);
const NUMEROS = tabla({ un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 });
for (const [k, v] of Object.entries(NUMEROS)) if (v >= 200) NUMEROS[k.replace(/os$/, "as")] = v;
const POR = tabla({ mil: 1e3, k: 1e3, lucas: 1e3, luca: 1e3, luquitas: 1e3, lukas: 1e3, millon: 1e6, millones: 1e6, palo: 1e6, palos: 1e6 });
const ES_PLATA = /^(luca|lucas|luquitas|lukas|palo|palos)$/;
const MONEDA_ATRAS = /^ ?(pesos|dolares|usd|euros|mangos)\b/;

const conPuntos = (n: number) => { const [e, d] = String(Math.round(n * 100) / 100).split("."); return e.replace(/\B(?=(\d{3})+$)/g, ".") + (d ? `,${d.padEnd(2, "0")}` : ""); };

/** Minúsculas, sin acentos ni negritas, y con todos los números en cifras: "treinta y ocho mil", "38 mil", "38k" y "38 lucas" quedan iguales. */
export function canonico(texto: string): string {
  const t = texto.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u200b-\u200f\u2060\u20e3\ufe0f\ufeff*_~`]/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\bpor ?ciento\b/g, "%")
    // "entre 30 y 40 mil" son dos montos.
    .replace(/(?<![\d.,])(\d{1,3}) ?(?:y|o|a|-|\/) ?(\d{1,3} ?)(mil|lucas|luquitas|k)\b/g, "$1 $3 y $2$3");
  const p = t.match(/[a-z]+|\d+(?:[.,]\d+)*|[^a-z\d]/g) ?? [];
  let r = "";
  for (let i = 0; i < p.length;) {
    const n = leerNumero(p, i);
    if (!n) { r += p[i++]; continue; }
    const sigue = p.slice(n.fin, n.fin + 3).join("");
    // "mil gracias" no es un número, y "dos mil veintisiete" es un año.
    if (n.soloMil && !MONEDA_ATRAS.test(sigue)) r += p[i++];
    else {
      const anio = n.valor > 2009 && n.valor < 2100 && n.valor % 100 > 0 && !MONEDA_ATRAS.test(sigue);
      r += n.plata ? `${r.endsWith("$") || r.endsWith("$ ") ? "" : "$"}${conPuntos(n.valor)}` : n.valor >= 1000 && !anio ? conPuntos(n.valor) : String(n.valor).replace(".", ",");
      i = n.fin;
    }
  }
  return r;
}

/** Lee un número escrito en palabras o mezclado ("38 mil quinientos") a partir de `i`. Lo que ya está en cifras no lo toca. */
function leerNumero(p: string[], i: number): { valor: number; fin: number; plata: boolean; soloMil: boolean } | null {
  let total = 0, grupo = 0, fin = i, piezas = 0, plata = false, miles = false, hayGrupo = false;
  for (let j = i; j < p.length; j++) {
    const x = p[j];
    if (x === " " && j > i) continue;
    if (/^\d/.test(x)) {
      const mult = POR[p[j + 1] === " " ? p[j + 2] : p[j + 1]];
      if (!hayGrupo && !miles && mult && /^\d+(?:[.,]\d{1,2})?$/.test(x)) { grupo = Number(x.replace(",", ".")); hayGrupo = true; }
      else if (miles && !grupo && /^\d{3}$/.test(x) && p[j + 1] !== ":") { grupo = Number(x); hayGrupo = true; }
      else break;
    } else if (x in NUMEROS) {
      const v = NUMEROS[x], resto = grupo % 100;
      if (grupo && (v >= 100 || (v >= 10 ? resto > 0 : resto % 10 > 0 || (resto > 0 && p[j - 2] !== "y")))) break;
      grupo += v; hayGrupo = true;
    } else if (x in POR) {
      if (!hayGrupo && x !== "mil") break;
      if (/^palos?$/.test(x) && p[j + 2] === "de") break;
      if (POR[x] === 1e6) total = (total + grupo) * 1e6;
      else { if (miles) break; total += (grupo || 1) * 1e3; miles = true; }
      grupo = 0; hayGrupo = false; plata ||= ES_PLATA.test(x);
    } else if (x === "y" && grupo % 100 >= 30 && grupo % 10 === 0 && NUMEROS[p[j + 2]] < 10) continue;
    else break;
    piezas++; fin = j + 1;
  }
  if (!piezas || (piezas === 1 && NUMEROS[p[i]] === 1)) return null;
  return { valor: total + grupo, fin, plata, soloMil: piezas === 1 && p[i] === "mil" };
}

const NUM = String.raw`(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)`;
const NUM_PEGADO_A_SIGNO = String.raw`(?:\d{1,3}(?: \d{3})+(?!\d)|${NUM})`;
const aNumero = (s: string) => Number(/^\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(s) ? s.replace(/[.\s]/g, "").replace(",", ".") : /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s.replace(",", "."));

const DOLAR = String.raw`us\$|u\$[sd]|usd`;
/** Lo que se cuenta y no es plata: "10 mil clientes", "a 1.500 metros". */
const NO_ES_PLATA = /^ ?(?:de )?(?:clientas?|clientes?|pacientes|personas|seguidores|alumn[oa]s|familias|resenas|opiniones|metros|mts?|m2|km|kilometros|puntos|veces|unidades|anos|dias|horas|gracias|disculpas|calorias|habitantes|propiedades|trabajos|casos|ventas|litros|gramos|mg|ml|gr?s?|kg|kilos|hectareas|has?|cc|rpm|watts)\b/;
const ANTES_NO_ES_PLATA = /(?:dni|cuit|cuil|matricula|mat|mn|mp|nro|n°|numero|registro|expediente|codigo|cp)\.? ?:? ?$/;
const VERBO = String.raw`sale|salen|saldria|cuesta|cuestan|vale|valen|costaria`;
const PALABRA_DE_PRECIO = String.raw`(?:${VERBO}|precio|valor|costo|importe|monto|total|sena|anticipo|abonas?|abonar|pagas?|pagar|cobramos|cobran|dejo|queda|quedan|quedaria|desde|arranca)(?: (?:es|son|de|en|a|por|solo|solamente|unos|aprox|aproximadamente|final|total|hoy|cada|una|sesion))*:?`;

/** Verdadero si se lo está negando: "no hacemos 50% de descuento". No alcanza con que haya un "no": "no hay problema, te hago 50%" es una promesa. */
export function negado(t: string, en: number): boolean {
  const antes = t.slice(0, en).split(/[.,;:](?=\s|$)|[!?\n¿¡()]|\b(?:pero|sino|aunque)\b/).at(-1)!;
  return /^ ?ni\b/.test(antes) || /\b(?:no|tampoco|nunca) (?:(?:te|le|les|lo|la|los|las|se|me|nos) )*(?:puedo|podemos|podria\w*|hago|hacemos|tengo|tenemos|ofrezco|ofrecemos|manejo|manejamos|hay|doy|damos|trabajamos|aplicamos|cobramos|aceptamos|contamos|existe\w*|figura\w*|es|son|esta\w*|sale|salen|cuesta|vale|tenes|tiene|tienen|lleva|llevan|incluye)\b(?!.*\b(?:problema|drama|inconveniente|mas|menos|que|solo|salvo|excepto)\b)/.test(antes);
}

const PROMOS: [clase: string, re: RegExp][] = [
  ["gratis", /\b(?:gratis|gratuit[oa]s?|sin cargo|sin costo|bonific(?:o|amos|ad[oa]s?)|de regalo|te (?:lo |la )?regal\w+|te (?:los|las) regal\w+|no te (?:lo |la |los |las )?cobr(?:o|amos)(?! (?:hasta|hoy|ahora|nada (?:por|si)|por (?:cambiar|cancelar|consultar)))|de cortesia|(?:por|a) cuenta de la casa|invita la casa)\b/g],
  ["nx", /(?<![\d.,x])([2-9]) ?(?:x|por) ?[1-8]\b(?! ?(?:cm|m|mts?|metros|x|semana|dia|mes)\b)/g],
  ["lleva", /\bllev\w+ (?:\d|una?|uno) y pag\w+ (?:solo )?(?:\d|una?|uno)\b/g],
  ["mitad", /\b(?:(?:a )?mitad de(?:l)? precio|(?:pag|cobr|abon|sal|qued|dej)\w* (?:solo |hoy )?(?:a )?la mitad\b(?! de))\b/g],
  // "En efectivo no hay recargo" no promete nada raro; con tarjeta, sí.
  ["sin_interes", /\b(?:sin|no (?:hay|tiene|lleva|cobramos|te cobramos|tenes)(?: ningun)?) (?:interes(?:es)?|recargo)\b/g],
  ["en_cuotas", /\b(?:en|con|hasta en|aceptamos|tenemos|ofrecemos|hacemos) cuotas\b/g],
  ["descuento", /\b(?:te (?:hago|hacemos|puedo hacer|podemos hacer|doy|damos|aplico|aplicamos|consigo)|tenes|tenemos|hay|con|ofrecemos) (?:un |una |algun |alguna |el |la |los |las |nuestra |nuestras |esta )?(?:buen )?(?:descuentos?|descuentito|rebaja|promo|promos|promocion|promociones|bonificacion|oferta|ofertas)\b/g],
  ["descuento", /\b(?:aprovech\w+|aplic(?:a|an|as|amos)|esta|estan|en|cerramos) (?:un |una |el |la |las |los |con |de |en )*(?:descuentos?|rebaja|promo|promos|promocion|promociones|oferta|ofertas)\b/g],
  ["descuento", /\bprecio (?:especial|promocional|de amig[oa]|amig[oa])\b|\btrato hecho\b|\batencion en el precio\b/g],
];
/** Lo que se niega es el sustantivo: "no tenemos descuentos". */
const NIEGA_AL_FINAL = new Set(["descuento", "en_cuotas"]);
const HAY_PROMO: Record<string, RegExp> = { en_cuotas: /\bcuotas?\b/, descuento: /\b(?:descuentos?|rebajas?|promo\w*|ofertas?|precio especial|bonific\w*|off)\b|% ?(?:menos|off)/ };

/** Todo lo que se dice de plata en un texto ya canónico, en orden. */
export function extraer(t: string): Dicho[] {
  const r: Dicho[] = [], vistos = new Set<number>();
  const buscar = (re: RegExp, fn: (m: RegExpExecArray, en: number) => Dicho | null) => {
    for (const m of t.matchAll(re)) {
      const en = m.index + m[0].indexOf(m[1] ?? m[0]);
      if (vistos.has(en)) continue;
      const d = fn(m as RegExpExecArray, en);
      if (d) { vistos.add(en); r.push(d); }
    }
  };
  const monto = (s: string, moneda: Moneda, texto: string, en: number): Monto => ({ tipo: "monto", valor: aNumero(s), moneda, texto: texto.trim(), en });
  const moneda = (s: string): Moneda => (/^(?:us|u\$|dol)/.test(s) ? "USD" : /^(?:€|eur)/.test(s) ? "EUR" : "ARS");

  buscar(new RegExp(String.raw`(?<![\d.,])(${NUM}) ?(?:%|off\b)`, "g"), (m, en) => {
    const valor = aNumero(m[1]);
    // "100% natural" no es una oferta; "0% de interés" se controla como "sin interés".
    if (valor === 100 && !/^ ?(?:de )?(?:descuento|off|bonific|menos)/.test(t.slice(en + m[0].length))) return null;
    return valor === 0 ? { tipo: "promo", clase: "sin_interes", texto: m[0], en } : { tipo: "porcentaje", valor, texto: m[0], en };
  });
  for (const m of t.matchAll(/(?<![\d.,$])((?:\d{1,2} ?(?:,|y|o|-|\/) ?)*\d{1,2}) (?:cuotas?|pagos)\b/g))
    for (const n of m[1].matchAll(/\d+/g)) { const en = m.index + n.index; vistos.add(en); if (Number(n[0]) > 1) r.push({ tipo: "cuotas", valor: Number(n[0]), texto: `${n[0]} cuotas`, en }); }
  for (const m of t.matchAll(/\bpag\w*(?: \w+){0,3}? en (\d{1,2}) veces\b|(?<![\d.,$])(\d{1,2}) veces (?=con tarjeta|con credito|sin interes)/g))
    if (Number(m[1] ?? m[2]) > 1) r.push({ tipo: "cuotas", valor: Number(m[1] ?? m[2]), texto: `${m[1] ?? m[2]} veces`, en: m.index + m[0].search(/\d/) });
  buscar(new RegExp(String.raw`(?:${DOLAR}|ar\$|\bars|\$|€|\beur) ?:? ?(${NUM_PEGADO_A_SIGNO})`, "g"), (m, en) => monto(m[1], moneda(m[0]), m[0], en));
  buscar(new RegExp(String.raw`(?<![\d.,])(${NUM}) ?(pesos\b|mangos\b|dolares\b|euros\b|€|${DOLAR}|\$(?! ?\d))`, "g"), (m, en) => monto(m[1], moneda(m[2]), m[0], en));
  buscar(/(?<![\d.,/-])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+)(?!\d|[.,]\d)/g, (m, en) =>
    NO_ES_PLATA.test(t.slice(en + m[1].length)) || ANTES_NO_ES_PLATA.test(t.slice(0, en)) ? null : monto(m[1], "ARS", m[0], en));
  buscar(new RegExp(String.raw`\b${PALABRA_DE_PRECIO} ?(\d{4,8})(?![\d:]|[.,/-]\d)`, "g"), (m, en) =>
    NO_ES_PLATA.test(t.slice(en + m[1].length)) || (/^(?:19|20)\d\d$/.test(m[1]) && !new RegExp(`^(?:${VERBO})`).test(m[0])) ? null : monto(m[1], "ARS", m[1], en));
  buscar(new RegExp(String.raw`\b(?:${VERBO}|(?:dejo|queda|quedan|quedaria) (?:en|a))(?: (?:solo|unos|a|en))* (\d{2,3})(?= ?(?:$|[.,;!?)\n](?!\d)|(?:y|o|con|por|en|la|el|cada|final|total)\b(?! (?:media|cuarto)\b)))`, "g"), (m, en) => ({ ...monto(m[1], "ARS", m[0], en), enMiles: true }));
  for (const [clase, re] of PROMOS) for (const m of t.matchAll(re)) if (clase !== "nx" || Number(m[0][0]) > Number(m[0].at(-1))) r.push({ tipo: "promo", clase, texto: m[0], en: m.index + (NIEGA_AL_FINAL.has(clase) ? m[0].lastIndexOf(" ") + 1 : 0) });
  return r.sort((a, b) => a.en - b.en);
}

const raiz = (w: string) => (w.length > 4 ? w.replace(/(?:es|s)$/, "") : w);
const palabras = (t: string) => new Set((t.match(/[a-z]{3,}|\d+/g) ?? []).filter((w) => !/^(?:del|con|para|por|los|las|una|mas|que)$/.test(w)).map(raiz));
const GENERICAS = new Set("descuento descuentos pesos menos promo promocion gratis gratuito gratuita cargo costo precio tenes tenemos hacemos sobre todo toda este esta para pago pagando abonando cliente clientes".split(" ").map(raiz));
const corte = /[.!?](?=\s|$)|[¿¡\n;]/;

const DE_UNA_SENA = String.raw`\b(?:sena|anticipo|adelanto)s?\b`;
/** Dice que ese monto es una seña: "la seña es de $10.000", "$10.000 de seña". */
const esSena = (t: string, d: Dicho) => new RegExp(String.raw`${DE_UNA_SENA}[^.;!?\n$\d]{0,50}(?:us|ar)?\$? ?$`).test(t.slice(0, d.en)) || new RegExp(String.raw`^[\d.,]+ ?(?:pesos )?(?:de|como|por|para|en concepto de)(?: la| una| tu)? ${DE_UNA_SENA}`).test(t.slice(d.en));

/** Los servicios que se nombran enteros en unas palabras, y cuántas palabras coinciden de cada uno. `aludido`: se dijo una palabra que solo tiene ese ("axilas"). */
function nombrados<S extends { nombre: string }>(servicios: S[], dichas: Set<string>) {
  const xs = servicios.map((s) => ({ s, p: [...palabras(canonico(s.nombre))] }));
  return xs.map(({ s, p }) => {
    const suyas = p.filter((w) => dichas.has(w)), aludido = suyas.some((w) => !GENERICAS.has(w) && !xs.some((o) => o.s.nombre !== s.nombre && o.p.includes(w)));
    return { s, n: suyas.length, entero: p.length > 0 && suyas.length === p.length, aludido };
  });
}

const NO_ACLARA = new Set("hola buenas cuanto cuesta cuestan sale salen vale valen costo precio valor esta estan son hoy pesos sesion por cada una uno hora horas minutos dura tiene final actual actualmente lista saber queria quiero servicio".split(" ").map(raiz));
/**
 * Un texto sin las frases que le ponen a un servicio un precio que ya no es el cargado: vale el de Servicios.
 * Si la frase aclara algo más ("en efectivo", "para dos"), puede ser otro precio de verdad y se queda.
 */
export function sinPreciosViejos(texto: string, servicios: { nombre: string; precio: number | null }[], pregunta = ""): string {
  return texto.split(/(?<=[.!?](?=\s)|\n)/).filter((frase) => {
    const t = canonico(frase), montos = extraer(t).filter((d): d is Dicho & { tipo: "monto" } => d.tipo === "monto" && d.moneda === "ARS");
    if (!montos.length) return true;
    const propias = nombrados(servicios, palabras(t)).filter((x) => x.entero), dichas = new Set([...palabras(t), ...(propias.length ? [] : palabras(canonico(pregunta)))]);
    const de = (propias.length ? propias : nombrados(servicios, dichas).filter((x) => x.entero)).map((x) => x.s);
    if (de.length !== 1 || de[0].precio === null || montos.some((d) => d.valor === de[0].precio || (d.enMiles && d.valor * 1000 === de[0].precio))) return true;
    const suyas = palabras(canonico(de[0].nombre));
    return [...dichas].some((w) => !/^\d/.test(w) && !suyas.has(w) && !NO_ACLARA.has(w));
  }).join("");
}

/** Lo que el texto dice de plata y no sale de los datos del negocio, explicado. Vacío: está todo bien. */
export function revisarPrecios(texto: string, f: Fuente): string[] {
  const t = canonico(texto), pedido = canonico(f.pedido), dichos = extraer(t).filter((d) => !negado(t, d.en));
  if (!dichos.length) return [];
  // Lo que el negocio dice que no hace ("no hacemos 2x1") no prueba que lo haga.
  const frases = f.textos.flatMap((x) => canonico(x).split(corte)), consta = (re: RegExp) => frases.some((x) => { const m = re.exec(x); return !!m && !negado(x, m.index); });
  const base = frases.flatMap((frase) => extraer(frase).filter((d) => !negado(frase, d.en)).map((d) => ({ ...d, frase })));
  const problemas: string[] = [];
  const cita = (d: Dicho) => `«${d.texto.trim()}»`;
  const igual = (a: number, d: Monto) => Math.abs(a - d.valor) < 0.01 || (!!d.enMiles && a === d.valor * 1000);
  const fraseDe = (d: Dicho) => t.slice(0, d.en).split(corte).at(-1)! + t.slice(d.en).split(corte)[0];
  /** "10% en efectivo" no es "10% por ser vos": tiene que nombrarse algo de la condición, salvo que figure sin ninguna. */
  const conCondicion = (d: Dicho, xs: { frase: string }[]) => {
    const dichas = new Set([...palabras(fraseDe(d)), ...palabras(pedido)]), claves = xs.map((x) => [...palabras(x.frase)].filter((w) => w.length > 3 && !GENERICAS.has(w)));
    if (!xs.length || claves.some((c) => !c.length || c.some((w) => dichas.has(w)))) return;
    problemas.push(`${cita(d)} figura con otra condición: «${xs[0].frase.trim().slice(0, 120)}». Hay que decirla como está.`);
  };
  const enCharla = nombrados(f.servicios, new Set([...palabras(t), ...palabras(pedido)])).filter((x) => (x.entero || x.aludido) && x.s.precio).map((x) => x.s.precio!);

  for (const d of dichos) {
    if (d.tipo === "promo") {
      if (d.clase === "sin_interes" && /\b(?:efectivo|transferencia|debito|contado)\b/.test(fraseDe(d)) && !/\b(?:tarjetas?|credito|cuotas?)\b/.test(fraseDe(d))) continue;
      const esta = base.some((b) => b.tipo === "promo" && b.clase === d.clase && (d.clase !== "nx" || b.texto.replace(/ /g, "") === d.texto.replace(/ /g, ""))) || (HAY_PROMO[d.clase] && consta(HAY_PROMO[d.clase])) || (d.clase === "gratis" && f.servicios.some((s) => s.precio === 0));
      if (d.clase === "gratis") conCondicion(d, base.filter((b) => b.tipo === "promo" && b.clase === "gratis"));
      if (!esta) problemas.push(`${cita(d)} es una promoción o condición que no figura en la información del negocio.`);
    } else if (d.tipo === "porcentaje") {
      const figura = base.filter((b) => b.tipo === "porcentaje" && b.valor === d.valor);
      conCondicion(d, figura);
      if (!figura.length) problemas.push(`${cita(d)} no figura en la información del negocio.`);
    } else if (d.tipo === "cuotas") {
      const hasta = Math.max(0, ...frases.flatMap((x) => [...x.matchAll(/hasta(?: en)? (\d{1,2}) (?:cuotas|pagos)/g)].filter((m) => !negado(x, m.index)).map((m) => Number(m[1]))));
      if (d.valor > hasta && !base.some((b) => b.tipo === "cuotas" && b.valor === d.valor)) problemas.push(`${cita(d)} no figura en la información del negocio.`);
    } else {
      if (base.some((b) => b.tipo === "monto" && b.moneda === d.moneda && igual(b.valor, d))) continue;
      const frase = fraseDe(d);
      // Lo que queda por pagar después de la seña.
      if (d.moneda === "ARS" && /\b(?:resto|restantes?|saldo|diferencia)\b/.test(frase) && f.senas?.some((s) => f.servicios.some((x) => x.nombre === s.nombre && x.precio !== null && igual(x.precio - s.precio!, d)))) continue;
      const deSena = !!f.senas?.length && esSena(t, d);
      // Una seña se controla contra las señas, y no contra los precios. Si el monto va suelto ("son $10.000"), alcanza con que se venga hablando de la seña y no de lo que sale.
      const suelto = !deSena && !!f.senas?.some((s) => igual(s.precio!, d)) && d.moneda === "ARS" && new RegExp(DE_UNA_SENA).test(t) && !new RegExp(String.raw`\b(?:${VERBO}|precios?|valor|total)\b`).test(frase) && !f.servicios.some((s) => s.precio !== null && igual(s.precio, d));
      const lista = deSena || suelto ? f.senas! : f.servicios, que = deSena || suelto ? "la seña" : "el precio";
      const duenios = d.moneda === "ARS" ? lista.filter((s) => s.precio !== null && igual(s.precio, d)) : [];
      if (duenios.length) {
        // El monto existe, pero ¿es del servicio del que se está hablando?
        const cerca = nombrados(lista, palabras(frase)), hay = cerca.some((x) => x.entero) ? cerca : nombrados(lista, new Set([...palabras(frase), ...palabras(pedido)]));
        const mejor = Math.max(0, ...hay.filter((x) => x.entero).map((x) => x.n));
        const aludidos = mejor ? [] : (cerca.some((x) => x.aludido) ? cerca : hay).filter((x) => x.aludido);
        if ((!mejor && !aludidos.length) || aludidos.some((x) => duenios.includes(x.s)) || (mejor && hay.some((x) => duenios.includes(x.s) && (x.entero || x.n > mejor)))) continue;
        if (!deSena && !suelto && sumas(enCharla).some((n) => igual(n, d))) continue;
        problemas.push(`${cita(d)} es ${que} de ${duenios.map((s) => s.nombre).join(" o ")}, y ahí se entiende que es de otro servicio.`);
      } else if (deSena) {
        problemas.push(`${cita(d)} no es la seña de ningún servicio.`);
      } else if (d.moneda !== "ARS" || !(sumas(enCharla).some((n) => igual(n, d)) || veces(frase).some((n) => enCharla.some((p) => igual(p * n, d))))) {
        problemas.push(`${cita(d)} no figura en los precios ni en la información del negocio.`);
      }
    }
  }
  return [...new Set(problemas)];
}

/** Totales de dos o más servicios nombrados. */
function sumas(precios: number[]): number[] {
  let r: { n: number; total: number }[] = [{ n: 0, total: 0 }];
  for (const p of precios.slice(0, 8)) r = r.concat(r.map((x) => ({ n: x.n + 1, total: x.total + p })));
  return r.filter((x) => x.n > 1).map((x) => x.total);
}
/** "2 sesiones", "para 3 personas". */
const veces = (t: string) => [...t.matchAll(/(?<![\d.,])([2-9]|1\d) (?:sesion|turno|persona|clase|aplicacion|unidad|visita|noche|mes|hora|vez|vec)/g)].map((m) => Number(m[1]));
