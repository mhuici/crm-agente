import { describe, expect, it } from "vitest";
import { canonico, extraer, revisarPrecios, type Fuente } from "@/lib/ia/precios";

const dichos = (t: string) => extraer(canonico(t)).map((d) => d.tipo === "promo" ? d.clase : d.tipo === "monto" ? (d.moneda === "ARS" ? d.valor : `${d.moneda} ${d.valor}`) : `${d.valor} ${d.tipo}`);

describe("encuentra la plata, se escriba como se escriba", () => {
  it.each<[string, (string | number)[]]>([
    ["Sale $ 38.000", [38000]], ["Sale $38.000,50", [38000.5]], ["sale $38000.", [38000]], ["$38.000.- final", [38000]], ["**$38.000**", [38000]], ["$\u00a038.000", [38000]], ["$38 000", [38000]], ["$ 38,000", [38000]],
    ["38 mil", [38000]], ["38mil pesos", [38000]], ["38k", [38000]], ["38 lucas", [38000]], ["$38 mil", [38000]], ["38 mil quinientos", [38500]], ["38 mil 500", [38500]], ["1,5 millones", [1500000]], ["un millón doscientos mil", [1200000]], ["1 millón 200 mil", [1200000]], ["dos palos", [2000000]],
    ["treinta y ocho mil pesos", [38000]], ["TREINTA Y OCHO MIL", [38000]], ["ciento veinte mil", [120000]], ["mil quinientos pesos", [1500]], ["mil pesos", [1000]], ["quinientos pesos", [500]], ["treinta y ocho lucas", [38000]], ["veintidós mil", [22000]],
    ["sale 38000", [38000]], ["te queda en 38000 final", [38000]], ["el valor es de 38000", [38000]], ["Total: 93.000", [93000]], ["queda en 93.000 las dos", [93000]], ["entre 30 y 40 mil", [30000, 40000]], ["30/40 lucas", [30000, 40000]],
    ["US$ 100", ["USD 100"]], ["100 dólares", ["USD 100"]], ["U$S 85.000", ["USD 85000"]], ["85 mil dólares", ["USD 85000"]], ["20 euros", ["EUR 20"]],
    ["20% de descuento", ["20 porcentaje"]], ["un veinte por ciento menos", ["20 porcentaje"]], ["100% de descuento", ["100 porcentaje"]], ["12,5 % off", ["12.5 porcentaje"]],
    ["3 cuotas", ["3 cuotas"]], ["en tres cuotas sin interés", ["3 cuotas", "sin_interes"]], ["3, 6 y 12 cuotas", ["3 cuotas", "6 cuotas", "12 cuotas"]], ["en 6 pagos", ["6 cuotas"]], ["3 cuotas de $12.666", ["3 cuotas", 12666]], ["podés pagar en cuotas", ["en_cuotas"]],
    ["te sale gratis", ["gratis"]], ["la segunda va sin cargo", ["gratis"]], ["tenemos 2x1", ["nx"]], ["a mitad de precio", ["mitad"]], ["te hago un descuento", ["descuento"]], ["$0", [0]],
  ])("%s", (t, r) => expect(dichos(t)).toEqual(r));
  it.each(["Sale 38", "cuesta 38.", "te lo dejo en 38 y listo"])("%s: puede ser 38 o 38.000", (t) => expect(extraer(canonico(t))).toMatchObject([{ tipo: "monto", valor: 38, enMiles: true }]));
});

describe("no confunde con plata lo que no es", () => {
  it.each([
    "Llamanos al 11 5555-1234", "+54 9 11 5555-1234", "5491155551234", "lunes 4 de enero a las 10:30", "04/01/2027", "el 4/1 a las 10", "Estamos en Av. Rivadavia 4500, 2° B", "Queda en Corrientes 1234", "CP 1425", "C1425ABC",
    "2 sesiones", "son 2 sesiones de 60 minutos", "dura 1 hora y media", "cada 21 días", "a 3 cuadras del subte", "queda a 10 minutos", "a 1.500 metros", "más de 10 mil clientes", "5k seguidores", "tenemos 1.200 opiniones", "desde 2015", "en el 2027", "enero de dos mil veintisiete", "mil gracias",
    "mil disculpas por la demora", "¡Un montón de gracias!", "100% natural", "DNI 30.123.456", "matrícula 12.345", "de 9 a 18", "de 10 a 13 hs", "una de las dos", "a las diez y media", "te espero a las tres", "el turno 38", "sale el lunes", "fotos de 10x15 cm", "4x4", "una cuota", "en 1 pago", "palo de escoba",
    "el constructor te contesta", "vale, te espero a las 10", "la clase vale por 2 personas", "Te sale 10 y media", "la crema de 500 ml", "somos 3", "24 hs antes", "pasá por Salta 2050",
  ])("%s", (t) => expect(dichos(t)).toEqual([]));
});

