"use client";
import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { Resultado } from "@/lib/acceso";

type Accion = (datos: FormData) => Promise<Resultado<unknown> | void>;

/** Formulario que muestra el error en su lugar, no pierde lo escrito si falla y evita el doble envío. */
export function Formulario({ accion, boton, children, listo, alGuardar, limpiar, className = "pila", peligro }: {
  accion: Accion; boton: string; children?: React.ReactNode; listo?: string; alGuardar?: () => void; limpiar?: boolean; className?: string; peligro?: boolean;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [r, enviando] = useEnvio(accion, ref, limpiar, alGuardar);
  return (
    <form ref={ref} className={className} onSubmit={(e) => { e.preventDefault(); if (!enviando.activo) enviando.mandar(new FormData(e.currentTarget)); }}>
      {children}
      <div className="fila" style={{ justifyContent: "start" }}>
        <button className={peligro ? "peligro" : "primario"} disabled={enviando.activo}>{enviando.activo ? "Un momento…" : boton}</button>
        <span role="status">{r?.ok === false ? <span className="error">{r.error}</span> : r?.ok && listo ? <span className="bien">{listo}</span> : null}</span>
      </div>
    </form>
  );
}

function useEnvio(accion: Accion, ref: React.RefObject<HTMLFormElement | null>, limpiar?: boolean, alGuardar?: () => void) {
  const [r, mandar, activo] = useActionState(async (_: Resultado<unknown> | null, d: FormData): Promise<Resultado<unknown>> => {
    try { return (await accion(d)) ?? { ok: true, valor: undefined }; }
    catch (e) { unstable_rethrow(e); return { ok: false, error: "No se pudo guardar. Fijate si tenés internet y probá de nuevo: lo que escribiste sigue acá." }; }
  }, null);
  const avisar = useRef(alGuardar);
  useEffect(() => { avisar.current = alGuardar; });
  useEffect(() => { if (r?.ok) { if (limpiar) ref.current?.reset(); avisar.current?.(); } }, [r, limpiar, ref]);
  return [r, { activo, mandar: (d: FormData) => { startTransition(() => mandar(d)); } }] as const;
}
