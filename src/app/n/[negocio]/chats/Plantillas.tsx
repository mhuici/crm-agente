"use client";
import { useId, useRef, useState, useTransition } from "react";
import { mandarPlantilla, verPlantillas } from "./acciones";

/** Mandar una plantilla aprobada por Meta cuando ya no se puede escribir libremente. */
export function Plantillas({ negocio, contactoId, nombre }: { negocio: string; contactoId: string; nombre: string }) {
  const [ps, setPs] = useState<{ nombre: string; idioma: string; texto: string }[] | null>(null), [i, setI] = useState(0);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null), [ocupado, empezar] = useTransition();
  const envio = useRef({ cual: -1, id: "" }), vista = useId();
  const correr = (fn: () => Promise<void>) => empezar(async () => { try { await fn(); } catch { setAviso({ ok: false, texto: "No pudimos conectarnos. Fijate si tenés internet y probá de nuevo." }); } });
  if (!ps) return <div className="fila" style={{ justifyContent: "start" }}>
    <button type="button" disabled={ocupado} onClick={() => correr(async () => { const r = await verPlantillas(negocio); if (r.ok) { setPs(r.valor); setAviso(null); } else setAviso({ ok: false, texto: r.error }); })}>{ocupado ? "Buscando…" : "Elegir una plantilla"}</button>
    {aviso && <span role="status" className={aviso.ok ? "bien" : "error"}>{aviso.texto}</span>}
  </div>;
  if (!ps.length) return <p className="chico" role="status">No hay plantillas aprobadas que el CRM pueda completar solo. Se crean en el administrador de WhatsApp de Meta: puede tener un solo dato, el nombre.</p>;
  return (
    <div className="pila">
      <label>Plantilla<select value={i} aria-describedby={vista} onChange={(e) => setI(Number(e.target.value))}>{ps.map((p, k) => <option key={`${p.nombre} ${p.idioma}`} value={k}>{p.nombre} ({p.idioma})</option>)}</select></label>
      <p id={vista} className="zona">{ps[i].texto.replace(/\{\{\s*\w+\s*\}\}/g, () => nombre.trim().split(/\s+/)[0])}</p>
      <div className="fila" style={{ justifyContent: "start" }}>
        <button type="button" className="primario" disabled={ocupado} onClick={() => correr(async () => {
          if (envio.current.cual !== i) envio.current = { cual: i, id: crypto.randomUUID() };
          const r = await mandarPlantilla(negocio, contactoId, envio.current.id, { nombre: ps[i].nombre, idioma: ps[i].idioma });
          if (r.ok) { envio.current = { cual: -1, id: "" }; setPs(null); setAviso({ ok: true, texto: "Plantilla mandada." }); } else setAviso({ ok: false, texto: r.error });
        })}>{ocupado ? "Un momento…" : "Mandar plantilla"}</button>
        <button type="button" onClick={() => { setPs(null); setAviso(null); }}>Cancelar</button>
        <span className="chico">Meta cobra cada plantilla que se entrega.</span>
        {aviso && <span role="status" className={aviso.ok ? "bien" : "error"}>{aviso.texto}</span>}
      </div>
    </div>
  );
}