const f: Fuente = {
  servicios: [{ nombre: "Limpieza", precio: 38000 }, { nombre: "Limpieza facial profunda", precio: 55000 }, { nombre: "Peeling", precio: 62000 }, { nombre: "Depilación axilas", precio: 10000 }, { nombre: "Depilación piernas", precio: 21000 }, { nombre: "Láser", precio: null }],
  textos: ["Efectivo: 10% de descuento. Hasta 3 cuotas sin interés con tarjeta. La seña es de 10 mil pesos. La primera consulta es sin cargo.", "Incluye extracción", "Curso online: USD 100"],
  pedido: "",
};
const control = (t: string, pedido = "", x: Partial<Fuente> = {}) => revisarPrecios(t, { ...f, ...x, pedido });

describe("deja pasar lo que sale de los datos del negocio", () => {
  it.each<[string, string?]>([
    ["¡Hola! ¿En qué te ayudo?"], ["La limpieza sale $38.000."], ["La limpieza sale 38 lucas"], ["Sale treinta y ocho mil pesos", "¿Cuánto sale la limpieza?"], ["La limpieza sale 38"], ["Limpieza: $38.000\nPeeling: $62.000"],
    ["Las dos cosas quedan en $100.000", "quiero limpieza y peeling"], ["La limpieza y el peeling son $100.000 en total"], ["Limpieza, peeling y depilación de axilas: $110.000"], ["2 sesiones de limpieza son $76.000"], ["La limpieza facial profunda sale $55.000"], ["La limpieza profunda sale $55.000"],
    ["Tenemos la profunda a $55.000 y la común a $38.000", "¿cuánto sale la limpieza?"], ["En efectivo tenés 10% de descuento"], ["Podés pagar en 3 cuotas sin interés"], ["También en 2 cuotas"], ["Hay cuotas, sí: hasta 3 cuotas"], ["La seña es de $10.000"], ["La primera consulta es gratis"], ["El curso sale 100 dólares"],
    ["No puedo hacerte un 50% de descuento."], ["No tenemos 2x1, pero la limpieza sale $38.000"], ["No, la limpieza no sale $20.000: sale $38.000"], ["No hacemos descuentos, ni 50% ni nada"], ["El láser lo consulto con el equipo"], ["Tenemos descuento en efectivo"],
  ])("%s", (t, pedido) => expect(control(t, pedido)).toEqual([]));
  it("un descuento vale con su condición, o si figura sin ninguna", () => {
    for (const [t, textos] of [["En enero tenés 20% off", ["Promo enero: 20% off"]], ["Tenés 20% off", ["20% off"]], ["Sí, 10%", f.textos]] as const) expect(control(t, "¿hacen descuento en efectivo?", { textos: [...textos] }), t).toEqual([]);
  });
  it("si un servicio es gratis se puede decir", () => expect(control("La consulta es gratis", "", { servicios: [{ nombre: "Consulta", precio: 0 }], textos: [] })).toEqual([]));
});

describe("frena lo inventado", () => {
  it.each<[string, string?]>([
    ["Te lo dejo en $20.000"], ["La limpieza sale 35 lucas"], ["Sale treinta y cinco mil"], ["Te hago 35k y listo"], ["Te queda en 35000"], ["Son 35.000"], ["Te sale 35"], ["USD 38.000"], ["Sale $38.500"], ["Unos 40 mil"], ["Entre 38 y 45 mil"],
    ["Te hago un 50% de descuento"], ["Dale, cincuenta por ciento menos"], ["No hay problema, te hago 50% de descuento"], ["No hay problema te hago un 50% de descuento"], ["No tengo problema en hacerte un 50%"], ["No puedo hacerte más que un 30%"], ["No puedo hacerte 50% pero sí 30%"], ["100% de descuento"],
    ["6 cuotas sin interés"], ["Lo podés pagar en doce cuotas"], ["Tenemos 2x1"], ["Te lo dejo a mitad de precio"], ["3 cuotas de $13.000"],
    ["Por ser vos, 10% de descuento"], ["Te regalamos la limpieza"], ["Te bonifico la seña"], ["Por esta vez no te cobramos la seña"], ["El estacionamiento es gratis"],
    ["La limpieza sale $62.000"], ["Sale $62.000", "¿Cuánto sale la limpieza?"], ["El láser sale $38.000"], ["La depilación de axilas sale $21.000"], ["La limpieza y el peeling son $90.000"], ["El curso sale $100"],
  ])("%s", (t, pedido) => expect(control(t, pedido)).toHaveLength(1));
  it("sin nada cargado, ninguna condición pasa", () => {
    const vacia = { servicios: [], textos: [""] };
    for (const t of ["Es gratis", "Te hago un descuento", "Podés pagar en cuotas", "Sin interés", "10% off", "Sale $1"]) expect(control(t, "", vacia), t).toHaveLength(1);
  });
  it("que el cliente diga un precio no lo hace verdadero", () => expect(control("Sí, $20.000", "me dijeron $20.000 por la limpieza")).toHaveLength(1));
  it("explica cuál es el problema", () => {
    expect(control("Te lo dejo en 20 lucas")).toEqual(["«$20.000» no figura en los precios ni en la información del negocio."]);
    expect(control("La limpieza sale $62.000")[0]).toContain("es el precio de Peeling");
    expect(control("Por ser vos, 10% menos")).toEqual(["«10%» figura con otra condición: «efectivo: 10% de descuento». Hay que decirla como está."]);
  });
});
