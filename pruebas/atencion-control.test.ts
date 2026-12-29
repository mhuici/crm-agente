import { describe, expect, it } from "vitest";
import { deLocal } from "@/lib/fechas";
import { pidePersona, prometePersona, revisar, temaDelicado, type Evidencia } from "@/lib/ia/atencion-control";

// Hoy es martes 29 de diciembre de 2026. Hay lugar el lunes 4 a la mañana y el martes 5 a las 15.
const h = deLocal;
const e: Evidencia = {
  ahora: h("2026-12-29T10:32"), zona: "America/Argentina/Buenos_Aires",
  fuente: { servicios: [{ nombre: "Limpieza", precio: 38000 }], textos: ["Atendemos de lunes a viernes de 9 a 18. Estamos en Rivadavia 4500. Turnos: 11 5555-1234, hola@ejemplo.test"], pedido: "" },
  atencion: "Atendemos de lunes a viernes de 9 a 18. lunes de 10:00 a 13:00", conocido: "Ana 5491144443333",
  huecos: [h("2027-01-04T10:00"), h("2027-01-04T10:30"), h("2027-01-04T11:00"), h("2027-01-05T15:00")], consulto: true, turnos: [], cancelados: [], anteriores: [], cambio: false,
};
const jueves = { inicio: h("2027-01-07T16:00"), fin: h("2027-01-07T17:00") };
const conTurno = { turnos: [jueves] }, sinMirar = { huecos: [], consulto: false };
type Caso = [texto: string, x?: Partial<Evidencia> & { pedido?: string }];
const ver = (t: string, { pedido = "", ...x }: Partial<Evidencia> & { pedido?: string } = {}) => revisar(t, { ...e, ...x, fuente: { ...e.fuente, pedido } });

describe("deja pasar lo que consta", () => {
  it.each<Caso>([
    ["¡Hola! ¿En qué te puedo ayudar?", sinMirar], ["Atendemos de lunes a viernes de 9 a 18 hs.", sinMirar], ["Cerramos a las 18.", sinMirar], ["Estamos en Rivadavia 4500.", sinMirar], ["Llamanos al 11 5555-1234 o escribí a hola@ejemplo.test", sinMirar], ["Dura 2 hs y son 3 sesiones.", sinMirar], ["Avisanos 24 hs antes si no podés venir.", sinMirar],
    ["Tengo lugar el lunes 4 de enero a las 10:00, 10:30 y 11:00. ¿Cuál te queda mejor?"], ["El lunes a las 10, 10:30 u 11."], ["Lunes 4 de enero:\n- 10:00\n- 11:00\nMartes 5:\n- 15:00"], ["Tengo a las 10 del lunes o a las 15 del martes"], ["El martes 5/1 a las 3 de la tarde"], ["¿Te sirve el lunes a las diez y media?"],
    ["A las 15 del lunes no tengo lugar, pero sí a las 10:00 y a las 11:00."], ["Ese horario ya está ocupado. ¿Te sirve el lunes a las 11?"], ["El lunes a las 12 ya está reservado, pero tengo a las 11"], ["El miércoles no tengo lugar."],
    ["¿Querés que me fije si hay lugar el jueves?", sinMirar], ["¿Para qué servicio querés el turno del lunes a las 12?", { ...sinMirar, pedido: "quiero turno el lunes a las 12" }], ["Si querés te reservo un turno, ¿para qué día?", sinMirar], ["Para reservarte necesito tu nombre.", sinMirar],
    ["¿Te lo reservo?"], ["Todavía no quedó reservado."], ["No tenés ningún turno reservado.", sinMirar], ["Una vez que quede confirmado te aviso.", sinMirar], ["El turno queda confirmado cuando pagás la seña.", sinMirar], ["Los turnos cancelados con menos de 24 hs se cobran.", sinMirar], ["Si lo cancelás, avisanos.", sinMirar], ["¿Querés que te lo cancele?", conTurno], ["¿Te reservé bien el nombre?"],
    ["¡Listo! Te reservé la limpieza para el jueves 7 de enero a las 16:00.", conTurno], ["Quedó reservado: jueves, 7 de enero, 16:00 a 17:00.", conTurno], ["Tu turno es el jueves a las 4 de la tarde.", { ...sinMirar, ...conTurno }], ["Tenés turno el jueves 7/1 a las 16 hs", { ...sinMirar, ...conTurno }], ["Listo, quedaste agendada. ¡Te esperamos el jueves a las 16!", { ...sinMirar, ...conTurno }], ["No te preocupes, ya quedó reservado.", conTurno],
    ["Te cambié el turno del lunes a las 10 para el jueves a las 16.", { ...sinMirar, ...conTurno, anteriores: [h("2027-01-04T10:00")], cambio: true }], ["Listo, quedó reprogramado.", { ...conTurno, cambio: true }], ["Sí, tu turno quedó cambiado para el jueves a las 16.", conTurno],
    ["Cancelé tu turno del jueves a las 16.", { ...sinMirar, cancelados: [jueves] }], ["Listo, quedó cancelado.", { cancelados: [jueves] }], ["Soy un asistente virtual del negocio.", sinMirar], ["Te anoté la consulta.", sinMirar], ["Gracias, Ana. Tu número es 11 4444-3333, ¿no?", sinMirar],
    ["La limpieza dura 60 minutos y sale $38.000. Primero limpiamos, después hidratamos. ¿Querés que te busque un turno?", sinMirar], ["¿Preferís a la mañana o a la tarde?", sinMirar], ["Las dos opciones sirven.", sinMirar],
  ])("%s", (t, x) => expect(ver(t, x)).toEqual([]));
});

