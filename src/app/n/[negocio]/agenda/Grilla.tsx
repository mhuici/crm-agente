import Link from "next/link";
import type { Columna, TurnoV, Vista } from "./vista";
import css from "./agenda.module.css";

export const ESTADOS: Record<TurnoV["estado"], string> = { retenido: "Espera la seña", reservado: "Reservado", cumplido: "Vino", ausente: "No vino", cancelado: "Cancelado" };
/** Cómo está el turno, en pocas palabras. Los que esperan la seña dicen hasta cuándo. */
export const comoEsta = ({ estado, sena }: TurnoV) => (!sena?.espera ? ESTADOS[estado] : sena.espera === "guardado" ? `Espera la seña hasta ${sena.hasta}` : sena.espera === "vencio" ? "Venció la espera de la seña" : "Revisar la seña");
const dosCifras = (n: number) => String(n).padStart(2, "0");

/** Los mismos turnos de dos formas: grilla con horas en pantallas anchas, lista por día en el celular. El estilo muestra una sola. */
export function Grilla({ vista, ahora, semana, enlaceDia, alAbrir, alSacar }: {
  vista: Vista; ahora: { dia: string; minuto: number }; semana: boolean; enlaceDia: (dia: string) => string; alAbrir: (t: TurnoV) => void; alSacar?: (dia: string, recursoId: string | null, hora: string) => void;
}) {
  const { desde, hasta, altoHora, columnas } = vista;
  const px = (min: number) => ((min - desde) / 60) * altoHora;
  const corte = (a: number, b: number) => { const x = Math.max(a, desde), y = Math.min(b, hasta); return y > x ? { top: px(x), height: px(y) - px(x) } : null; };
  const lado = (x: { carril: number; carriles: number }) => ({ left: `${(x.carril / x.carriles) * 100}%`, width: `${100 / x.carriles}%` });
  const tocar = (c: Columna) => (e: React.MouseEvent<HTMLDivElement>) => {
    if (!alSacar || (e.target as Element).closest("button")) return;
    const min = Math.floor((desde + ((e.clientY - e.currentTarget.getBoundingClientRect().top) / altoHora) * 60) / 30) * 30;
    alSacar(c.dia, c.recursoId, `${dosCifras(Math.floor(min / 60))}:${dosCifras(min % 60)}`);
  };
  const carriles = Math.max(1, ...columnas.flatMap((c) => [...c.turnos, ...c.bloqueos].map((x) => x.carriles)));
  return (
    <>
      <div className={css.grilla} data-desliza tabIndex={0} role="group" aria-label="Turnos por hora" style={{ "--n": columnas.length, "--min": `${semana ? Math.max(104, 48 * carriles) : 150}px`, "--hora": `${altoHora}px` } as React.CSSProperties}>
        <div className={css.esquina} />
        {columnas.map((c) => <div key={c.clave} className={css.cabeza} data-hoy={semana && c.dia === ahora.dia ? "" : undefined}>{semana ? <Link href={enlaceDia(c.dia)} scroll={false}>{c.titulo}</Link> : c.titulo}</div>)}
        <div className={css.horas} style={{ height: px(hasta) }} aria-hidden>{Array.from({ length: (hasta - desde) / 60 }, (_, i) => <span key={i} style={{ top: i * altoHora }}>{dosCifras(desde / 60 + i)}:00</span>)}</div>
        {columnas.map((c) => (
          <div key={c.clave} className={css.columna} style={{ height: px(hasta) }} onClick={tocar(c)}>
            {c.cerrado.map(([a, b]) => { const l = corte(a, b); return l && <div key={a} className={css.cerrado} style={l} />; })}
            <div className={css.rayas} />
            {c.bloqueos.map((b) => { const l = corte(b.desde, b.hasta); return l && <div key={b.id} className={css.bloqueo} style={{ ...l, ...lado(b) }}><span>{b.motivo}</span></div>; })}
            {c.turnos.map((x) => { const l = corte(x.desde, x.hasta); return l && (
              <button key={x.turno.id} type="button" className={css.turno} data-estado={x.turno.estado} data-corto={l.height < 40 ? "" : undefined} style={{ ...l, ...lado(x) }} onClick={() => alAbrir(x.turno)} aria-label={`${x.turno.contacto}, ${x.turno.titulo}. ${x.turno.cuando}, con ${x.turno.recurso}. ${comoEsta(x.turno)}`}>
                {/* Con poco lugar, primero el nombre: la hora ya se ve en la grilla. */}
                <b>{x.carriles > 1 ? "" : `${x.turno.hora} `}{x.turno.contacto}</b><span>{x.carriles > 1 ? `${x.turno.hora} · ` : ""}{x.turno.estado === "reservado" ? "" : `${comoEsta(x.turno)} · `}{x.turno.titulo}{c.recursoId ? "" : ` · ${x.turno.recurso}`}</span>
              </button>); })}
            {c.dia === ahora.dia && ahora.minuto >= desde && ahora.minuto < hasta && <div className={css.ahora} style={{ top: px(ahora.minuto) }} />}
          </div>
        ))}
      </div>
      <div className={css.porDia}>{vista.dias.map((d) => (
        <section key={d.dia} aria-label={d.titulo}>
          {semana && <h3 data-hoy={d.dia === ahora.dia ? "" : undefined}><Link href={enlaceDia(d.dia)} scroll={false}>{d.titulo}</Link></h3>}
          {d.filas.length ? <ul>{d.filas.map((f) => f.tipo === "turno"
            ? <li key={f.turno.id}><button type="button" className={css.fila} data-estado={f.turno.estado} onClick={() => alAbrir(f.turno)}><span className={css.reloj}>{f.turno.hora}<small>{f.turno.horaFin}</small></span><span><b>{f.turno.contacto}</b><small>{f.turno.titulo} · {f.turno.recurso}</small></span>{f.turno.estado !== "reservado" && <span className={css.marca}>{comoEsta(f.turno)}</span>}</button></li>
            : <li key={f.id} className={css.filaBloqueo}><b>{f.motivo}</b><small>{f.cuando}</small></li>)}</ul>
            : <p className="chico">Sin turnos.</p>}
        </section>))}</div>
    </>
  );
}
