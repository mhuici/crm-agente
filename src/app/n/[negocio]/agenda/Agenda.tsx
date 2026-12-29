"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { Recurso, Turno, Visto } from "@/lib/dominio/agenda";
import { Dialogo } from "@/ui/Dialogo";
import { intentar } from "@/ui/intentar";
import { ponerAlDia } from "../alDia";
import { cobradaAMano, marcarTurno, type Guardado } from "./acciones";
import { CopiarEnlace } from "./CopiarEnlace";
import { sumarDias } from "./dias";
import { Grilla } from "./Grilla";
import { IrAFecha } from "./IrAFecha";
import { NuevoTurno, type Sugerido } from "./NuevoTurno";
import { VerTurno } from "./VerTurno";
import type { TurnoV, Vista } from "./vista";
import css from "./agenda.module.css";

export interface ServicioV { id: string; nombre: string; duracion: number; recursos: string[]; /** Lo que se puede pedir de seña, si el negocio cobra. */ sena?: string | null }
interface Destino { dia: string; semana: boolean; quien: string }
interface Aviso { texto: string; error?: boolean; verDia?: string; enlace?: string; volver?: { id: string; estado: Turno["estado"]; visto: Visto } }
const DICHO: Record<Turno["estado"], string> = { retenido: "quedó esperando la seña", reservado: "volvió a estar reservado", cumplido: "vino", ausente: "no vino", cancelado: "quedó cancelado" };