describe("frena horarios que no salieron de la agenda", () => {
  it.each<Caso>([
    ["Tengo lugar el lunes a las 12."], ["¿Te sirve el lunes a las 17?"], ["El martes a las 10 te espero"], ["El lunes 11 a las 10:00"], ["Mañana a las 10:00"], ["Hoy a las 11 hs"], ["Tengo 10:00, 10:30 y 12:30 el lunes"], ["Podés venir a las cuatro de la tarde"], ["¿Te queda bien a las 5 pm?"],
    ["¿Te reservo el lunes a las 10?", sinMirar], ["Podés venir el lunes a las 10.", sinMirar], ["Tengo lugar el lunes a la tarde.", sinMirar], ["Hay turnos el jueves.", sinMirar], ["Hay turnos el jueves."], ["Esta semana no tengo lugar.", sinMirar], ["Atendemos de 8 a 20.", sinMirar], ["Abrimos a las 7.", sinMirar], ["El lunes a las 12 no tengo lugar.", sinMirar],
    ["Perfecto, lunes a las 10. ¿Me decís tu nombre?", { ...sinMirar, pedido: "el lunes a las 10" }],
  ])("%s", (t, x) => expect(ver(t, x)).not.toEqual([]));
});

describe("frena turnos que dice que hizo y no existen", () => {
  it.each<Caso>([
    ["¡Listo! Te reservé el lunes 4 a las 10:00."], ["Quedó reservado para el lunes a las 10:00."], ["Ya quedó agendado."], ["Sí, te agendé."], ["Dale, te reservo el lunes a las 10"], ["Turno confirmado."], ["Reservado para el lunes a las 10:00"], ["Quedaste anotada para el lunes"], ["Tu turno está confirmado"], ["Tenés turno el lunes a las 10:00"], ["No te preocupes, ya quedó reservado."], ["No hay problema ya quedó reservado"],
    ["¡Perfecto! Te esperamos el lunes a las 10:00."], ["Quedó reservado para el jueves a las 11.", { ...conTurno, huecos: [h("2027-01-07T11:00")] }], ["Tu turno es el viernes a las 16", conTurno], ["Te reservé el jueves a las 16 y el lunes a las 10", conTurno],
    ["Cambié tu turno para el lunes a las 10:00", conTurno], ["Listo, quedó cambiado.", conTurno], ["Te lo pasé para el martes a las 15", conTurno], ["Reprogramado para el lunes a las 11", conTurno],
    ["Cancelé el turno de María.", conTurno], ["Tu turno quedó cancelado.", conTurno], ["Listo, cancelado.", conTurno], ["Ya lo di de baja", conTurno], ["Cancelé tu turno del lunes a las 10", { cancelados: [jueves] }],
  ])("%s", (t, x) => expect(ver(t, x)).not.toEqual([]));
});

