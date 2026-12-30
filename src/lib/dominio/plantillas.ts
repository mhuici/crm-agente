import type { Modelo } from "./negocios";

export type ClavePlantilla = "agencia" | "desarrolladora" | "estetica" | "inmobiliaria" | "vacia";

export const PLANTILLAS: Record<ClavePlantilla, Modelo & { rubro: string }> = {
  estetica: {
    rubro: "Centro de estética",
    etapas: [{ nombre: "Consulta" }, { nombre: "Turno reservado" }, { nombre: "Atendida", tipo: "ganada" }, { nombre: "No siguió", tipo: "perdida" }],
    campos: ["Tratamiento", "Instagram"],
    seguimientos: [{ etapa: "Atendida", dias: 25, texto: "Preguntar cómo quedó y ofrecer la próxima sesión." }],
  },
  agencia: {
    rubro: "Agencia de marketing",
    etapas: [{ nombre: "Nuevo" }, { nombre: "Reunión" }, { nombre: "Propuesta enviada" }, { nombre: "Cliente", tipo: "ganada" }, { nombre: "Perdido", tipo: "perdida" }],
    campos: ["Rubro", "Instagram"],
    seguimientos: [{ etapa: "Propuesta enviada", dias: 3, texto: "Preguntar si pudo ver la propuesta y si tiene dudas." }],
  },
  desarrolladora: {
    rubro: "Desarrolladora inmobiliaria",
    etapas: [{ nombre: "Consulta" }, { nombre: "Calificada" }, { nombre: "Visita" }, { nombre: "Reserva" }, { nombre: "Vendida", tipo: "ganada" }, { nombre: "No compró", tipo: "perdida" }],
    campos: ["Tipología", "Presupuesto", "Plazo", "Forma de pago", "Para vivir o invertir", "Cómo nos conoció"],
    seguimientos: [{ etapa: "Visita", dias: 2, texto: "Preguntar qué le pareció el proyecto y si quiere ver los números con un asesor." }],
  },
  inmobiliaria: {
    rubro: "Inmobiliaria",
    etapas: [{ nombre: "Consulta" }, { nombre: "Visita" }, { nombre: "Reserva" }, { nombre: "Cerrado", tipo: "ganada" }, { nombre: "Perdido", tipo: "perdida" }],
    campos: ["Busca", "Zona", "Presupuesto"],
    seguimientos: [{ etapa: "Visita", dias: 2, texto: "Preguntar qué le pareció la propiedad." }],
  },
  vacia: { rubro: "", etapas: [{ nombre: "Nuevo" }, { nombre: "En curso" }, { nombre: "Ganado", tipo: "ganada" }, { nombre: "Perdido", tipo: "perdida" }], campos: [], seguimientos: [] },
};
