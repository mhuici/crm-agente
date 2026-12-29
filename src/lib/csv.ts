// Archivos CSV como los que guardan Excel y Google Sheets. Se usa en el navegador y en el servidor.

/** Pasa los bytes de un archivo a texto. Lo que no es UTF-8 se toma como Windows-1252, que es lo que guarda Excel. */
export function leerTexto(bytes: Uint8Array): string {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error("Ese es un archivo de Excel, no un CSV. Abrilo, elegí Guardar como y ahí el formato CSV.");
  const con = (codigo: string, fatal = false) => new TextDecoder(codigo, { fatal }).decode(bytes).normalize("NFC");
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return con("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return con("utf-16be");
  let t: string;
  try { t = con("utf-8", true); } catch { t = con("windows-1252"); }
  if (t.includes("\0")) throw new Error("Ese archivo no es un CSV. Desde Excel o Google Sheets, guardalo o descargalo como CSV.");
  return t;
}

/** El separador que más aparece en la primera fila, sin contar lo que está entre comillas. */
function separador(t: string): string {
  const veces: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let adentro = false;
  for (const x of t) {
    if (x === '"') adentro = !adentro;
    else if (!adentro && (x === "\n" || x === "\r")) break;
    else if (!adentro && x in veces) veces[x]++;
  }
  return Object.keys(veces).reduce((a, b) => (veces[b] > veces[a] ? b : a));
}

/** Filas y celdas. Conserva las filas vacías, para que el número de fila sea el que se ve en la planilla. */
export function leerCsv(texto: string): string[][] {
  let t = texto.replace(/^\uFEFF/, "");
  const aviso = /^sep=(.)\r?\n/i.exec(t); // así le dice Excel a Excel qué separador usa
  if (aviso) t = t.slice(aviso[0].length);
  const sep = aviso?.[1] ?? separador(t);
  const filas: string[][] = [];
  let fila: string[] = [], celda = "", i = 0, abierta = 0;
  const cerrarFila = () => { fila.push(celda); filas.push(fila); fila = []; celda = ""; };
  while (i < t.length) {
    const x = t[i];
    if (abierta) {
      if (x !== '"') celda += x;
      else if (t[i + 1] === '"') { celda += '"'; i++; }
      else abierta = 0;
    } else if (x === '"' && celda === "") abierta = filas.length + 1;
    else if (x === sep) { fila.push(celda); celda = ""; }
    else if (x === "\n" || x === "\r") { if (x === "\r" && t[i + 1] === "\n") i++; cerrarFila(); }
    else celda += x;
    i++;
  }
  if (abierta) throw new Error(`Hay una comilla sin cerrar en la fila ${abierta}. Corregila en la planilla y volvé a guardar el archivo.`);
  if (celda || fila.length) cerrarFila();
  // Nuestro exportador le pone un apóstrofo adelante a lo que una planilla tomaría como fórmula.
  return filas.map((f) => f.map((c) => c.replace(/^'(?=[=+\-@\t\r])/, "").trim()));
}
export const filaVacia = (f: string[]) => f.every((c) => !c);

const celda = (v: string | number | null) => {
  if (typeof v === "number") return String(v).replace(".", ",");
  // Un nombre como "=HYPERLINK(...)" lo pudo escribir cualquiera por WhatsApp: que la planilla no lo ejecute.
  const t = (v ?? "").replace(/^(?=\s*[=+\-@＝＋－＠]|[\t\r])/, "'");
  return /[",;\t\r\n]/.test(t) || t !== t.trim() ? `"${t.replaceAll('"', '""')}"` : t;
};
/** Con punto y coma y marca de UTF-8, que es como lo abre bien Excel en español. Google Sheets lo reconoce igual. */
export const hacerCsv = (filas: (string | number | null)[][]) => "\uFEFF" + filas.map((f) => f.map(celda).join(";")).join("\r\n") + "\r\n";
