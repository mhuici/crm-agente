"use client";
import { useEffect, useRef } from "react";

/** Ventana sobre la página. Se cierra con Escape, con el botón o tocando afuera. */
export function Dialogo({ abierto, alCerrar, titulo, children }: { abierto: boolean; alCerrar: () => void; titulo: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (abierto && !d?.open) d?.showModal(); if (!abierto && d?.open) d.close(); }, [abierto]);
  return (
    <dialog ref={ref} aria-label={titulo} onClose={alCerrar} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      {abierto && <><div className="fila" style={{ marginBottom: 12 }}><h2>{titulo}</h2><button type="button" onClick={() => ref.current?.close()}>Cerrar</button></div>{children}</>}
    </dialog>
  );
}
