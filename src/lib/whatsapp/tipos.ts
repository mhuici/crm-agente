// Qué se hace con cada tipo de archivo que manda un cliente. Lo usan la pantalla y la ruta que lo entrega.
export interface Adjunto { id: string; mime: string; nombre: string }
/** Lo que WhatsApp guarda un archivo recibido. */
export const DIAS_ARCHIVO = 7;

const DOC = "application/vnd.openxmlformats-officedocument";
/** Lista cerrada: lo que no está acá se baja como archivo suelto, sin decir qué es. SVG y HTML no están a propósito: pueden traer código. */
const TIPOS: Record<string, { clase: "imagen" | "audio" | "video" | "archivo"; extension: string }> = {
  "image/jpeg": { clase: "imagen", extension: "jpg" }, "image/png": { clase: "imagen", extension: "png" }, "image/webp": { clase: "imagen", extension: "webp" },
  "audio/ogg": { clase: "audio", extension: "ogg" }, "audio/mpeg": { clase: "audio", extension: "mp3" }, "audio/mp4": { clase: "audio", extension: "m4a" }, "audio/aac": { clase: "audio", extension: "aac" }, "audio/amr": { clase: "audio", extension: "amr" },
  "video/mp4": { clase: "video", extension: "mp4" }, "video/3gpp": { clase: "video", extension: "3gp" },
  "application/pdf": { clase: "archivo", extension: "pdf" }, "text/plain": { clase: "archivo", extension: "txt" },
  "application/msword": { clase: "archivo", extension: "doc" }, [`${DOC}.wordprocessingml.document`]: { clase: "archivo", extension: "docx" },
  "application/vnd.ms-excel": { clase: "archivo", extension: "xls" }, [`${DOC}.spreadsheetml.sheet`]: { clase: "archivo", extension: "xlsx" },
  "application/vnd.ms-powerpoint": { clase: "archivo", extension: "ppt" }, [`${DOC}.presentationml.presentation`]: { clase: "archivo", extension: "pptx" },
};
const MUESTRA: Record<string, string> = { imagen: "imagen", sticker: "imagen", audio: "audio", video: "video" };

/** Con qué tipo se entrega y si se puede mostrar en la charla. Un documento siempre se baja, aunque sea una foto. */
export function tratar(tipo: string, a: Pick<Adjunto, "mime">): { mime: string; clase: "imagen" | "audio" | "video" | "archivo"; conocido: boolean; extension: string } {
  const mime = a.mime.split(";")[0].trim().toLowerCase(), t = Object.hasOwn(TIPOS, mime) ? TIPOS[mime] : undefined;
  return { mime: t ? mime : "application/octet-stream", clase: t && MUESTRA[tipo] === t.clase ? t.clase : "archivo", conocido: !!t, extension: t?.extension ?? "" };
}

/** Un nombre que se puede guardar en cualquier sistema y no engaña: sin rutas, sin caracteres invisibles y con la extensión de lo que es. */
export function nombreSeguro(nombre: string, tipo: string, a: Pick<Adjunto, "mime">): string {
  const { extension } = tratar(tipo, a);
  const limpio = (nombre.split(/[/\\]/).at(-1) ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/[<>:"|?*%]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
  const partes = /^(.*?)(\.[^.]{1,10})?$/.exec(limpio)!, base = Array.from(partes[1]).slice(0, 80).join("").trim() || (tipo === "documento" ? "archivo" : tipo), suya = partes[2] ?? "";
  return !extension || suya.toLowerCase() === `.${extension}` || (extension === "jpg" && suya.toLowerCase() === ".jpeg") ? base + suya : `${base}${suya}.${extension}`;
}
