"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { Resultado } from "@/lib/acceso";
import { SIN_SESION } from "@/lib/sesion";
import { intentar } from "./intentar";
import { useSinGuardar } from "./sinGuardar";

type Accion = (datos: FormData) => Promise<Resultado<unknown> | void>;

/** Formulario que muestra el error en su lugar, no pierde lo escrito si falla y evita el doble envío. `cuidar`: pregunta antes de irse con algo sin guardar. */
export function Formulario({ accion, boton, children, listo, alGuardar, limpiar, className = "pila", peligro, cuidar }: {
  accion: Accion; boton: string; children?: React.ReactNode; listo?: string; alGuardar?: () => void; limpiar?: boolean; className?: string; peligro?: boolean; cuidar?: boolean;
}) {
  const ref = useRef<HTMLFormElement>(null), aviso = useRef<HTMLSpanElement>(null), enviar = useRef<HTMLButtonElement>(null), mando = useRef(false);
  const [escrito, setEscrito] = useState(false);
  const [r, enviando] = useEnvio(accion, ref, limpiar, () => { setEscrito(false); alGuardar?.(); });
  useSinGuardar(!!cuidar && escrito);
  useEffect(() => {
    if (!r) return;
    // Mientras se manda, el botón se apaga y el foco se cae al principio de la página.
    if (document.activeElement === document.body) enviar.current?.focus({ preventScroll: true });
    // En el celular, dentro de una ventana, el error puede quedar más abajo de lo que se ve.
    if (!r.ok) aviso.current?.scrollIntoView({ block: "nearest" });
  }, [r]);
  // Si al guardar el formulario desaparece, el foco queda en la parte de la página donde estaba.
  useEffect(() => {
    const parte = ref.current?.closest<HTMLElement>("section, article");
    return () => { if (mando.current && parte?.isConnected && document.activeElement === document.body) { parte.tabIndex = -1; parte.focus({ preventScroll: true }); } };
  }, []);
  return (
    <form ref={ref} className={className} onInput={() => setEscrito(true)} onSubmit={(e) => { e.preventDefault(); if (enviando.activo) return; mando.current = true; enviando.mandar(new FormData(e.currentTarget)); }}>
      {children}
      <div className="fila" style={{ justifyContent: "start" }}>
        <button ref={enviar} className={peligro ? "peligro" : "primario"} disabled={enviando.activo}>{enviando.activo ? "Un momento…" : boton}</button>
        <span ref={aviso} role="status">{r?.ok === false ? <span className="error">{r.error}{r.error === SIN_SESION && <> <a href="/entrar" target="_blank">Entrar</a></>}</span> : r?.ok && listo && !escrito ? <span className="bien">{listo}</span> : null}</span>
      </div>
    </form>
  );
}

function useEnvio(accion: Accion, ref: React.RefObject<HTMLFormElement | null>, limpiar?: boolean, alGuardar?: () => void) {
  const [r, mandar, activo] = useActionState(async (_: Resultado<unknown> | null, d: FormData): Promise<Resultado<unknown>> => intentar(async () => (await accion(d)) ?? { ok: true, valor: undefined }), null);
  const avisar = useRef(alGuardar);
  useEffect(() => { avisar.current = alGuardar; });
  useEffect(() => { if (r?.ok) { if (limpiar) ref.current?.reset(); avisar.current?.(); } }, [r, limpiar, ref]);
  return [r, { activo, mandar: (d: FormData) => { startTransition(() => mandar(d)); } }] as const;
}
