"use client";
import { useState, useTransition } from "react";
import type { Resultado } from "@/lib/acceso";
import { intentar } from "@/ui/intentar";

/** Un botón que hace algo y, si no sale, dice por qué al lado. */
export function Boton({ accion, children, className, alHacer, disabled }: { accion: () => Promise<Resultado<void>>; children: React.ReactNode; className?: string; alHacer?: () => void; disabled?: boolean }) {
  const [haciendo, empezar] = useTransition(), [error, setError] = useState("");
  const hacer = () => empezar(async () => {
    setError("");
    const r = await intentar(accion);
    if (r.ok) alHacer?.(); else setError(r.error);
  });
  return <><button type="button" className={className} disabled={haciendo || disabled} onClick={hacer}>{haciendo ? "Un momento…" : children}</button><span role="alert" className="error">{error}</span></>;
}
