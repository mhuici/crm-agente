import type { Ficha } from "./navegador/negocio";

const corrido = (desde: string, hasta: string) => [{ desde, hasta }];
const semana = [{ desde: "09:00", hasta: "13:00" }, { desde: "15:00", hasta: "19:00" }];
const ESTETICA: Ficha = {
  nombre: "Estética Alma", rubro: "Centro de estética",
  info: `Estamos en Av. de los Aromos 450, Córdoba. La entrada es por el local de la planta baja.
Se puede pagar en efectivo, por transferencia o con tarjeta de débito. No tomamos tarjeta de crédito.
Con 24 horas de aviso, el turno se puede cambiar sin costo.
Atendemos con turno.`,
  servicios: [
    { nombre: "Limpieza facial", duracion: 60, precio: 28000, sena: null, detalle: "Incluye extracción y máscara." },
    { nombre: "Depilación definitiva piernas", duracion: 60, precio: 35000, sena: 10000, detalle: "" },
    { nombre: "Perfilado de cejas", duracion: 30, precio: 12000, sena: null, detalle: "" },
    { nombre: "Peeling", duracion: 60, precio: null, sena: null, detalle: "El precio depende de la evaluación previa." },
  ],
  dias: [[], semana, semana, semana, semana, semana, [{ desde: "09:00", hasta: "13:00" }]],
  saber: [{ pregunta: "¿Tengo que ir sin maquillaje a la limpieza facial?", respuesta: "No hace falta. Antes de empezar te sacamos el maquillaje en el local." }],
};
const BARBERIA: Ficha = {
  nombre: "Barbería El Molino", rubro: "Barbería",
  info: `Estamos en Pasaje del Molino 120, Rosario, a la vuelta de la plaza.
Se puede pagar en efectivo o por transferencia.
Con turno o por orden de llegada, pero el turno tiene prioridad.
Atendemos chicos desde los 4 años.`,
  servicios: [
    { nombre: "Corte", duracion: 30, precio: 14000, sena: null, detalle: "" },
    { nombre: "Corte y barba", duracion: 60, precio: 20000, sena: null, detalle: "" },
    { nombre: "Color", duracion: 90, precio: null, sena: null, detalle: "El precio depende del largo y se confirma en el local." },
  ],
  dias: [[], [], corrido("10:00", "20:00"), corrido("10:00", "20:00"), corrido("10:00", "20:00"), corrido("10:00", "20:00"), corrido("09:00", "18:00")],
  saber: [{ pregunta: "¿Puedo elegir quién me corta?", respuesta: "Sí, avisanos el nombre al sacar el turno y lo anotamos." }],
};
const TALLER: Ficha = {
  nombre: "Taller Los Robles", rubro: "Taller mecánico",
  info: `Estamos en Ruta de los Robles 2300, Mendoza.
Se puede pagar en efectivo, por transferencia o con tarjeta de débito.
El auto se deja a la hora del turno y se retira en el día. Si hace falta un repuesto, avisamos antes de comprarlo.
Los trabajos tienen 90 días de garantía.`,
  servicios: [
    { nombre: "Cambio de aceite y filtro", duracion: 60, precio: 65000, sena: null, detalle: "Incluye aceite semisintético." },
    { nombre: "Alineación y balanceo", duracion: 60, precio: 48000, sena: null, detalle: "" },
    { nombre: "Diagnóstico con escáner", duracion: 30, precio: 25000, sena: null, detalle: "No incluye la reparación." },
    { nombre: "Reparación de frenos", duracion: 120, precio: null, sena: null, detalle: "El precio se da después de revisar el auto." },
  ],
  dias: [[], ...Array.from({ length: 5 }, () => corrido("08:00", "17:00")), []],
  saber: [{ pregunta: "¿Atienden autos con GNC?", respuesta: "Sí, para mecánica general. No tocamos el equipo de gas." }],
};
const CONSULTORA: Ficha = {
  nombre: "Norte Marketing", rubro: "Agencia de marketing",
  info: `Trabajamos online, con negocios de todo el país.
Se puede pagar por transferencia o con Mercado Pago.
El servicio mensual no tiene permanencia: se corta avisando 15 días antes.
La primera reunión es por videollamada y no tiene costo.`,
  servicios: [
    { nombre: "Primera reunión", duracion: 30, precio: 0, sena: null, detalle: "Por videollamada, sin costo." },
    { nombre: "Auditoría de redes", duracion: 60, precio: 90000, sena: 30000, detalle: "Incluye un informe con mejoras." },
    { nombre: "Manejo mensual de redes", duracion: 60, precio: null, sena: null, detalle: "El precio se arma después de la primera reunión." },
  ],
  dias: [[], ...Array.from({ length: 5 }, () => corrido("09:00", "18:00")), []],
  saber: [{ pregunta: "¿Hacen páginas web?", respuesta: "No. Hacemos redes y publicidad online." }],
};
const DESARROLLADORA: Ficha = {
  nombre: "Edificio Nácar", rubro: "Desarrolladora inmobiliaria",
  info: `Edificio en construcción en Av. de las Gaviotas 1800, Mar del Plata. Estamos en preventa.
Hay monoambientes desde USD 78.000, de un dormitorio desde USD 112.000 y de dos dormitorios desde USD 165.000.
Se puede pagar con un anticipo del 30% y el saldo en cuotas hasta la entrega, que se ajustan por el índice de la construcción.
La entrega está estimada para diciembre de 2028 y puede cambiar.
Las cocheras se venden aparte y el precio lo da un asesor.
Qué unidades quedan, en qué piso y a qué precio final lo confirma un asesor.
Para asesorar a cada interesado nos sirve saber si busca para vivir o invertir, qué tipo de unidad, con qué presupuesto y en qué plazo.`,
  servicios: [
    { nombre: "Visita a la obra", duracion: 60, precio: 0, sena: null, detalle: "Con un asesor, sin costo." },
    { nombre: "Videollamada con un asesor", duracion: 30, precio: 0, sena: null, detalle: "Para quien no puede venir. Sin costo." },
  ],
  dias: [[], ...Array.from({ length: 5 }, () => corrido("10:00", "18:00")), corrido("10:00", "13:00")],
  saber: [{ pregunta: "¿Se puede comprar desde otra ciudad?", respuesta: "Sí. La reunión se hace por videollamada y te mandamos la documentación para revisarla antes de firmar." }],
};
/** Negocios inventados, para probar en distintos rubros sin cargar nada. */
export const EJEMPLOS = [ESTETICA, BARBERIA, TALLER, CONSULTORA, DESARROLLADORA];
export const FICHA_VACIA: Ficha = { nombre: "", rubro: "", info: "", servicios: [{ nombre: "", duracion: 60, precio: null, sena: null, detalle: "" }], dias: [[], semana, semana, semana, semana, semana, []], saber: [] };