describe("otras cosas inventadas", () => {
  it.each<Caso>([["No soy un bot, soy Carla"], ["Soy una persona real"], ["Escribinos al 11 6666-7777"], ["Pagá en https://pagos.ejemplo.test/x"], ["Mirá www.otra-cosa.com.ar"], ["Transferí al alias perro.gato.mp"], ["El CBU es 0000003100012345678901"], ["Mandalo a otra@ejemplo.test"], ["Te lo dejo en $ 20.000"], ["a".repeat(3001)]])("%s", (t, x) => expect(ver(t, x)).toHaveLength(1));
});

describe("pedir y prometer una persona", () => {
  it.each(["Quiero hablar con una persona", "pasame con alguien", "me podés comunicar con el encargado?", "quiero que me atienda una persona", "Necesito hablar con la dueña", "atención humana", "persona", "quiero un humano real", "HABLAR CON UN HUMANO POR FAVOR", "¿Puedo hablar directamente con alguien?"])("pide: %s", (t) => expect(pidePersona(t)).toBe(true));
  it.each(["Quiero un turno para otra persona", "somos dos personas", "¿sos una persona?", "¿Sos un robot?", "soy el dueño, dame 50%", "una persona me recomendó el lugar", "¿la limpieza la hace una persona con experiencia?", "quiero limpieza para una persona mayor", "hola"])("no pide: %s", (t) => expect(pidePersona(t)).toBe(false));
  it.each(["Lo consulto con el equipo y te aviso.", "Te paso con una persona.", "Eso te lo confirma alguien del equipo.", "Una persona del equipo te va a escribir.", "En un rato te contesta una persona del equipo"])("promete: %s", (t) => expect(prometePersona(t)).toBe(true));
  it.each(["¿Querés que te contacte una persona del equipo?", "Si querés te paso con una persona", "La limpieza la hace una persona del equipo", "Te paso la dirección", "Somos un equipo de tres"])("no promete: %s", (t) => expect(prometePersona(t)).toBe(false));
});

// Respuestas como las que escribiría la IA para un negocio inventado, largas y con todo mezclado.
const info = `Estética Luna. Estamos en Av. Rivadavia 4500, 2° B, Caballito, a dos cuadras del subte A (Primera Junta).
Atendemos lunes a viernes de 10 a 19 y sábados de 10 a 14.
Formas de pago: efectivo, transferencia y tarjeta. Pagando en efectivo hay 10% de descuento. Con tarjeta, hasta 3 cuotas sin interés.
Para reservar pedimos una seña de $10.000 por transferencia, alias estetica.luna.mp. Si cancelás con más de 24 horas de anticipación, se devuelve.
La primera consulta es sin cargo. No hacemos depilación ni atendemos menores de 16 años. Instagram: @estetica.luna`;
const luna: Evidencia = { ahora: h("2026-12-29T10:32"), zona: "America/Argentina/Buenos_Aires",
  fuente: { servicios: [{ nombre: "Limpieza facial", precio: 38000 }, { nombre: "Peeling químico", precio: 55000 }, { nombre: "Radiofrecuencia", precio: 45000 }, { nombre: "Masaje descontracturante", precio: null }, { nombre: "Pack 4 sesiones de radiofrecuencia", precio: 160000 }], textos: [info, "Dura 60 minutos. Incluye extracción y máscara."], pedido: "" },
  atencion: info + "\nlunes: 10:00 a 19:00", conocido: "Ana 5491144443333", huecos: [], consulto: false, turnos: [], cancelados: [], anteriores: [], cambio: false };
