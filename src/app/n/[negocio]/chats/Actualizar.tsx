"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Vuelve a pedir la página cada 5 segundos, solo si está a la vista. Lo que se está escribiendo no se toca. */
export function Actualizar() {
  const router = useRouter();
  useEffect(() => {
    const pedir = () => { if (document.visibilityState === "visible" && navigator.onLine) router.refresh(); };
    const reloj = setInterval(pedir, 5000);
    document.addEventListener("visibilitychange", pedir);
    return () => { clearInterval(reloj); document.removeEventListener("visibilitychange", pedir); };
  }, [router]);
  return null;
}
