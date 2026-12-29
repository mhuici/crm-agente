"use client";
import { useEffect, useRef } from "react";

const afuera = (d: HTMLElement, e: React.MouseEvent) => {
  const r = d.getBoundingClientRect();
  return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
};

/** Ventana sobre la página. Se cierra con Escape, con el botón o tocando afuera, salvo que ya se haya escrito algo: un toque mal dado lo borraría. */
export function Dialogo({ abierto, alCerrar, titulo, children }: { abierto: boolean; alCerrar: () => void; titulo: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), empezo = useRef(false), escrito = useRef(false);
  useEffect(() => { const d = ref.current; if (abierto && !d?.open) { escrito.current = false; d?.showModal(); } if (!abierto && d?.open) d.close(); }, [abierto]);
  return (
    <dialog ref={ref} aria-label={titulo} onClose={alCerrar} onInput={() => { escrito.current = true; }}
      // Seleccionar un texto y soltar afuera también cuenta como toque: tiene que haber empezado ahí.
      onPointerDown={(e) => { empezo.current = afuera(e.currentTarget, e); }}
      onClick={(e) => { if (empezo.current && !escrito.current && afuera(e.currentTarget, e)) e.currentTarget.close(); }}>
      {abierto && <><div className="fila" style={{ marginBottom: 12 }}><h2>{titulo}</h2><button type="button" onClick={() => ref.current?.close()}>Cerrar</button></div>{children}</>}
    </dialog>
  );
}
