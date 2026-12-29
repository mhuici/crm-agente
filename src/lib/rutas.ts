/** Solo rutas propias: nada de "//otro-sitio.com" ni "/\otro-sitio.com" después de entrar. */
export function rutaPropia(r: unknown): string {
  return typeof r === "string" && /^\/(?![/\\])[\w\-./~%?=&]*$/.test(r) ? r : "/";
}
