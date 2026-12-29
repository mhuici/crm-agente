import "server-only";
import { ErrorNegocio } from "../errores";
import type { Llamar } from "./nucleo";

export type Decision = { tipo: "responder"; texto: string } | { tipo: "persona"; motivo: string; texto?: string };

/**
 * Decide qué contestar en una charla. Puede reservar turnos o mover al contacto con el que habla, pero no manda ni guarda mensajes:
 * eso lo hace quien la llama (src/lib/whatsapp). `persona`: el agente frena; si trae `texto`, se manda antes de frenar.
 */
export async function pensarRespuesta(negocioId: string, conversacionId: string, o: { llamar?: Llamar } = {}): Promise<Decision> {
  void negocioId; void conversacionId; void o;
  throw new ErrorNegocio("pendiente", "El agente de atención todavía no está.");
}
