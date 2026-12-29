"use client";
import { useState } from "react";

/** Copia el enlace de pago. Si el navegador no deja, lo muestra para copiarlo a mano. */
export function CopiarEnlace({ enlace, clase }: { enlace: string; clase?: string }) {
  const [como, setComo] = useState<"" | "copiado" | "a mano">("");
  if (como === "a mano") return <input readOnly value={enlace} aria-label="Enlace para pagar la seña" autoFocus onFocus={(e) => e.currentTarget.select()} />;
  return <button type="button" className={clase} onClick={() => { const c = navigator.clipboard; if (c) c.writeText(enlace).then(() => setComo("copiado"), () => setComo("a mano")); else setComo("a mano"); }}>{como ? "Enlace copiado" : "Copiar el enlace de pago"}</button>;
}
