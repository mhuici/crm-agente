"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { Resultado } from "@/lib/acceso";
import { atender, devolverAlAgente, leida, mandar } from "./acciones";
import { Adjunto, type AdjuntoVisto } from "./Adjunto";
import { Plantillas } from "./Plantillas";
import { completar, insertar } from "./rapidas";
import { Rapidas } from "./Rapidas";
import s from "./chats.module.css";

interface Mensaje { id: string; autor: "cliente" | "agente" | "persona" | "sistema"; quien: string; tipo: string; texto: string; estado: string; error: string | null; dia: string; hora: string; adjunto: AdjuntoVisto | null }
const ESTADO: Record<string, string> = { pendiente: "Mandando…", enviado: "Enviado", entregado: "Entregado", leido: "Leído" };
const NO_SE_ABRE = ["audio", "imagen", "video", "sticker", "documento"];
const SIN_CONEXION = "No pudimos conectarnos. Fijate si tenés internet y probá de nuevo: no se manda dos veces.";

export function Charla(p: {
  negocio: string; volver: string; contactoId: string; nombre: string; telefono: string | null; aceptaMensajes: boolean; atiende: "agente" | "persona"; motivo: string | null; sinLeer: number;
  abierta: boolean; contestando: boolean; conectado: boolean; agenteActivo: boolean; hayMas: boolean; mensajes: Mensaje[]; rapidas: { id: string; titulo: string; texto: string }[]; admin: boolean;
}) {
  const [texto, setTexto] = useState(""), [error, setError] = useState("");
  const [ocupado, empezar] = useTransition();
  const caja = useRef<HTMLTextAreaElement>(null);
  // El id del envío acompaña al texto: si se corta la conexión y se prueba de nuevo con lo mismo, no se manda dos veces.
  const envio = useRef({ texto: "", id: "" });

  useEffect(() => {
    if (!p.sinLeer) return;
    const marcar = () => {
      if (document.visibilityState !== "visible") return;
      leida(p.negocio, p.contactoId).catch(() => {});
      // El aviso de esta charla que haya quedado en el aparato ya no hace falta.
      navigator.serviceWorker?.getRegistration("/").then((r) => r?.getNotifications({ tag: p.contactoId })).then((ns) => ns?.forEach((n) => n.close())).catch(() => {});
    };
    marcar();
    document.addEventListener("visibilitychange", marcar);
    return () => document.removeEventListener("visibilitychange", marcar);
  }, [p.negocio, p.contactoId, p.sinLeer]);

  const correr = (fn: () => Promise<Resultado<void>>, alSalirBien?: () => void) => {
    if (ocupado) return;
    empezar(async () => {
      let e = "";
      try { const r = await fn(); if (r.ok) alSalirBien?.(); else e = r.error; } catch { e = SIN_CONEXION; }
      setError(e);
    });
  };
  const enviar = () => {
    const t = texto.trim();
    if (!t) return;
    if (envio.current.texto !== t) envio.current = { texto: t, id: crypto.randomUUID() };
    correr(() => mandar(p.negocio, p.contactoId, envio.current.id, t), () => { envio.current = { texto: "", id: "" }; setTexto(""); caja.current?.focus(); });
  };

  const poner = (t: string) => {
    const c = caja.current, fin = texto.length;
    setTexto(insertar(texto, c?.selectionStart ?? fin, c?.selectionEnd ?? fin, completar(t, p.nombre)).slice(0, 4096));
    c?.focus();
  };

  return (
    <>
      <header className={s.cabeza}>
        <div><Link href={p.volver} className={s.volver}>Todas las charlas</Link><h3><Link href={`/n/${p.negocio}/contactos/${p.contactoId}`} title="Ver la ficha">{p.nombre}</Link></h3><p className="chico">{p.telefono ?? (p.mensajes.length ? "No muestra su teléfono" : "Sin teléfono")}{!p.aceptaMensajes && " · Pidió no recibir mensajes automáticos"}</p></div>
        {p.mensajes.length > 0 && (p.atiende === "agente"
          ? <button type="button" disabled={ocupado} onClick={() => correr(() => atender(p.negocio, p.contactoId))}>Atender yo</button>
          : <button type="button" disabled={ocupado || !p.agenteActivo} onClick={() => correr(() => devolverAlAgente(p.negocio, p.contactoId))}>Devolver al agente</button>)}
        <p className={s.quien} role="status">{!p.mensajes.length ? "" : p.atiende === "persona" ? (p.motivo ? <><strong className="error">El agente frenó.</strong> {p.motivo}</> : "Atiende una persona. El agente no contesta en esta charla.")
          : !p.agenteActivo ? "El agente está apagado: contesta una persona." : p.contestando ? "El agente está por contestar…" : "Atiende el agente. Si escribís, la charla pasa a vos."}</p>
      </header>
      <Hilo mensajes={p.mensajes} de={p.nombre} hayMas={p.hayMas} alRepetir={(t) => { setTexto(t); caja.current?.focus(); }} puedeRepetir={p.abierta} />
      <footer className={s.pie}>
        {error && <p className="error" role="alert">{error}</p>}
        {!p.conectado ? <p className="chico">Para escribir hace falta conectar el número de WhatsApp.</p> : !p.mensajes.length && !p.telefono ? <p>Este contacto no tiene teléfono. Cargalo en su ficha para poder escribirle.</p> : p.abierta ? <>
          <Rapidas negocio={p.negocio} rapidas={p.rapidas} admin={p.admin} alElegir={poner} />
          <form className={s.escribir} onSubmit={(e) => { e.preventDefault(); enviar(); }}>
            <textarea ref={caja} aria-label={`Mensaje para ${p.nombre}`} placeholder="Escribí un mensaje" rows={1} maxLength={4096} value={texto} onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); enviar(); } }} />
            <button className="primario" disabled={ocupado || !texto.trim()}>{ocupado ? "Un momento…" : "Mandar"}</button>
          </form>
        </> : <>
          <p>{p.mensajes.some((m) => m.autor === "cliente") ? <><strong>Pasaron más de 24 horas desde su último mensaje.</strong> WhatsApp solo deja mandarle una plantilla aprobada. Cuando conteste, podés escribirle de nuevo.</> : <><strong>Todavía no te escribió por WhatsApp.</strong> El primer mensaje tiene que ser una plantilla aprobada.</>}</p>
          {texto.trim() && <p className="chico">Lo que estabas escribiendo no se mandó: “{texto.trim()}”</p>}
          <Plantillas negocio={p.negocio} contactoId={p.contactoId} nombre={p.nombre} />
        </>}
      </footer>
    </>
  );
}

