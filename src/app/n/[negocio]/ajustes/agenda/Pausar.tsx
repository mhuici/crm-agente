"use client";
import { useState, useTransition } from "react";
import { intentar } from "@/ui/intentar";
import { pausarAccion } from "./acciones";
import css from "./ajustes.module.css";

/** Pausa o reactiva. Si quedaron turnos por atender, lo avisa y se queda a la vista. */
export function Pausar({ negocio, que, id, nombre, activo }: { negocio: string; que: "servicio" | "recurso"; id: string; nombre: string; activo: boolean }) {
  const [aviso, setAviso] = useState("");
  const [va, empezar] = useTransition();
  return (
    <>
      <button type="button" disabled={va} onClick={() => empezar(async () => { const r = await intentar(() => pausarAccion(negocio, que, id, !activo)); setAviso(r.ok ? r.valor : r.error); })}>{activo ? "Pausar" : "Reactivar"}<span className={css.lector}> {nombre}</span></button>
      <span role="status" className={aviso ? "error" : css.lector} style={aviso ? { flexBasis: "100%" } : undefined}>{aviso}</span>
    </>
  );
}
