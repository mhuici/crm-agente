"use client";
import { useEffect, useState } from "react";
import s from "./chats.module.css";

const CADA = 20_000, CADA_ESCONDIDA = 60_000, HASTA_ESCONDIDA = 3 * 3600_000;
const sinNumero = (t: string) => t.replace(/^\(\d+\) /, "");

/** Cuántas charlas esperan a una persona: al lado de la solapa y en el título de la pestaña. Se pone al día sola pidiendo solo el número. */
export function Esperando({ negocio, dato }: { negocio: string; dato: { esperan: number } }) {
  const [d, setD] = useState({ dato, n: dato.esperan }), n = d.n;
  if (d.dato !== dato) setD({ dato, n: dato.esperan }); // la página se volvió a cargar y trae el número nuevo

  useEffect(() => {
    let reloj: ReturnType<typeof setTimeout>, turno = 0, escondida = 0;
    const seguir = () => { reloj = setTimeout(pedir, escondida ? CADA_ESCONDIDA : CADA); };
    const pedir = async () => {
      const este = ++turno;
      clearTimeout(reloj);
      escondida = document.visibilityState === "visible" ? 0 : escondida || Date.now();
      // Una pestaña olvidada toda la noche no tiene por qué mantener despierta a la base.
      if (navigator.onLine && (!escondida || Date.now() - escondida < HASTA_ESCONDIDA)) try {
        const r = await fetch(`/n/${negocio}/chats/esperando`, { cache: "no-store" });
        if (este !== turno || r.status === 401 || r.status === 404) return;
        if (r.ok) { const { esperan } = await r.json() as { esperan: number }; if (este === turno) setD((x) => ({ ...x, n: esperan })); }
      } catch { /* sin conexión: se prueba en la próxima */ }
      if (este === turno) seguir();
    };
    const alVolver = () => { if (document.visibilityState === "visible" && escondida) pedir(); else if (document.visibilityState !== "visible") escondida ||= Date.now(); };
    seguir();
    document.addEventListener("visibilitychange", alVolver);
    return () => { turno = -1; clearTimeout(reloj); document.removeEventListener("visibilitychange", alVolver); };
  }, [negocio]);

  // Cada página pone su título: el número se vuelve a agregar cuando cambia.
  useEffect(() => {
    const poner = () => { const t = n ? `(${n}) ${sinNumero(document.title)}` : sinNumero(document.title); if (document.title !== t) document.title = t; };
    poner();
    const mira = new MutationObserver(poner);
    mira.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => { mira.disconnect(); document.title = sinNumero(document.title); };
  }, [n]);

  return n > 0 && <span className={`${s.sinLeer} ${s.enSolapa}`}>{n > 99 ? "99+" : n}<span className={s.oculto}> {n === 1 ? "espera" : "esperan"} a una persona</span></span>;
}