/** Los mensajes. Baja solo si ya se estaba mirando el final, para no mover la pantalla a quien lee más arriba. */
function Hilo({ mensajes, de, hayMas, alRepetir, puedeRepetir }: { mensajes: Mensaje[]; de: string; hayMas: boolean; alRepetir: (texto: string) => void; puedeRepetir: boolean }) {
  const ref = useRef<HTMLDivElement>(null), abajo = useRef(true), u = mensajes.at(-1), ultimo = u && `${u.id} ${u.estado} ${u.error}`;
  useLayoutEffect(() => { const d = ref.current; if (d && abajo.current) d.scrollTop = d.scrollHeight; }, [ultimo]);
  return (
    <div ref={ref} className={s.hilo} role="log" aria-label="Mensajes" tabIndex={0} onScroll={(e) => { const d = e.currentTarget; abajo.current = d.scrollHeight - d.scrollTop - d.clientHeight < 80; }}>
      {!mensajes.length && <p className="vacio">Todavía no hay mensajes.</p>}
      {hayMas && <p className="chico">Se ven los últimos {mensajes.length} mensajes.</p>}
      {mensajes.map((m, i) => {
        const dudoso = m.estado === "pendiente" && m.error;
        return <div key={m.id} className={s.bloque}>
          {m.dia !== mensajes[i - 1]?.dia && <p className={s.dia}>{m.dia}</p>}
          <div className={m.autor === "cliente" ? s.suyo : s.nuestro}>
            {m.autor !== "cliente" && <span className={s.autor}>{m.autor === "agente" ? "Agente" : m.autor === "sistema" ? "Mensaje automático" : m.quien}</span>}
            {m.adjunto && <Adjunto a={m.adjunto} de={de} />}
            <p>{m.texto}</p>
            {m.autor === "cliente" && !m.adjunto && NO_SE_ABRE.includes(m.tipo) && <p className={s.autor}>Este no se puede abrir desde el CRM. Miralo en el teléfono.</p>}
            <span className={s.autor}>{m.hora}{m.autor !== "cliente" && ESTADO[m.estado] && !dudoso && ` · ${ESTADO[m.estado]}`}</span>
          </div>
          {m.autor !== "cliente" && (m.estado === "fallido" || dudoso) && <p className={s.fallo}><span className="error">{m.estado === "fallido" && "No salió. "}{m.error}</span>
            {m.estado === "fallido" && m.autor === "persona" && m.tipo === "texto" && puedeRepetir && <button type="button" className="texto" onClick={() => alRepetir(m.texto)}>Escribirlo de nuevo</button>}</p>}
        </div>;
      })}
    </div>
  );
}
