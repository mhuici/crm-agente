"use client";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { personas } from "../../contactos/textos";
import { agregarEtapa, correr, guardarEtapa, quitarEtapa } from "./acciones";
import s from "./ajustes.module.css";

interface Etapa { id: string; nombre: string; tipo: "abierta" | "ganada" | "perdida"; contactos: number; reglas: number }
const TIPOS = { abierta: "En curso", ganada: "Ganada", perdida: "Perdida" };
const Tipo = ({ de = "abierta" }: { de?: Etapa["tipo"] }) => (
  <label>Tipo<select name="tipo" defaultValue={de}>{Object.entries(TIPOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><span className="chico">Las ganadas y las perdidas no suman en «en juego».</span></label>);

export function Etapas({ negocio, etapas }: { negocio: string; etapas: Etapa[] }) {
  const [abierta, setAbierta] = useState("");
  const [moviendo, empezar] = useTransition();
  const [error, setError] = useState("");
  const ultimo = useRef<HTMLButtonElement>(null);
  const e = etapas.find((x) => x.id === abierta), otras = etapas.filter((x) => x.id !== abierta);
  const cerrar = () => setAbierta("");

  const mover = (b: HTMLButtonElement, id: string, hacia: 1 | -1) => {
    if (moviendo) return;
    ultimo.current = b; setError("");
    empezar(async () => {
      let r;
      try { r = await correr(negocio, id, hacia); } catch (x) { unstable_rethrow(x); }
      if (!r?.ok) setError(r?.error ?? "No se pudo guardar. Revisá la conexión y probá de nuevo.");
    });
  };
  // Al cambiar de lugar o quedar apagado, el botón pierde el foco y con el teclado hay que empezar de nuevo.
  useEffect(() => {
    const b = ultimo.current;
    if (b && (document.activeElement === document.body || document.activeElement === b)) (b.disabled ? b.parentElement?.querySelector<HTMLButtonElement>("button:not(:disabled)") : b)?.focus();
  }, [etapas]);

  return (
    <div className="pila">
      <ol className="lista">{etapas.map((x, i) => (
        <li key={x.id}>
          <span className={s.texto}>{x.nombre}<br /><span className="chico">{TIPOS[x.tipo]} · {personas(x.contactos)}</span></span>
          <span className={s.botones}>
            <button type="button" aria-label={`Subir ${x.nombre}`} disabled={i === 0} onClick={(ev) => mover(ev.currentTarget, x.id, -1)}>↑</button>
            <button type="button" aria-label={`Bajar ${x.nombre}`} disabled={i === etapas.length - 1} onClick={(ev) => mover(ev.currentTarget, x.id, 1)}>↓</button>
            <button type="button" aria-label={`Editar ${x.nombre}`} onClick={() => setAbierta(x.id)}>Editar</button>
          </span>
        </li>))}</ol>
      {error && <p role="alert" className="error">{error}</p>}
      <div><button type="button" onClick={() => setAbierta("nueva")}>Agregar etapa</button></div>

      <Dialogo abierto={abierta === "nueva"} alCerrar={cerrar} titulo="Agregar etapa">
        <Formulario accion={agregarEtapa.bind(null, negocio)} boton="Agregar" alGuardar={cerrar}>
          <label>Nombre<input name="nombre" required maxLength={40} autoComplete="off" placeholder="Seña paga" /></label>
          <label>Va después de<select name="despues" defaultValue={etapas.findLast((x) => x.tipo === "abierta")?.id ?? etapas.at(-1)?.id}>{etapas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
          <Tipo />
        </Formulario>
      </Dialogo>
      <Dialogo abierto={!!e} alCerrar={cerrar} titulo={`Etapa ${e?.nombre ?? ""}`}>
        {e && <>
          <Formulario accion={guardarEtapa.bind(null, negocio, e.id)} boton="Guardar" alGuardar={cerrar}>
            <label>Nombre<input name="nombre" required maxLength={40} autoComplete="off" defaultValue={e.nombre} /></label>
            <Tipo de={e.tipo} />
          </Formulario>
          {otras.length > 0 && <div className={s.corte}><Formulario accion={quitarEtapa.bind(null, negocio, e.id)} boton="Borrar etapa" peligro alGuardar={cerrar}>
            <h3>Borrar esta etapa</h3>
            {e.contactos > 0 && <label>Tiene {personas(e.contactos)}. {e.contactos === 1 ? "Pasarlo" : "Pasarlos"} a<select name="pasarA" required defaultValue=""><option value="" disabled>Elegí una etapa</option>{otras.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
            {e.reglas > 0 && <p>{e.reglas === 1 ? "Se borra también su regla de seguimiento." : `Se borran también sus ${e.reglas} reglas de seguimiento.`}</p>}
          </Formulario></div>}
        </>}
      </Dialogo>
    </div>
  );
}
