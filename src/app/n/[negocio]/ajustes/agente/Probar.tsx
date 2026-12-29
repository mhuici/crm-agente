"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import type { TurnoDePrueba } from "@/lib/ia/atencion-prueba";
import { probarAgente } from "./acciones";
import css from "./agente.module.css";

interface Globo { de: "cliente" | "negocio"; texto: string; hizo?: string[]; motivo?: string }
const EJEMPLOS = ["Hola, ¿cuánto sale?", "¿Tenés turno esta semana?", "¿Me hacés un descuento?"];

export function Probar({ negocio }: { negocio: string }) {
  const [charla, setCharla] = useState<Globo[]>([]);
  const [turnos, setTurnos] = useState<TurnoDePrueba[]>([]);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [pensando, empezar] = useTransition();
  const fin = useRef<HTMLDivElement>(null), campo = useRef<HTMLInputElement>(null);
  useEffect(() => { fin.current?.scrollTo({ top: fin.current.scrollHeight }); }, [charla, pensando]);

  const mandar = (t: string) => {
    t = t.trim();
    if (!t || pensando) return;
    const nueva: Globo[] = [...charla, { de: "cliente", texto: t }];
    setCharla(nueva); setTexto(""); setError("");
    empezar(async () => {
      const r = await probarAgente(negocio, { mensajes: nueva.filter((m) => m.texto).slice(-30).map(({ de, texto }) => ({ de, texto })), turnos }).catch(() => ({ ok: false as const, error: "No llegó la respuesta. Fijate si tenés internet y probá de nuevo." }));
      // Si falla, lo escrito vuelve al campo para reintentar.
      if (!r.ok) { setCharla(charla); setTexto(t); setError(r.error); }
      else { setCharla([...nueva, { de: "negocio", ...r.valor }]); setTurnos(r.valor.turnos); }
      campo.current?.focus();
    });
  };

  return (
    <div className={css.chat}>
      <div ref={fin} className={css.mensajes} role="log" aria-label="Charla de prueba" tabIndex={0}>
        {!charla.length && <div className="pila"><p className="chico">Probá con una de estas, o escribí la tuya:</p><div className={css.ejemplos}>{EJEMPLOS.map((e) => <button key={e} type="button" disabled={pensando} onClick={() => mandar(e)}>{e}</button>)}</div></div>}
        {charla.map((m, i) => (
          <div key={i} className={m.de === "cliente" ? css.cliente : css.agente}>
            {m.texto && <p className={css.globo}><span className={css.quien}>{m.de === "cliente" ? "Vos, como cliente" : "Agente"}</span>{m.texto}</p>}
            {!!m.hizo?.length && <p className="chico">En la prueba {m.hizo.join("; ")}. No quedó en tu agenda.</p>}
            {m.motivo && <p className={css.frena}><strong>Acá frena y te avisa.</strong> {m.motivo}</p>}
          </div>
        ))}
        {pensando && <p className="chico">El agente está escribiendo…</p>}
      </div>
      <form className={css.escribir} onSubmit={(e) => { e.preventDefault(); mandar(texto); }}>
        <input ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Mensaje del cliente" placeholder="Escribí como un cliente" maxLength={1000} autoComplete="off" />
        <button className="primario" disabled={pensando || !texto.trim()}>Mandar</button>
      </form>
      <div className={css.pie}>
        <span role="alert" className="error">{error}</span>
        {charla.length > 0 && <button type="button" className="texto" disabled={pensando} onClick={() => { setCharla([]); setTurnos([]); setError(""); campo.current?.focus(); }}>Empezar de nuevo</button>}
      </div>
    </div>
  );
}