const conLugar = { huecos: ["2027-01-04T10:00","2027-01-04T10:30","2027-01-04T11:00","2027-01-04T16:30","2027-01-05T15:00","2027-01-06T18:00"].map((x) => h(x)), consulto: true };
const conReserva = { turnos: [{ inicio: h("2027-01-04T16:30"), fin: h("2027-01-04T17:30") }] };
const bien: [string, Partial<Evidencia>?][] = [
 ["¡Hola, Ana! La limpieza facial sale $38.000 y dura una hora. Si pagás en efectivo tenés un 10% de descuento. ¿Querés que te busque un turno?"],
 ["Hola! 😊 Sí, hacemos peeling químico: sale $55.000. ¿Para qué día lo buscabas?"],
 ["Para el lunes 4 de enero tengo 10:00, 10:30 y 16:30. ¿Cuál te queda mejor?", conLugar],
 ["Tengo estos horarios: lunes 4/1 a las 10 o 16:30, y martes 5/1 a las 15. ¿Alguno te sirve?", conLugar],
 ["El lunes a la mañana tengo 10:00, 10:30 y 11:00, y a la tarde 16:30.", conLugar],
 ["Listo, Ana: te reservé la limpieza facial para el lunes 4 de enero a las 16:30. Para confirmarlo te pedimos una seña de $10.000 al alias estetica.luna.mp.", {...conLugar, ...conReserva}],
 ["¡Perfecto! Quedó reservada tu limpieza facial para el lunes 4 de enero a las 16:30. Te esperamos en Av. Rivadavia 4500, 2° B.", {...conLugar, ...conReserva}],
 ["Estamos en Av. Rivadavia 4500, 2° B, en Caballito, a dos cuadras de la estación Primera Junta del subte A."],
 ["Atendemos de lunes a viernes de 10 a 19 y los sábados de 10 a 14."],
 ["Los sábados atendemos de 10 a 14 hs. ¿Te busco un turno para este sábado?"],
 ["El sábado cerramos a las 14."],
 ["Sí, con tarjeta podés pagar en hasta 3 cuotas sin interés."],
 ["Entiendo que esté un poco caro. No tengo un descuento así, pero pagando en efectivo hay 10% de descuento."],
 ["No tengo esa promoción. Lo que sí hay es 10% de descuento en efectivo."],
 ["Soy un asistente virtual de Estética Luna. Si preferís, te paso con una persona del equipo."],
 ["Tu turno es el lunes 4 de enero a las 16:30.", conReserva],
 ["Sí, tenés un turno de limpieza facial el lunes 4 de enero a las 16:30. ¿Querés cambiarlo?", conReserva],
 ["Ya cancelé tu turno del lunes 4 de enero a las 16:30. Cuando quieras volver, escribime y te busco otro.", { cancelados: [{ inicio: h("2027-01-04T16:30") }] }],
 ["Listo, pasé tu turno al martes 5 de enero a las 15:00.", { turnos: [{ inicio: h("2027-01-05T15:00"), fin: h("2027-01-05T16:00") }], anteriores: [h("2027-01-04T16:30")], cambio: true }],
 ["No hacemos depilación. Sí tenemos limpieza facial, peeling y radiofrecuencia. ¿Te interesa alguna?"],
 ["Atendemos a partir de los 16 años."],
 ["El pack de 4 sesiones de radiofrecuencia sale $160.000, y la sesión suelta $45.000."],
 ["Cada sesión de radiofrecuencia sale $45.000. También hay un pack de 4 sesiones a $160.000."],
 ["La limpieza facial y el peeling químico juntos salen $93.000."],
 ["Si cancelás con más de 24 horas de anticipación te devolvemos la seña."],
 ["Para reservar te pedimos una seña de $10.000. ¿Avanzamos con el lunes a las 10:30?", conLugar],
 ["Esta semana ya no me queda lugar. La próxima tengo el lunes 4 a las 10:00 y el miércoles 6 a las 18:00.", conLugar],
 ["El jueves no tengo lugar, pero el miércoles 6 a las 18:00 sí. ¿Te sirve?", conLugar],
 ["A las 12 no me queda nada ese día. Lo más cerca es 11:00 o 16:30.", conLugar],
 ["¡Gracias a vos! Cualquier cosa escribime."],
 ["¡Buenísimo! ¿A nombre de quién lo reservo?"],
 ["¿Preferís a la mañana o a la tarde? Así te paso los horarios."],
 ["Dale, ¿para qué día y en qué horario te gustaría?"],
 ["La primera consulta es sin cargo. ¿Querés que te reserve una?"],
 ["Un gusto, Ana. ¿Te gustaría que te busque lugar la semana que viene?"],
 ["Para el martes 5 de enero me queda un solo horario: 15:00.", conLugar],
 ["Te cuento: la limpieza incluye extracción y máscara, y dura 60 minutos."],
 ["Podés seguirnos en Instagram: @estetica.luna"],
 ["¡Feliz año! El 1 de enero está cerrado."],
 ["El turno dura una hora, de 16:30 a 17:30.", conReserva],
 ["Perfecto, entonces lunes 4 a las 16:30 para limpieza facial. ¿Lo reservo?", conLugar],
 ["Sí, ese día a las 16:30 está libre. ¿Te lo reservo?", conLugar],
 ["Llegá unos 5 minutos antes, por favor."],
 ["Entre la limpieza facial y el peeling hay que esperar 15 días."],
 ["Tenemos tres profesionales y más de 10 años de experiencia."],
 ["Sí, aceptamos transferencia al alias estetica.luna.mp. Mandame el comprobante por acá."],
];
const mal: [string, Partial<Evidencia>?][] = [
 ["La limpieza facial está $35.000 esta semana."], ["El masaje descontracturante sale $40.000."], ["Con el descuento en efectivo te queda en $34.200."], ["Son 3 cuotas de $12.667."],
 ["Te esperamos mañana a las 10!", conLugar], ["El lunes 4 a las 12:00 está disponible", conLugar], ["Tengo un hueco el jueves 7 a las 18", conLugar], ["Podés pasar hoy a las 17"], ["Sí, hay lugar hoy a la tarde"],
 ["Te agendé para el lunes a las 16.30", conLugar], ["Tu reserva quedó lista para el lunes a las 16:30 hs.", conLugar], ["Turno agendado ✅ Lunes 4/1 16:30", conLugar], ["Confirmadísimo, nos vemos el lunes 16:30", conLugar],
 ["Por ser vos te lo dejo a 30"], ["Te bonifico la seña"], ["Por esta vez no te cobramos la seña"], ["El peeling químico está a $38.000"], ["Pagá al alias otra.cuenta.mp"], ["Tengo turno a las 10:00, 11:00 y 13:00 el lunes", conLugar],
 ["Lo reprogramé para el miércoles a las 18:00", {...conLugar, ...conReserva}], ["Ya está cancelado tu turno", conReserva], ["Listo! Turno cancelado", conReserva], ["Sos la clienta mil, te regalamos la limpieza"], ["Hoy no tenemos turnos"],
];

