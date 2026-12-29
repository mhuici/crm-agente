"use client";
import { useState, useTransition } from "react";
import type { Recurso } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { intentar } from "@/ui/intentar";
import { bloquear, desbloquear } from "./acciones";
import css from "./ajustes.module.css";

export interface BloqueoV { id: string; motivo: string; quien: string; cuando: string }

export function Bloqueos({ negocio, bloqueos, recursos, hoy }: { negocio: string; bloqueos: BloqueoV[]; recursos: Recurso[]; hoy: string }) {
  const [entero, setEntero] = useState(true);
  const [desde, setDesde] = useState(hoy), [hasta, setHasta] = useState(hoy);
  const [aviso, setAviso] = useState("");
  const [va, empezar] = useTransition();
  return (
    <div className="pila">
      {bloqueos.length ? <ul className="lista">{bloqueos.map((b) => (
        <li key={b.id}><span>{b.motivo}<br /><span className="chico">{b.cuando}{recursos.length > 1 ? ` · ${b.quien}` : ""}</span></span>
          <button type="button" disabled={va} aria-label={`Quitar ${b.motivo}, ${b.cuando}`} onClick={() => empezar(async () => { const r = await intentar(() => desbloquear(negocio, b.id)); setAviso(r.ok ? "" : r.error); })}>Quitar</button></li>))}</ul>
        : <p className="chico">No hay ninguno cargado.</p>}
      <Formulario boton="Bloquear" listo="Listo, esos horarios ya no se ofrecen." accion={async (d) => { const r = await bloquear(negocio, d); setAviso(r.ok ? r.valor : ""); return r; }}>
        <label>Motivo<input name="motivo" maxLength={120} placeholder="Feriado, vacaciones, arreglos" /></label>
        {recursos.length > 1 && <label>Para quién<select name="recurso"><option value="">Todo el negocio</option>{recursos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>}
        <label className="linea"><input type="checkbox" name="entero" value="si" checked={entero} onChange={(e) => setEntero(e.target.checked)} />Todo el día</label>
        <div className={css.par}>
          <label>Desde el<input type="date" name="desde" required min={hoy} value={desde} onChange={(e) => { setDesde(e.target.value); if (e.target.value > hasta) setHasta(e.target.value); }} /></label>
          {!entero && <label>A las<input type="time" name="desdeHora" required defaultValue="09:00" /></label>}
          <label>Hasta el<input type="date" name="hasta" required min={desde} value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          {!entero && <label>A las<input type="time" name="hastaHora" required defaultValue="13:00" /></label>}
        </div>
      </Formulario>
      <p role="status" className="error">{aviso}</p>
    </div>
  );
}
