/** Pone el nombre de pila donde dice {nombre}. Si el contacto quedó guardado con su teléfono, no lo nombra. */
export function completar(texto: string, nombre: string): string {
  const pila = nombre.trim().split(/\s+/)[0];
  return /^\p{L}/u.test(pila) ? texto.replace(/\{nombre\}/gi, () => pila) : texto.replace(/[ \t]*\{nombre\}/gi, "").trimStart();
}
/** Mete `nuevo` donde está el cursor, sin pegarlo a lo que ya había. */
export function insertar(texto: string, desde: number, hasta: number, nuevo: string): string {
  const antes = texto.slice(0, desde), despues = texto.slice(hasta);
  return `${antes}${antes && !/\s$/.test(antes) ? " " : ""}${nuevo}${despues && !/^\s/.test(despues) ? " " : ""}${despues}`;
}
