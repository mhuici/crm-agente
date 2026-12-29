"use client";
import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Formulario } from "@/ui/Formulario";
import { agregarTarea, tildarTarea } from "../acciones";
import s from "../contactos.module.css";

interface Tarea { id: string; texto: string; cuando: string; hecha: boolean; vencio: boolean }
export function Tareas({ negocio, contacto, tareas, sugerida }: { negocio: string; contacto: string; tareas: Tarea[]; sugerida: string }) {
  const [ts, tildar] = useOptimistic(tareas, (xs, id: string) => xs.map((t) => (t.id === id ? { ...t, hecha: !t.hecha } : t)));
  const [, empezar] = useTransition();
  const [error, setError] = useState("");
  const cambiar = (t: Tarea) => empezar(async () => {
    tildar(t.id); setError("");
    let r;
    try { r = await tildarTarea(negocio, t.id, !t.hecha); } catch (e) { unstable_rethrow(e); }
    if (!r?.ok) setError(r?.error ?? "No se pudo guardar. Revisá la conexión y probá de nuevo.");
  });
  const lista = (hechas: boolean) => <ul className="lista">{ts.filter((t) => t.hecha === hechas).map((t) => (
    <li key={t.id}><label className="linea"><input type="checkbox" checked={t.hecha} onChange={() => cambiar(t)} /><span className={s.texto}>{t.texto}<br /><span className={t.vencio && !t.hecha ? s.vencio : "chico"}>{t.vencio && !t.hecha && "Venció: "}{t.cuando}</span></span></label></li>))}</ul>;
  const hechas = ts.filter((t) => t.hecha).length;
  return (
    <div className="pila">
      {hechas < ts.length ? lista(false) : <p className="chico">No hay nada pendiente.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {hechas > 0 && <details className={s.detalle}><summary>Hechas ({hechas})</summary>{lista(true)}</details>}
      <Formulario accion={agregarTarea.bind(null, negocio, contacto)} boton="Agregar tarea" limpiar>
        <div className={s.campos}>
          <label>Qué hay que hacer<input name="texto" required maxLength={1000} autoComplete="off" placeholder="Llamar para confirmar" /></label>
          <label>Cuándo<input name="vence" type="datetime-local" required defaultValue={sugerida} /></label>
        </div>
      </Formulario>
    </div>
  );
}