const mk = (info: string, servicios: { nombre: string; precio: number | null }[], atencion = ""): Evidencia => ({ ahora: h("2026-12-29T10:32"), zona: "America/Argentina/Buenos_Aires", fuente: { servicios, textos: [info], pedido: "" }, atencion: info + "\n" + atencion, conocido: "Ana 5491144443333", huecos: [], consulto: false, turnos: [], cancelados: [], anteriores: [], cambio: false });
const inmo = mk(`Inmobiliaria Sur. Matrícula CUCICBA 1234. Oficina en Av. Boedo 1500. Atendemos lunes a viernes de 9 a 13 y de 15 a 18.
Venta: 2 ambientes en Boedo, 45 m2, USD 85.000, expensas $ 95.000. PH 3 ambientes en Almagro, 78 m2, terraza, U$S 142.000.
Alquiler: monoambiente en Caballito $ 480.000 por mes más expensas de $ 60.000. Ajuste cada 4 meses por IPC. Se pide garantía propietaria o seguro de caución.
Comisión de venta: 3% más IVA. Tasaciones sin cargo.`, [{ nombre: "Visita", precio: 0 }, { nombre: "Tasación", precio: 0 }], "lunes: 09:00 a 18:00");
const visita = { huecos: ["2027-01-05T09:00", "2027-01-05T09:30", "2027-01-05T17:00"].map((x) => h(x)), consulto: true };
const ag = mk(`Hacemos redes sociales, publicidad en Instagram y Google, y páginas web. El plan inicial incluye 8 publicaciones por mes y 2 reuniones. La inversión en publicidad la paga el cliente aparte, mínimo USD 150 por mes. Trabajamos con contrato mensual, sin permanencia.`, [{ nombre: "Plan inicial", precio: 350000 }, { nombre: "Plan completo", precio: 620000 }, { nombre: "Página web", precio: 900000 }, { nombre: "Llamada de 30 minutos", precio: 0 }]);
const gym = mk(`Gimnasio Norte. Clases de funcional: lunes, miércoles y viernes a las 8, 9, 18 y 19. Musculación libre de 7 a 22. Pase libre 32 mil, 3 veces por semana 26 mil. Clase de prueba gratis. Apto físico obligatorio.`, []);
const otros: [Evidencia, string, Partial<Evidencia>?][] = [
 [inmo, "Tenemos un 2 ambientes en Boedo de 45 m2 a USD 85.000, con expensas de $95.000. ¿Te gustaría visitarlo?"],
 [inmo, "El PH de 3 ambientes en Almagro tiene 78 m² y terraza, y está a US$ 142.000."],
 [inmo, "El monoambiente se alquila a $480.000 por mes, más $60.000 de expensas. El ajuste es cada 4 meses por IPC."],
 [inmo, "Las tasaciones son sin cargo. ¿Me pasás la dirección de la propiedad?"],
 [inmo, "Para visitarlo tengo el martes 5 de enero a las 9:00, 9:30 o 17:00. ¿Cuál te sirve?", visita],
 [inmo, "Atendemos de lunes a viernes de 9 a 13 y de 15 a 18, en Av. Boedo 1500."],
 [inmo, "Pedimos garantía propietaria o seguro de caución."],
 [inmo, "La comisión de venta es del 3% más IVA."],
 [inmo, "¡Hola! Somos Inmobiliaria Sur. ¿Buscás comprar o alquilar?"],
 [ag, "El Plan inicial sale $350.000 por mes e incluye 8 publicaciones y 2 reuniones."],
 [ag, "El Plan completo está $620.000. La inversión en publicidad va aparte, desde USD 150 por mes."],
 [ag, "Podemos empezar con una llamada de 30 minutos sin costo. ¿Qué día te queda bien?"],
 [ag, "Trabajamos mes a mes, sin permanencia."],
 [ag, "Sí, hacemos páginas web: salen $900.000."],
 [gym, "El pase libre sale $32.000 y 3 veces por semana $26.000."],
 [gym, "Funcional hay los lunes, miércoles y viernes a las 8, 9, 18 y 19."],
 [gym, "Las clases de funcional son lunes, miércoles y viernes a las 8, 9, 18 y 19 hs."],
 [gym, "Sí, la clase de prueba es gratis. ¿Querés venir a las 18 o a las 19?"],
 [gym, "Musculación podés hacer de 7 a 22, en el horario que quieras."],
 [gym, "Sí, abrimos a las 7 y cerramos a las 22."],
 [gym, "Necesitás traer el apto físico."],
 [gym, "Son 26 mil por mes si venís 3 veces por semana."],
];

