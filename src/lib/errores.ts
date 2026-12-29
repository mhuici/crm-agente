/** Error que se le puede mostrar tal cual a quien usa el CRM (y al agente, que lo lee como resultado). */
export class ErrorNegocio extends Error {
  constructor(public codigo: string, mensaje: string) {
    super(mensaje);
    this.name = "ErrorNegocio";
  }
}

export const sinAcceso = () => new ErrorNegocio("sin_acceso", "No tenés acceso a este negocio.");
export const noEsta = (que: string) => new ErrorNegocio("no_esta", `${que} no existe o ya no está.`);

const DE_LA_BASE: Record<string, [string, string]> = {
  turno_sin_encimar: ["turno_ocupado", "Ese horario ya está ocupado. Elegí otro."],
  contacto_negocio_id_telefono_key: ["telefono_repetido", "Ya hay un contacto con ese teléfono."],
  etapa_nombre: ["nombre_repetido", "Ya hay una etapa con ese nombre."],
  campo_nombre: ["nombre_repetido", "Ya hay un dato con ese nombre."],
  canal_numero_id_key: ["numero_en_uso", "Ese número ya está conectado en otro negocio. Primero desconectalo de ahí."],
};

/** Traduce los rechazos de la base a algo entendible. Lo que no conoce lo devuelve igual. */
export function traducir(e: unknown): unknown {
  if (!(e instanceof Error) || e instanceof ErrorNegocio) return e;
  const { code, constraint } = e as Error & { code?: string; constraint?: string };
  if (constraint && DE_LA_BASE[constraint]) return new ErrorNegocio(...DE_LA_BASE[constraint]);
  if (code === "42501") return e.message === "sin_acceso" ? sinAcceso() : new ErrorNegocio("sin_permiso", "Tu usuario no puede hacer eso. Pedíselo a quien administra el negocio.");
  if (e.message === "cambio_posterior") return new ErrorNegocio("cambio_posterior", "No se puede deshacer: alguien cambió algo después.");
  if (e.message === "invitacion_vencida") return new ErrorNegocio("invitacion_vencida", "La invitación venció o ya se usó. Pedí una nueva.");
  if (code === "23503") return new ErrorNegocio("en_uso", "No se puede: algo de lo que elegiste ya no está, o se está usando en otra parte. Recargá la página y fijate.");
  // Un número, una fecha o una letra que la base no puede guardar. 22021 y 22P05 son el carácter nulo, que viene al pegar desde algunos programas.
  if (code && ["23514", "22P02", "22003", "22001", "22007", "22008", "22021", "22P05"].includes(code)) return new ErrorNegocio("dato_invalido", "Hay algo que no se puede guardar así. Revisá los números, las fechas y los textos muy largos.");
  return e;
}
