"use client";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { plata } from "@/lib/fechas";
import { Dialogo } from "@/ui/Dialogo";
import { Buscar } from "../contactos/Buscar";
import { NuevoContacto } from "../contactos/NuevoContacto";
import { numero, personas } from "../contactos/textos";
import { moverA } from "./acciones";
import { mover, type Columna, type Tarjeta } from "./mover";
import s from "./Tablero.module.css";

export function Tablero({ negocio, columnas, campos, busqueda, children }: { negocio: string; columnas: Columna[]; campos: { id: string; nombre: string }[]; busqueda: string; children?: React.ReactNode }) {
  const [cols, aplicar] = useOptimistic(columnas, mover);
  const [, empezar] = useTransition();
  const [aviso, setAviso] = useState<{ texto: string; mal?: boolean } | null>(null);
  const [eligiendo, setEligiendo] = useState<Tarjeta | null>(null);
  const [arrastra, setArrastra] = useState<Tarjeta | null>(null);
  const [sobre, setSobre] = useState("");
  const enfocar = useRef("");

  const pasar = (t: Tarjeta, a: string) => {
    const de = cols.find((c) => c.tarjetas.some((x) => x.id === t.id)), hacia = cols.find((c) => c.id === a);
    if (!de || !hacia || de === hacia) return;
    setAviso(null);
    empezar(async () => {
      aplicar({ id: t.id, a });
      let error = "No se pudo guardar. Revisá la conexión y probá de nuevo.";
      try {
        const r = await moverA(negocio, t.id, a);
        if (r.ok) return setAviso({ texto: `${t.nombre} pasó a ${hacia.nombre}.` });
        error = r.error;
      } catch (e) { unstable_rethrow(e); }
      setAviso({ texto: `${t.nombre} sigue en ${de.nombre}. ${error}`, mal: true });
    });
  };
  // La tarjeta cambia de columna y se vuelve a crear: sin esto, quien usa el teclado pierde el lugar.
  useEffect(() => {
    if (!enfocar.current) return;
    document.getElementById(`mover-${enfocar.current}`)?.focus({ preventScroll: true });
    enfocar.current = "";
  }, [cols]);

  const abiertas = cols.filter((c) => c.tipo === "abierta"), contar = (k: "cantidadTotal" | "sumaTotal") => abiertas.reduce((n, c) => n + c[k], 0);
  return (
    <div className="pila">
      <p><b className={s.juego}>{plata(contar("sumaTotal"))}</b> en juego, {personas(contar("cantidadTotal"))} en curso</p>
      <div className={s.barra}><Buscar inicial={busqueda} /><NuevoContacto negocio={negocio} etapas={cols} campos={campos} /></div>
      <p role="status" className={aviso ? undefined : s.callado}>{aviso && <span className={aviso.mal ? "error" : "bien"}>{aviso.texto}</span>}</p>
      {children}
      <div className={s.tablero}>
        {cols.map((c) => (
          <section key={c.id} aria-label={c.nombre} className={`${s.columna} ${sobre === c.id ? s.sobre : ""}`}
            onDragOver={(e) => { if (arrastra) { e.preventDefault(); setSobre(c.id); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(""); }}
            onDrop={(e) => { if (!arrastra) return; e.preventDefault(); pasar(arrastra, c.id); setArrastra(null); setSobre(""); }}>
            <header><h2>{c.nombre}</h2><span className="chico">{numero(c.cantidad)} · {plata(c.suma)}</span></header>
            {c.tarjetas.map((t) => (
              <article key={t.id} draggable className={`${s.tarjeta} ${arrastra?.id === t.id ? s.arrastrada : ""}`}
                onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.nombre); e.dataTransfer.effectAllowed = "move"; setArrastra(t); }}
                onDragEnd={() => { setArrastra(null); setSobre(""); }}>
                <h3><Link href={`/n/${negocio}/contactos/${t.id}`} draggable={false} prefetch={false}>{t.nombre}</Link></h3>
                {t.proximo && <p className={t.proximo.vencio ? s.vencio : "chico"}>{t.proximo.texto}</p>}
                <div className={s.pie}>
                  <span>{t.valor != null && <b>{plata(t.valor)}</b>}<span className="chico">{t.hace}</span></span>
                  <button type="button" id={`mover-${t.id}`} aria-label={`Mover a ${t.nombre} a otra etapa`} onClick={() => setEligiendo(t)}>Mover a</button>
                </div>
              </article>
            ))}
            {!c.tarjetas.length && <p className="chico">{busqueda ? "Nadie coincide en esta etapa." : "Sin contactos en esta etapa."}</p>}
            {c.verMas ? <Link className="boton" href={c.verMas} replace scroll={false} prefetch={false}>Ver más de {c.nombre}</Link>
              : c.cantidad > c.tarjetas.length && <p className="chico">Hay {numero(c.cantidad - c.tarjetas.length)} más. Buscalos por nombre.</p>}
          </section>
        ))}
      </div>
      <Dialogo abierto={!!eligiendo} alCerrar={() => setEligiendo(null)} titulo={`Mover a ${eligiendo?.nombre ?? ""}`}>
        <div className="pila">{cols.map((c) => {
          const aca = c.tarjetas.some((t) => t.id === eligiendo?.id);
          return <button key={c.id} type="button" disabled={aca} onClick={() => { if (eligiendo) { enfocar.current = eligiendo.id; pasar(eligiendo, c.id); } setEligiendo(null); }}>{c.nombre}{aca && " (está acá)"}</button>;
        })}</div>
      </Dialogo>
    </div>
  );
}
