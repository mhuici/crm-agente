"use client";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { filaVacia, leerCsv, leerTexto } from "@/lib/csv";
import type { Revision } from "@/lib/dominio/contactos";
import { plata } from "@/lib/fechas";
import { importar } from "../acciones";
import type { Opcion } from "../CamposContacto";
import s from "../contactos.module.css";
import { numero, personas } from "../textos";
import { adivinar, armar, DESTINOS, revisarDestinos } from "./columnas";

const TOPE = 2000, PESO = 900_000; // una acción del servidor recibe hasta 1 MB

export function Importar({ negocio, etapas, campos }: { negocio: string; etapas: Opcion[]; campos: Opcion[] }) {
  const [filas, setFilas] = useState<string[][]>([]);
  const [destinos, setDestinos] = useState<string[]>([]);
  const [conTitulos, setConTitulos] = useState(true);
  const [etapa, setEtapa] = useState(etapas[0]?.id ?? "");
  const [revision, setRevision] = useState<Revision | null>(null);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState("");
  const [esperando, empezar] = useTransition();

  const opciones: [string, string][] = [...DESTINOS.map(([k, n]): [string, string] => [k, n]), ...campos.map((c): [string, string] => [`dato:${c.id}`, c.nombre])];
  const cambiar = () => { setRevision(null); setListo(false); setError(""); };

  async function elegir(archivo: File | undefined) {
    cambiar(); setFilas([]);
    if (!archivo) return;
    try {
      if (archivo.size > 10_000_000) throw new Error("Ese archivo es demasiado grande. Dejá solo las columnas que te sirven y probá de nuevo.");
      const fs = leerCsv(leerTexto(new Uint8Array(await archivo.arrayBuffer()))), primera = fs.findIndex((f) => !filaVacia(f));
      if (primera < 0) throw new Error("El archivo está vacío.");
      const ancho = fs.reduce((n, f) => Math.max(n, f.findLastIndex(Boolean) + 1), 0), d = adivinar(Array.from({ length: ancho }, (_, j) => fs[primera][j] ?? ""), campos);
      setFilas(fs); setDestinos(d); setConTitulos(d.some(Boolean));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo leer el archivo."); }
  }
  // Algunas planillas arrancan con filas en blanco: los títulos son la primera que tiene algo.
  const primera = filas.findIndex((f) => !filaVacia(f)), total = filas.filter((f) => !filaVacia(f)).length - (conTitulos ? 1 : 0);

  const mandar = (guardar: boolean) => {
    const mal = revisarDestinos(destinos, (d) => opciones.find(([k]) => k === d)![1]);
    if (mal) return setError(mal);
    if (total > TOPE) return setError(`El archivo tiene ${numero(total)} filas y se importan hasta ${numero(TOPE)} por vez. Partilo en dos.`);
    const xs = armar(filas, destinos, conTitulos ? primera : -1);
    if (new Blob([JSON.stringify(xs)]).size > PESO) return setError("Hay demasiado texto para una sola vez. Partí el archivo en dos.");
    setError("");
    empezar(async () => {
      try {
        const r = await importar(negocio, xs, etapa, guardar);
        if (r.ok) { setRevision(r.valor); setListo(guardar); } else setError(r.error);
      } catch (e) { unstable_rethrow(e); setError("No se pudo mandar. Fijate si tenés internet y probá de nuevo. Si ya se había guardado, los repetidos no se cargan dos veces."); }
    });
  };

  return (
    <div className="pila">
      <label>Archivo CSV<input className={s.archivo} type="file" accept=".csv,.tsv,.txt,text/csv" onClick={(e) => { e.currentTarget.value = ""; /* para poder elegir de nuevo el mismo, corregido */ }} onChange={(e) => elegir(e.currentTarget.files?.[0])} /></label>
      {total > 0 && !listo && <>
        <h3>Qué hay en cada columna</h3>
        <div>{destinos.map((d, j) => {
          const titulo = (conTitulos && filas[primera][j]) || `Columna ${j + 1}`;
          const ejemplos = filas.slice(primera + (conTitulos ? 1 : 0)).map((f) => f[j]).filter(Boolean).slice(0, 3).join(", ");
          return <label key={j} className={s.columna}><span>{titulo}<br /><span className="chico">{ejemplos ? ejemplos.slice(0, 90) : "Vacía"}</span></span>
            <select value={d} onChange={(e) => { cambiar(); setDestinos(destinos.map((x, i) => (i === j ? e.target.value : x))); }}><option value="">No traer</option>{opciones.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>;
        })}</div>
        <p className="chico">Si el nombre y el apellido están en dos columnas, poné las dos como Nombre y se juntan.</p>
        <label className="linea"><input type="checkbox" checked={conTitulos} onChange={(e) => { cambiar(); setConTitulos(e.target.checked); }} />La primera fila son los títulos</label>
        <label>Etapa en la que entran<select value={etapa} onChange={(e) => { cambiar(); setEtapa(e.target.value); }}>{etapas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>{destinos.includes("etapa") && <span className="chico">Para los que tengan vacía la columna de etapa.</span>}</label>
        {!revision && <div><button type="button" className="primario" disabled={esperando} onClick={() => mandar(false)}>{esperando ? "Un momento…" : `Revisar ${total === 1 ? "la fila" : `las ${numero(total)} filas`}`}</button></div>}
      </>}
      <p role="alert" className="error">{error}</p>
      {revision && <Resultado r={revision} listo={listo} />}
      {revision && !listo && <div>{revision.entran > 0
        ? <button type="button" className="primario" disabled={esperando} onClick={() => mandar(true)}>{esperando ? "Un momento…" : `Importar ${personas(revision.entran)}`}</button>
        : <p>No hay nada para importar.</p>}</div>}
      {listo && <div><Link className="boton primario" href={`/n/${negocio}/contactos`}>Ver contactos</Link></div>}
    </div>
  );
}

function Resultado({ r, listo }: { r: Revision; listo: boolean }) {
  const lista = (titulo: string, xs: Revision["problemas"]) => xs.length > 0 && <details className={s.detalle} open={xs.length <= 5}><summary>{titulo}</summary>
    <ul className="lista">{xs.map((x) => <li key={x.fila}><span>Fila {x.fila}{x.nombre && `: ${x.nombre}`}<br /><span className="chico">{x.motivo}</span></span></li>)}</ul></details>;
  return (
    <section className="pila">
      <div role="status"><h3>{listo ? `Listo: ${r.entran === 1 ? "entró" : "entraron"}` : r.entran === 1 ? "Entra" : "Entran"} {personas(r.entran)}</h3></div>
      {!listo && r.muestra.length > 0 && <><p className="chico">Así quedan los primeros:</p>
        <ul className="lista">{r.muestra.map((m, i) => <li key={i}><span><b>{m.nombre}</b><br /><span className="chico">{[m.telefono, m.correo].filter(Boolean).join(" · ") || "Sin teléfono ni correo"}</span></span><span className="chico">{m.etapa}{m.valor != null && ` · ${plata(m.valor)}`}</span></li>)}</ul></>}
      {!listo && r.sinTelefono > 0 && <p className="chico">{r.sinTelefono === 1 ? "Uno no tiene" : `${numero(r.sinTelefono)} no tienen`} teléfono: no hay forma de saber si ya {r.sinTelefono === 1 ? "estaba cargado" : "estaban cargados"}.</p>}
      {lista(`${personas(r.repetidos.length)} ya ${r.repetidos.length === 1 ? "estaba" : "estaban"}: no se ${r.repetidos.length === 1 ? "repite" : "repiten"}`, r.repetidos)}
      {lista(r.problemas.length === 1 ? "1 fila con un problema: queda afuera" : `${numero(r.problemas.length)} filas con un problema: quedan afuera`, r.problemas)}
      {listo && r.problemas.length > 0 && <p>Podés corregir esas filas en tu planilla y volver a importarla entera: los que ya entraron no se repiten si tienen teléfono.</p>}
    </section>
  );
}
