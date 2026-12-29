"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import s from "./chats.module.css";

export interface AdjuntoVisto { ruta: string; clase: "imagen" | "audio" | "video" | "archivo"; nombre: string; conocido: boolean; vencido: boolean }
type Problema = { texto: string; queda: "insistir" | "bajar" | null } | null;

/** Pregunta qué pasó con un archivo que no abrió, o si está antes de bajarlo. Null: está. */
async function revisar(ruta: string): Promise<Problema> {
  try {
    const r = await fetch(ruta, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
    if (r.ok) { r.body?.cancel(); return null; }
    const frase = r.headers.get("content-type")?.startsWith("text/plain") ? await r.text() : "";
    return { texto: frase || "No se pudo abrir. Probá de nuevo en un rato.", queda: [404, 410, 413].includes(r.status) ? null : "insistir" };
  } catch { return { texto: "No pudimos conectarnos. Fijate si tenés internet y probá de nuevo.", queda: "insistir" }; }
}

/** Lo que mandó el cliente. Se le pide a WhatsApp recién cuando hace falta: el audio y el video, al darle play. */
export function Adjunto({ a, de }: { a: AdjuntoVisto; de: string }) {
  const [problema, setProblema] = useState<Problema>(null), [grande, setGrande] = useState(false), [viendo, setViendo] = useState(false);
  if (a.vencido) return <p className={s.autor}>El archivo ya no está. WhatsApp los guarda 7 días.</p>;
  const bajar = <a className={s.bajar} href={`${a.ruta}?bajar=1`} aria-label={`Bajar ${a.nombre}`} aria-busy={viendo} onClick={async (e) => {
    // Primero se fija si está: así, si ya no está, lo dice acá y no te saca de la charla.
    e.preventDefault();
    const enlace = e.currentTarget.href;
    if (viendo) return;
    setViendo(true);
    const p = await revisar(a.ruta);
    setViendo(false); setProblema(p);
    if (!p) window.location.assign(enlace);
  }}>{viendo ? "Un momento…" : "Bajar"}</a>;
  if (problema) return <><p className={s.autor} role="status"><span className="error">{problema.texto}</span></p>
    {problema.queda === "bajar" ? bajar : problema.queda && <button type="button" className={`texto ${s.bajar}`} onClick={() => setProblema(null)}>Probar de nuevo</button>}</>;

  const alFallar = async () => setProblema((await revisar(a.ruta)) ?? { texto: "Este navegador no puede mostrarlo. Probá con otro, o bajalo y abrilo en tu aparato.", queda: "bajar" });
  if (a.clase === "imagen") return (
    <>
      {/* next/image guardaría una copia en el servidor: estas fotos no se guardan. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <button type="button" className={s.foto} onClick={() => setGrande(true)}><img src={a.ruta} alt={`Imagen de ${de}. Tocá para agrandarla.`} loading="lazy" onError={alFallar} /></button>
      <Dialogo abierto={grande} alCerrar={() => setGrande(false)} titulo={`Imagen de ${de}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={a.ruta} alt={`Imagen de ${de}`} className={s.grande} />{bajar}
      </Dialogo>
    </>
  );
  if (a.clase === "audio") return <><audio className={s.audio} controls preload="none" src={a.ruta} aria-label={`Audio de ${de}`} onError={alFallar} />{bajar}</>;
  if (a.clase === "video") return <><video className={s.video} controls playsInline preload="none" src={a.ruta} aria-label={`Video de ${de}`} onError={alFallar} />{bajar}</>;
  return <>{bajar}{!a.conocido && <p className={s.autor}>No es un tipo de archivo habitual. Abrilo solo si lo estabas esperando.</p>}</>;
}
