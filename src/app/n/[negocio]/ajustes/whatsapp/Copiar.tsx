"use client";
import { useState } from "react";

export function Copiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <span className="pila" style={{ marginBlock: 8 }}>
      <input readOnly value={texto} aria-label={etiqueta} onFocus={(e) => e.currentTarget.select()} />
      <span><button type="button" onClick={() => navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => {})}>{copiado ? "Copiada" : "Copiar dirección"}</button></span>
    </span>
  );
}
