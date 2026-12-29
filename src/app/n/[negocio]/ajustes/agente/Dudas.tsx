"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Formulario } from "@/ui/Formulario";
import { ensenar, noHaceFalta } from "./acciones";
import css from "./agente.module.css";
import { Boton } from "./Boton";

export interface DudaVista { id: string; pregunta: string; veces: number; cuando: string; charlas: { contacto_id: string; nombre: string }[]; sugerida: string }
const DE_ENTRADA = 5;

/** Lo que el agente no supo contestar, para enseñárselo. */
export function Dudas({ negocio, dudas }: { negocio: string; dudas: DudaVista[] }) {
  const [abierta, setAbierta] = useState(""), [todas, setTodas] = useState(false), [aviso, setAviso] = useState("");
  const titulo = useRef<HTMLHeadingElement>(null);
  // La que se resuelve desaparece de la lista: sin esto, quien usa teclado se queda sin saber dónde está.
  const listo = (t: string) => { setAviso(t); titulo.current?.focus(); };
  return (
    <section className={`pila ${css.ancla}`} id="dudas">
      <h2 ref={titulo} tabIndex={-1}>Esto no lo supo{dudas.length > 0 && ` (${dudas.length})`}</h2>
      <p>{dudas.length ? "Preguntas de clientes que no están en lo que cargaste. Escribí la respuesta una vez y la usa desde el próximo mensaje." : "No hay nada pendiente. Cuando un cliente pregunte algo que no está cargado, va a aparecer acá para que se lo enseñes."}</p>
      <p role="status" className="bien" hidden={!aviso}>{aviso}</p>
      {dudas.length > 0 && <ul className={css.dudas}>
        {(todas ? dudas : dudas.slice(0, DE_ENTRADA)).map((d) => (
          <li key={d.id} className="tarjeta">
            <h3>{d.pregunta}</h3>
            <p className="chico">{d.veces > 1 ? `La preguntaron ${d.veces} veces, la última el ` : "La preguntaron el "}{d.cuando}. {d.charlas.length > 1 ? "Charlas con " : "Charla con "}
              {d.charlas.slice(0, 3).map((k, i) => <span key={k.contacto_id}>{i > 0 && ", "}<Link href={`/n/${negocio}/chats?contacto=${k.contacto_id}`}>{k.nombre}</Link></span>)}{d.charlas.length > 3 && ` y ${d.charlas.length - 3} más`}</p>
            {abierta === d.id ? (
              <Formulario boton="Enseñárselo" accion={async (f) => { const r = await ensenar(negocio, { dudaId: d.id }, f); if (r.ok) listo("Listo: ya lo sabe."); return r; }}>
                <label>La pregunta<input name="pregunta" defaultValue={d.pregunta} maxLength={300} required /></label>
                <label>Lo que tiene que contestar<textarea name="respuesta" defaultValue={d.sugerida} maxLength={1000} required autoFocus />
                  <span className="chico">{d.sugerida ? "Es lo que contestó tu equipo en esa charla. Dejalo como para cualquier cliente, sin nombres ni datos de nadie." : "Escribilo como para cualquier cliente. Si más adelante cambia, se corrige más abajo."}</span></label>
              </Formulario>
            ) : null}
            <div className={css.botones}>
              <button type="button" aria-expanded={abierta === d.id} className={abierta === d.id ? "texto" : undefined} onClick={() => { setAviso(""); setAbierta(abierta === d.id ? "" : d.id); }}>{abierta === d.id ? "Dejarlo para después" : d.sugerida ? "Ver la respuesta sugerida" : "Escribir la respuesta"}</button>
              <Boton className="texto" accion={() => noHaceFalta(negocio, d.id)} alHacer={() => listo("Listo: la sacamos de la lista.")}>No hace falta</Boton>
            </div>
          </li>
        ))}
      </ul>}
      {!todas && dudas.length > DE_ENTRADA && <button type="button" className={css.solo} onClick={() => setTodas(true)}>Ver las {dudas.length}</button>}
    </section>
  );
}
