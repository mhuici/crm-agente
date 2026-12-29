"use client";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import type { Resultado } from "@/lib/acceso";

/** Un botón que hace algo y, si no sale, dice por qué al lado. */
export function Boton({ accion, children, className, alHacer, disabled }: { accion: () => Promise<Resultado<void>>; children: React.ReactNode; className?: string; alHacer?: () => void; disabled?: boolean }) {
  const [haciendo, empezar] = useTransition(), [error, setError] = useState("");
  const hacer = () => empezar(async () => {
    setError("");
    try { const r = await accion(); if (r.ok) alHacer?.(); else setError(r.error); }
    catch (e) { unstable_rethrow(e); setError("No se pudo. Fijate si tenés internet y probá de nuevo."); }
  });
  return <><button type="button" className={className} disabled={haciendo || disabled} onClick={hacer}>{haciendo ? "Un momento…" : children}</button><span role="alert" className="error">{error}</span></>;
}