export function Agenda({ negocio, dia, hoy, ahora, semana, quien, titulo, recursos, servicios, vista, pendientes, vencidas }: {
  negocio: string; dia: string; hoy: string; ahora: { dia: string; minuto: number }; semana: boolean; quien: string; titulo: string;
  recursos: Recurso[]; servicios: ServicioV[]; vista: Vista; pendientes: number; vencidas: number;
}) {
  const router = useRouter();
  const [cargando, cargar] = useTransition();
  const [nuevo, setNuevo] = useState<Sugerido | null>(null);
  const [abierto, setAbierto] = useState<TurnoV | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const enlace = useCallback((x: Destino) => {
    const p = new URLSearchParams();
    if (x.dia !== hoy) p.set("dia", x.dia);
    if (x.semana) p.set("vista", "semana");
    if (x.quien) p.set("quien", x.quien);
    return `/n/${negocio}/agenda${p.size ? `?${p}` : ""}`;
  }, [negocio, hoy]);
  // A dónde se está yendo: dos toques seguidos avanzan dos días aunque el primero no haya terminado de cargar.
  const destino = useRef<Destino>({ dia, semana, quien });
  useEffect(() => { if (!cargando) destino.current = { dia, semana, quien }; }, [cargando, dia, semana, quien]);
  const ir = useCallback((o: Partial<Destino>) => {
    destino.current = { ...destino.current, ...o };
    cargar(() => router.push(enlace(destino.current), { scroll: false }));
  }, [router, enlace]);
  const irADia = useCallback((d: string) => ir({ dia: d }), [ir]);
  const pasar = useCallback((n: number) => irADia(sumarDias(destino.current.dia, destino.current.semana ? n * 7 : n)), [irADia]);
  const a = (o: Partial<Destino>) => enlace({ dia, semana, quien, ...o });
  const paso = semana ? 7 : 1;

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      // Adentro de un campo, con una ventana abierta o en una grilla que se desliza, las flechas ya tienen su uso.
      const en = e.target instanceof Element ? e.target : null, grilla = en?.closest("[data-desliza]");
      if (en?.closest("input, select, textarea") || document.querySelector("dialog[open]") || (grilla && grilla.scrollWidth > grilla.clientWidth)) return;
      if (e.key === "ArrowLeft") pasar(-1);
      else if (e.key === "ArrowRight") pasar(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [pasar]);

  // El agente también saca turnos: la pantalla abierta se pone al día sola, salvo que alguien esté en medio de algo.
  useEffect(() => {
    const alDia = () => { if (!document.hidden && !document.querySelector("dialog[open], form :focus")) ponerAlDia(negocio, router); };
    const cada = setInterval(alDia, 60_000);
    document.addEventListener("visibilitychange", alDia);
    return () => { clearInterval(cada); document.removeEventListener("visibilitychange", alDia); };
  }, [negocio, router]);

  // La tarjeta que tenía el foco puede haber cambiado de día: sin esto, quien usa el teclado vuelve al principio de la página.
  const dicho = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (aviso && document.activeElement === document.body) dicho.current?.focus(); }, [aviso]);
  const guardado = (que: string) => (g: Guardado) => { setNuevo(null); setAbierto(null); setAviso({ texto: `${g.enlace ? "Lugar guardado, falta la seña" : que}: ${g.texto}.`, enlace: g.enlace, verDia: vista.dias.some((d) => d.dia === g.dia) ? undefined : g.dia }); };
  const marcar = (t: TurnoV, estado: Turno["estado"]) => cargar(async () => {
    const sena = t.sena && { estado: t.sena.estado };
    const r = await intentar(() => marcarTurno(negocio, t.id, estado, { estado: t.estado, sena }));
    setAbierto(null);
    setAviso(r.ok ? { texto: `${t.contacto}: ${t.estado === "retenido" ? (estado === "cancelado" ? "se soltó el lugar" : "quedó reservado sin seña") : DICHO[estado]}.`, ...(t.estado !== "retenido" && { volver: { id: t.id, estado: t.estado, visto: { estado, sena } } }) } : { texto: r.error, error: true });
  });
  const cobrada = (t: TurnoV) => cargar(async () => {
    const r = await intentar(() => cobradaAMano(negocio, t.id));
    setAbierto(null);
    setAviso(r.ok ? { texto: `${t.contacto}: seña cobrada, el turno quedó reservado.` } : { texto: r.error, error: true });
  });
  const activos = recursos.filter((r) => r.activo);
  return (
    <section className="pila" aria-label="Turnos">
      <div className={css.barra}>
        <h2 aria-live="polite">{titulo}</h2>
        <button type="button" className={`primario ${css.sacar}`} disabled={!servicios.length || !activos.length} onClick={() => setNuevo({ dia: dia < hoy ? hoy : dia, recursoId: quien, hora: "" })}>Sacar turno</button>
        <nav className={css.pasos} aria-label="Cambiar de fecha">
          <Ir href={a({ dia: sumarDias(dia, -paso) })} alIr={() => pasar(-1)} aria-label={semana ? "Semana anterior" : "Día anterior"} aria-keyshortcuts="ArrowLeft" title="También con la flecha izquierda">‹</Ir>
          <Ir href={a({ dia: hoy })} alIr={() => ir({ dia: hoy })} aria-current={dia === hoy ? "date" : undefined}>Hoy</Ir>
          <Ir href={a({ dia: sumarDias(dia, paso) })} alIr={() => pasar(1)} aria-label={semana ? "Semana siguiente" : "Día siguiente"} aria-keyshortcuts="ArrowRight" title="También con la flecha derecha">›</Ir>
          <IrAFecha dia={dia} alIr={irADia} />
        </nav>
        <div className={css.vistas}>
          <Ir href={a({ semana: false })} alIr={() => ir({ semana: false })} aria-current={semana ? undefined : "true"}>Día</Ir>
          <Ir href={a({ semana: true })} alIr={() => ir({ semana: true })} aria-current={semana ? "true" : undefined}>Semana</Ir>
        </div>
        {recursos.length > 1 && <select className={css.quien} aria-label="Quién atiende" value={quien} onChange={(e) => ir({ quien: e.target.value })}>
          <option value="">Todos</option>{recursos.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.activo ? "" : " (en pausa)"}</option>)}</select>}
      </div>
      {pendientes > 0 && <p className={css.haciaTareas}><a href="#tareas">Tareas: {pendientes} sin hacer</a>{vencidas > 0 && <span className="error">, {vencidas} {vencidas === 1 ? "vencida" : "vencidas"}</span>}</p>}
      <p ref={dicho} tabIndex={-1} role="status" className={css.aviso}>{aviso && <>
        <span className={aviso.error ? "error" : "bien"}>{aviso.texto}</span>
        {aviso.enlace && <CopiarEnlace enlace={aviso.enlace} clase="texto" />}
        {aviso.verDia && <button type="button" className="texto" onClick={() => { irADia(aviso.verDia!); setAviso(null); }}>Ver ese día</button>}
        {aviso.volver && <button type="button" className="texto" disabled={cargando} onClick={() => { const v = aviso.volver!; cargar(async () => { const r = await intentar(() => marcarTurno(negocio, v.id, v.estado, v.visto)); setAviso(r.ok ? { texto: "Volvió a como estaba." } : { texto: r.error, error: true }); }); }}>Volver atrás</button>}
      </>}</p>
      <div className={css.contenido} aria-busy={cargando}>
        <Grilla vista={vista} ahora={ahora} semana={semana} enlaceDia={(d) => enlace({ dia: d, semana: false, quien })} alAbrir={setAbierto}
          alSacar={servicios.length ? (dia, recursoId, hora) => setNuevo({ dia, recursoId: recursoId ?? "", hora }) : undefined} />
      </div>
      {vista.cancelados.length > 0 && <details><summary className={css.resumen}>Cancelados ({vista.cancelados.length})</summary>
        <ul className="lista">{vista.cancelados.map((t) => <li key={t.id}><span>{t.contacto}<br /><span className="chico">{t.cuando} · {t.titulo}</span></span><button type="button" onClick={() => setAbierto(t)}>Ver<span className={css.lector}> el turno cancelado de {t.contacto}</span></button></li>)}</ul></details>}

      <Dialogo abierto={!!nuevo} alCerrar={() => setNuevo(null)} titulo="Sacar un turno">
        {nuevo && <NuevoTurno negocio={negocio} servicios={servicios} recursos={activos} sugerido={nuevo} alGuardar={guardado("Turno guardado")} />}
      </Dialogo>
      <Dialogo abierto={!!abierto} alCerrar={() => setAbierto(null)} titulo={abierto?.contacto ?? "Turno"}>
        {abierto && <VerTurno negocio={negocio} turno={abierto} hoy={hoy} ocupado={cargando} recursos={activos.filter((r) => { const s = servicios.find((x) => x.id === abierto.servicioId); return !s?.recursos.length || s.recursos.includes(r.id); })} alMarcar={(e) => marcar(abierto, e)} alCobrar={() => cobrada(abierto)} alGuardar={guardado("Turno cambiado")} />}
      </Dialogo>
    </section>
  );
}

/** Un enlace de verdad (se puede abrir aparte), que al tocarlo pasa por `alIr`. */
function Ir({ alIr, ...props }: { alIr: () => void } & React.ComponentProps<typeof Link>) {
  return <Link className="boton" scroll={false} onNavigate={(e) => { e.preventDefault(); alIr(); }} {...props} />;
}
