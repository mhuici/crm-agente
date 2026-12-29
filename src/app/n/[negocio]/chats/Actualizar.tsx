"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ponerAlDia } from "../alDia";

/** Vuelve a pedir la página cada 5 segundos, solo si está a la vista. Lo que se está escribiendo no se toca. */
export function Actualizar() {
  const router = useRouter(), { negocio } = useParams<{ negocio: string }>();
  useEffect(() => {
    const pedir = () => { if (document.visibilityState === "visible") ponerAlDia(negocio, router); };
    const reloj = setInterval(pedir, 5000);
    document.addEventListener("visibilitychange", pedir);
    return () => { clearInterval(reloj); document.removeEventListener("visibilitychange", pedir); };
  }, [negocio, router]);
  return null;
}
