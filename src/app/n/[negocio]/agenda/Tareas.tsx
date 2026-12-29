"use client";
import { useState, useTransition } from "react";
import type { Tarea } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { intentar } from "@/ui/intentar";
import { agregarTarea, marcarHecha } from "./acciones";
import { BuscarContacto } from "./BuscarContacto";
import css from "./agenda.module.css";

export interface TareaV { id: string; texto: string; contacto: string | null; cuando: string; origen: Tarea["origen"] }
const ORIGEN: Record<Tarea["origen"], string> = { persona: "", interno: "la cargó el agente", atencion: "la dejó el agente de atención", seguimiento: "seguimiento automático" };
const A_LA_VISTA = 12;

export function Tareas({ negocio, vence, vencidas, hoy, proximas, hechas }: { negocio: string; vence: string; vencidas: TareaV[]; hoy: TareaV[]; proximas: TareaV[]; hechas: TareaV[] }) {
  const [abierto, setAbierto] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; error?: boolean; tarea?: TareaV } | null>(null);
  const [va, empezar] = useTransition();
  const marcar = (t: TareaV, hecha: boolean) => empezar(async () => {
    const r = await intentar(() => marcarHecha(negocio, t.id, hecha));
    setAviso(r.ok ? (hecha ? { texto: `Hecha: ${t.texto}`, tarea: t } : { texto: `Volvió a la lista: ${t.texto}` }) : { texto: r.error, error: true });
  });
  const fila = (t: TareaV, hecha: boolean, tarde = false) => (
    <li key={t.id}><label className={css.tarea} data-hecha={hecha ? "" : undefined}>
      <input type="checkbox" checked={hecha} disabled={va} onChange={() => marcar(t, !hecha)} />
      <span>{t.texto}<small className={tarde ? "error" : undefined}>{[t.cuando, t.contacto, ORIGEN[t.origen]].filter(Boolean).join(" · ")}</small></span>
    </label></li>
  );
  const grupo = (titulo: string, ts: TareaV[], tarde = false) => ts.length > 0 && (
    <section aria-label={titulo}><h3 className={tarde ? "error" : undefined}>{titulo} ({ts.length})</h3><ul className={css.tareas}>{ts.slice(0, A_LA_VISTA).map((t) => fila(t, false, tarde))}</ul>
      {ts.length > A_LA_VISTA && <details><summary className={css.resumen}>Ver {ts.length - A_LA_VISTA} más</summary><ul className={css.tareas}>{ts.slice(A_LA_VISTA).map((t) => fila(t, false, tarde))}</ul></details>}</section>
  );
  return (
    <aside id="tareas" className={`pila ${css.columnaTareas}`} aria-label="Tareas">
      <div className="fila"><h2>Tareas</h2><button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>{abierto ? "Cerrar" : "Agregar tarea"}</button></div>
      {abierto && <div className="zona"><Formulario boton="Agregar" accion={(d) => agregarTarea(negocio, d)} alGuardar={() => { setAbierto(false); setAviso({ texto: "Tarea agregada." }); }}>
        <label>Qué hay que hacer<input name="texto" required maxLength={1000} autoFocus placeholder="Llamar para confirmar" /></label>
        <label>Para cuándo<input name="vence" type="datetime-local" required defaultValue={vence} /></label>
        <BuscarContacto negocio={negocio} etiqueta="Con quién, si es por alguien" />
      </Formulario></div>}
      <p role="status" className={css.aviso}>{aviso && <><span className={aviso.error ? "error" : "bien"}>{aviso.texto}</span>{aviso.tarea && <button type="button" className="texto" disabled={va} onClick={() => marcar(aviso.tarea!, false)}>Volver atrás</button>}</>}</p>
      {grupo("Vencidas", vencidas, true)}{grupo("De hoy", hoy)}{grupo("Próximas", proximas)}
      {!vencidas.length && !hoy.length && !proximas.length && <p className="chico">No hay nada pendiente.</p>}
      {hechas.length > 0 && <details><summary className={css.resumen}>Hechas hace poco</summary><ul className={css.tareas}>{hechas.map((t) => fila(t, true))}</ul></details>}
    </aside>
  );
}
