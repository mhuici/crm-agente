import type { Ficha } from "./navegador/negocio";

const semana = [{ desde: "09:00", hasta: "13:00" }, { desde: "15:00", hasta: "19:00" }];
/** Un negocio inventado, para que se pueda probar sin cargar nada. */
export const EJEMPLO: Ficha = {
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
export const FICHA_VACIA: Ficha = { nombre: "", rubro: "", info: "", servicios: [{ nombre: "", duracion: 60, precio: null, sena: null, detalle: "" }], dias: [[], semana, semana, semana, semana, semana, []], saber: [] };