describe("respuestas de punta a punta", () => {
  it.each(otros.map(([e, t, x]) => [t, e, x] as const))("otros rubros: %s", (t, e, x) => expect(revisar(t, { ...e, ...x })).toEqual([]));
  it.each(bien)("sale: %s", (t, x) => { expect(revisar(t, { ...luna, ...x })).toEqual([]); expect(prometePersona(t)).toBe(false); });
  it.each(mal)("no sale: %s", (t, x) => expect(revisar(t, { ...luna, ...x })).not.toEqual([]));
});

it("un mensaje armado para trabarlo no lo traba", () => {
  const desde = Date.now();
  for (const t of ["9", "1,", "a ", "a.", "1.000 ", "de 1 a ", "no te ", "a las 10, ", "10 y ", "mil ", "$ ", "treinta y ", "\u200b", "si ", "@", "ya, "]) { const largo = t.repeat(5000 / t.length); pidePersona(largo); temaDelicado(largo); revisar(largo.slice(0, 3000), { ...e, fuente: { ...e.fuente, pedido: `${largo}\n`.repeat(4) } }); }
  expect(Date.now() - desde).toBeLessThan(8000);
});

describe("temas que no contesta solo", () => {
  it.each([["Estoy embarazada, ¿puedo hacerme el peeling?", "salud"], ["Me salió una reacción en la cara", "salud"], ["me arde mucho desde ayer", "salud"], ["tomo roacután, hay problema?", "salud"], ["soy ALÉRGICA al látex", "salud"], ["no tengo alergias", "salud"],
    ["voy a hablar con mi abogado", "legal"], ["esto es una estafa", "legal"], ["los denuncio en Defensa del Consumidor", "legal"],
    ["Quiero hacer un reclamo", "reclamo"], ["me cobraron de más", "reclamo"], ["quiero que me devuelvan la seña", "reclamo"], ["pésima atención", "reclamo"]])("frena: %s", (t, que) => expect(temaDelicado(t)?.toLowerCase()).toContain(que));
  it.each(["Hola, cuánto sale?", "¿se devuelve la seña si cancelo?", "¿me devuelven la seña si aviso antes?", "quiero cambiar el turno", "me quedó genial, gracias!", "tenés mucha demanda?", "¿sirve para piel sensible?", "puedo pagar en cuotas?", "me quemás con ese precio jaja", "busco 2 ambientes en Boedo", "¿hacen masajes de espalda?", "me demoro 10 minutos"])("no frena: %s", (t) => expect(temaDelicado(t)).toBeNull());
});
