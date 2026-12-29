"use client";
import { useState, useTransition } from "react";
import type { Recurso } from "@/lib/dominio/agenda";
import { DIAS, revisarTramos, type Tramo } from "@/lib/dominio/tramos";
import { intentar } from "@/ui/intentar";
import { useSinGuardar } from "@/ui/sinGuardar";
import { guardarSemana } from "./acciones";
import css from "./ajustes.module.css";

type Horario = Tramo & { dia: number; recurso_id: string };
const ORDEN = [1, 2, 3, 4, 5, 6, 0];
/** Un control de hora no puede mostrar 24:00: el final del día se escribe 00:00. */
const semanaDe = (hs: Horario[], id: string): Tramo[][] => DIAS.map((_, d) => hs.filter((h) => h.recurso_id === id && h.dia === d).map((h) => ({ desde: h.desde, hasta: h.hasta === "24:00" ? "00:00" : h.hasta })));
const siguienteTramo = (ts: Tramo[]): Tramo => {
  const fin = ts.at(-1)?.hasta;
  return !fin ? { desde: "09:00", hasta: "13:00" } : fin > "00:00" && fin <= "16:00" ? { desde: "16:00", hasta: "20:00" } : { desde: "", hasta: "" };
};

export function Horarios({ negocio, recursos, horarios }: { negocio: string; recursos: Recurso[]; horarios: Horario[] }) {
  const [elegido, setElegido] = useState(recursos.find((r) => r.activo)?.id ?? recursos[0]?.id);
  // Se dibujan todas y se muestra una: cambiar de persona no pierde lo que quedó sin guardar.
  return (
    <div>
      {recursos.length > 1 && <label>De quién<select value={elegido} onChange={(e) => setElegido(e.target.value)}>{recursos.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.activo ? "" : " (en pausa)"}</option>)}</select></label>}
      {recursos.map((r) => <div key={r.id} hidden={r.id !== elegido}><Semana negocio={negocio} recursoId={r.id} inicial={semanaDe(horarios, r.id)} /></div>)}
    </div>
  );
}

function Semana({ negocio, recursoId, inicial }: { negocio: string; recursoId: string; inicial: Tramo[][] }) {
  const [dias, setDias] = useState(inicial);
  const [guardado, setGuardado] = useState(() => JSON.stringify(inicial));
  const [copiando, setCopiando] = useState<number | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [va, empezar] = useTransition();
  const cambio = JSON.stringify(dias) !== guardado;
  useSinGuardar(cambio);
  const mal = dias.map(revisarTramos);
  const poner = (d: number, ts: Tramo[]) => { setDias(dias.map((x, i) => (i === d ? ts : x))); setAviso(null); };
  const guardar = () => {
    const conError = ORDEN.find((d) => mal[d]);
    if (conError !== undefined) { setAviso({ ok: false, texto: `Falta corregir el ${DIAS[conError].toLowerCase()}.` }); return; }
    empezar(async () => {
      const r = await intentar(() => guardarSemana(negocio, recursoId, dias.flatMap((ts, dia) => ts.map((t) => ({ dia, ...t })))));
      if (r.ok) setGuardado(JSON.stringify(dias));
      setAviso(r.ok ? { ok: true, texto: "Guardado" } : { ok: false, texto: r.error });
    });
  };
  // El botón que se tocó desaparece: el foco pasa a uno del mismo día.
  const enfocar = (desde: HTMLElement, cual: string) => desde.closest("[role=group]")?.querySelector<HTMLElement>(cual)?.focus();
  return (
    <div>
      <div>{ORDEN.map((d) => (
        <div key={d} className={css.dia} role="group" aria-label={DIAS[d]}>
          <h3>{DIAS[d]}</h3>
          <div className="pila" style={{ gap: 6 }}>
            {!dias[d].length && <p className="chico" style={{ paddingTop: 12 }}>No atiende</p>}
            {dias[d].map((t, i) => (
              <div key={i} className={css.tramo}>
                <input type="time" aria-label={`${DIAS[d]}, desde`} value={t.desde} onChange={(e) => poner(d, dias[d].map((x, j) => (j === i ? { ...x, desde: e.target.value } : x)))} />
                <span>a</span>
                <input type="time" aria-label={`${DIAS[d]}, hasta`} value={t.hasta} onChange={(e) => poner(d, dias[d].map((x, j) => (j === i ? { ...x, hasta: e.target.value } : x)))} />
                <button type="button" className="texto" aria-label={`Quitar de ${t.desde} a ${t.hasta} del ${DIAS[d].toLowerCase()}`} onClick={(e) => { enfocar(e.currentTarget, "[data-agregar]"); poner(d, dias[d].filter((_, j) => j !== i)); }}>Quitar</button>
              </div>
            ))}
            {mal[d] && <p className="error" role="alert">{mal[d]}</p>}
            <div className={css.acciones}>
              <button type="button" className="texto" data-agregar onClick={() => poner(d, [...dias[d], siguienteTramo(dias[d])])}>Agregar horario<span className={css.lector}> el {DIAS[d].toLowerCase()}</span></button>
              <button type="button" className="texto" aria-expanded={copiando === d} onClick={() => setCopiando(copiando === d ? null : d)}>Copiar a otros días<span className={css.lector}> el {DIAS[d].toLowerCase()}</span></button>
            </div>
            {copiando === d && <Copiar de={d} alCopiar={(a, boton) => { enfocar(boton, "[aria-expanded]"); setDias(dias.map((x, i) => (a.includes(i) ? dias[d].map((t) => ({ ...t })) : x))); setCopiando(null); setAviso(null); }} />}
          </div>
        </div>
      ))}</div>
      <div className={css.guardar} data-pendiente={cambio || undefined}>
        <button type="button" className="primario" disabled={va || !cambio} onClick={guardar}>{va ? "Un momento…" : "Guardar horarios"}</button>
        <span role="status">{aviso ? <span className={aviso.ok ? "bien" : "error"}>{aviso.texto}</span> : cambio ? <span className="chico">Hay cambios sin guardar.</span> : null}</span>
      </div>
    </div>
  );
}

function Copiar({ de, alCopiar }: { de: number; alCopiar: (a: number[], boton: HTMLElement) => void }) {
  const [a, setA] = useState<number[]>([]);
  const otros = ORDEN.filter((d) => d !== de);
  return (
    <fieldset className={css.copiar}>
      <legend className={css.lector}>Copiar el {DIAS[de].toLowerCase()} a</legend>
      <div className={css.opciones}>{otros.map((d) => <label key={d} className="linea"><input type="checkbox" checked={a.includes(d)} onChange={(e) => setA(e.target.checked ? [...a, d] : a.filter((x) => x !== d))} />{DIAS[d]}</label>)}</div>
      <p className="chico">Reemplaza lo que tengan esos días.</p>
      <div><button type="button" disabled={!a.length} onClick={(e) => alCopiar(a, e.currentTarget)}>Copiar</button></div>
    </fieldset>
  );
}
