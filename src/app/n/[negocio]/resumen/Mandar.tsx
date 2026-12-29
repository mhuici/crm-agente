"use client";
import { useState } from "react";
import css from "./resumen.module.css";

/** El texto queda a la vista: se ve qué se va a mandar y, si el navegador no deja copiar, se puede copiar a mano. */
export function Mandar({ texto }: { texto: string }) {
  const [aviso, setAviso] = useState<{ bien: boolean; texto: string } | null>(null);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setAviso({ bien: true, texto: "Copiado. Pegalo en el chat." }); }
    catch { setAviso({ bien: false, texto: "Tu navegador no dejó copiar. Seleccioná el texto y copialo a mano." }); }
  };
  return (
    <>
      <p className={`zona ${css.texto}`}>{texto}</p>
      <div className="fila" style={{ justifyContent: "start" }}><button type="button" className="primario" onClick={copiar}>Copiar para mandar</button><span role="status" className={aviso?.bien ? "bien" : "error"}>{aviso?.texto}</span></div>
    </>
  );
}
