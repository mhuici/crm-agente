"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ponerAlDia } from "../alDia";

/** Vuelve a pedir la página cada 5 segundos, solo si está a la vista. Lo que se está escribiendo no se toca. Si no puede, lo dice: callado, parece que nadie escribe. */
export function Actualizar() {
  const router = useRouter(), { negocio } = useParams<{ negocio: string }>(), [aviso, setAviso] = useState("");
  useEffect(() => {
    let sigue = true, fallas = 0;
    const pedir = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await ponerAlDia(negocio, router);
      fallas = r === "bien" ? 0 : fallas + 1;
      // Un corte de un instante no se cuenta.
      if (sigue && (r !== "sin_red" || fallas > 1)) setAviso(r === "bien" ? "" : r === "sin_sesion" ? "Se cerró tu sesión y esta pantalla dejó de actualizarse. Entrá de nuevo en otra pestaña y volvé acá." : "Sin conexión: esta pantalla dejó de actualizarse y puede faltar algo nuevo. Cuando vuelva, se pone al día sola.");
    };
    const reloj = setInterval(pedir, 5000);
    document.addEventListener("visibilitychange", pedir);
    return () => { sigue = false; clearInterval(reloj); document.removeEventListener("visibilitychange", pedir); };
  }, [negocio, router]);
  return <div role="status">{aviso && <p className="zona error" style={{ marginBottom: 16 }}>{aviso}</p>}</div>;
}
