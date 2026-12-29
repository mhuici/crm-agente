"use client";
import { useEffect, useId, useRef, useState } from "react";
import { buscar, type Encontrado } from "./acciones";
import css from "./agenda.module.css";

/** Busca mientras se escribe y deja elegido un contacto en el campo "contacto" del formulario. */
export function BuscarContacto({ negocio, etiqueta, conNuevo }: { negocio: string; etiqueta: string; conNuevo?: boolean }) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [elegido, setElegido] = useState<Encontrado | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [r, setR] = useState<{ de: string; lista: Encontrado[]; error?: string } | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const q = texto.trim();
  useEffect(() => {
    if (!q) return;
    let vivo = true;
    const espera = setTimeout(() => {
      buscar(negocio, q).then((x) => { if (vivo) setR(x.ok ? { de: q, lista: x.valor } : { de: q, lista: [], error: x.error }); }, () => { if (vivo) setR({ de: q, lista: [], error: "No se pudo buscar. Fijate si tenés internet y escribilo de nuevo." }); });
    }, 250);
    return () => { vivo = false; clearTimeout(espera); };
  }, [negocio, q]);

  if (elegido) return (
    <div className={css.elegido}><input type="hidden" name="contacto" value={elegido.id} />
      <span><span className="chico">{etiqueta}</span><br /><b>{elegido.nombre}</b> <span className="chico">{elegido.telefono}</span></span>
      <button type="button" autoFocus onClick={() => { setElegido(null); setTexto(""); }}>Cambiar</button></div>
  );
  if (nuevo) return (
    <div className="pila">
      <label>Nombre<input name="nombre" required maxLength={120} defaultValue={/\d{4}/.test(q) ? "" : q} autoFocus /></label>
      <label>Teléfono, si lo tenés<input name="telefono" type="tel" maxLength={40} defaultValue={/\d{4}/.test(q) ? q : ""} placeholder="11 5555-1234" /></label>
      <div><button type="button" className="texto" onClick={() => setNuevo(false)}>Buscar entre los contactos</button></div>
    </div>
  );
  const lista = q && r ? r.lista : [];
  const elegir = (k: Encontrado) => { setElegido(k); setR(null); };
  return (
    <div className="pila" style={{ gap: 4 }}>
      <label htmlFor={id}>{etiqueta}</label>
      <input id={id} ref={campo} type="search" autoComplete="off" value={texto} maxLength={100} placeholder="Nombre o teléfono" onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (r?.de === q && lista.length === 1) elegir(lista[0]); } }} />
      {lista.length > 0 && <ul className={css.encontrados} aria-label="Contactos encontrados">{lista.map((k) => <li key={k.id}><button type="button" onClick={() => elegir(k)}>{k.nombre}<span className="chico">{k.telefono}</span></button></li>)}</ul>}
      <p role="status" className="chico">{q && r?.error ? r.error : q && r?.de === q && !lista.length ? "No hay nadie con ese nombre o teléfono." : ""}</p>
      {conNuevo && <div><button type="button" className="texto" onClick={() => setNuevo(true)}>Es alguien nuevo</button></div>}
    </div>
  );
}
