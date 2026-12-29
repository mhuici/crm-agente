"use client";
import { useEffect, useState } from "react";
import { horariosLibres, type Libres } from "./acciones";
import css from "./agenda.module.css";

/** Día y hora: ofrece solo lo libre, y deja que una persona ponga otro horario a mano. Manda los campos dia, hora e igual. */
export function ElegirHorario({ negocio, servicioId, recursoId, diaInicial, horaInicial, excepto, vuelta }: {
  negocio: string; servicioId: string | null; recursoId: string; diaInicial: string; horaInicial: string; excepto?: string;
  /** Cambia cuando un horario se ocupó mientras tanto, para volver a preguntar. */
  vuelta: number;
}) {
  const [dia, setDia] = useState(diaInicial);
  const [hora, setHora] = useState(horaInicial);
  // Un turno sin servicio no tiene de dónde sacar horarios libres.
  const [igual, setIgual] = useState(servicioId === null);
  const clave = [servicioId, recursoId, dia, vuelta].join();
  const [r, setR] = useState<{ de: string; libres?: Libres; error?: string } | null>(null);
  useEffect(() => {
    if (!servicioId || !dia) return;
    let vivo = true;
    horariosLibres(negocio, { servicioId, dia, recursoId: recursoId || undefined, excepto }).then(
      (x) => { if (vivo) setR(x.ok ? { de: clave, libres: x.valor } : { de: clave, error: x.error }); },
      () => { if (vivo) setR({ de: clave, error: "No se pudieron traer los horarios. Fijate si tenés internet y elegí el día de nuevo." }); });
    return () => { vivo = false; };
  }, [negocio, servicioId, recursoId, dia, excepto, clave]);
  const listo = r?.de === clave ? r : null, horas = listo?.libres?.horas ?? [], proximo = listo?.libres?.proximo;
  return (
    <div className="pila">
      <label>Día<input type="date" name="dia" required value={dia} onChange={(e) => setDia(e.target.value)} /></label>
      {igual ? <>
        <input type="hidden" name="igual" value="si" />
        <label>Hora<input type="time" name="hora" required value={hora} onChange={(e) => setHora(e.target.value)} />
          <span className="chico">Se guarda aunque esté fuera de horario o bloqueado. Si ya hay otro turno a esa hora, no.</span></label>
      </> : (
        <fieldset className="pila" style={{ gap: 6 }} aria-busy={!!servicioId && !listo}>
          <legend className={css.leyenda}>Horarios libres</legend>
          {!servicioId ? <p className="chico">Elegí el servicio para ver los horarios.</p>
            : !listo ? <p className="chico" role="status">Buscando horarios…</p>
            : listo.error ? <p className="error" role="alert">{listo.error}</p>
            : horas.length ? <div className={css.chips}>{horas.map((h) => <label key={h}><input type="radio" name="hora" value={h} required checked={hora === h} onChange={() => setHora(h)} /><span>{h}</span></label>)}</div>
            : <div className="fila" style={{ justifyContent: "start" }} role="status"><span>No hay lugar ese día.</span>{proximo ? <button type="button" onClick={() => setDia(proximo.dia)}>Ver el {proximo.nombre}</button> : <span className="chico">Tampoco en los dos meses que siguen.</span>}</div>}
        </fieldset>
      )}
      {servicioId && <div><button type="button" className="texto" onClick={() => setIgual(!igual)}>{igual ? "Elegir entre los horarios libres" : "Poner igual en otro horario"}</button></div>}
    </div>
  );
}
