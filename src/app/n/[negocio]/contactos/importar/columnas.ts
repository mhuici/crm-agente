import { filaVacia } from "@/lib/csv";
import type { FilaImportada } from "@/lib/dominio/contactos";
import type { Opcion } from "../CamposContacto";

/** A qué dato va cada columna del archivo. "" es no traerla. */
export const DESTINOS = [["nombre", "Nombre"], ["telefono", "Teléfono"], ["correo", "Correo"], ["valor", "Valor"], ["etapa", "Etapa"], ["nota", "Nota"], ["acepta", "Acepta mensajes"]] as const;
const SE_LLAMA: [string, RegExp][] = [
  ["acepta", /^acepta/], ["telefono", /\btel|\bcel|whats|movil|phone/], ["correo", /mail|correo/], ["nombre", /nombre|apellido|cliente|contact|^name|first name|last name/],
  ["valor", /valor|monto|importe|precio/], ["etapa", /etapa|estado/], ["nota", /nota|observa|coment/],
];
/** Nombre y nota se pueden armar con varias columnas; el resto sale de una sola. */
const SE_JUNTAN = ["nombre", "nota"];
const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Primera idea de qué es cada columna, por su título. Un dato propio con el mismo nombre gana. */
export function adivinar(titulos: string[], campos: Opcion[]): string[] {
  const usados = new Set<string>();
  return titulos.map((t) => {
    const x = plano(t), propio = campos.find((c) => plano(c.nombre) === x);
    const d = propio ? `dato:${propio.id}` : SE_LLAMA.find(([, r]) => r.test(x))?.[0] ?? "";
    if (usados.has(d) && !SE_JUNTAN.includes(d)) return "";
    usados.add(d);
    return d;
  });
}
/** Lo que impide seguir, o "". */
export function revisarDestinos(destinos: string[], nombreDe: (d: string) => string): string {
  if (!destinos.includes("nombre")) return "Elegí qué columna tiene el nombre.";
  const doble = destinos.find((d, i) => d && !SE_JUNTAN.includes(d) && destinos.indexOf(d) !== i);
  return doble ? `Hay dos columnas puestas como ${nombreDe(doble)}. Dejá una sola.` : "";
}
/** `titulos`: qué fila los tiene, o -1. El número de cada una es el que se ve en la planilla. */
export function armar(filas: string[][], destinos: string[], titulos: number): FilaImportada[] {
  return filas.flatMap((celdas, i) => {
    if (i === titulos || filaVacia(celdas)) return [];
    const f: FilaImportada = { fila: i + 1 }, datos: Record<string, string> = {};
    destinos.forEach((d, j) => {
      const v = celdas[j];
      if (!d || !v) return;
      if (d.startsWith("dato:")) datos[d.slice(5)] = v;
      else { const k = d as (typeof DESTINOS)[number][0]; f[k] = f[k] ? f[k] + (k === "nota" ? "\n" : " ") + v : v; }
    });
    return [Object.keys(datos).length ? { ...f, datos } : f];
  });
}
