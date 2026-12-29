"use client";
import { useRef, useState } from "react";
import type { Recurso } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { guardarRecursoAccion } from "./acciones";
import { Dicho } from "./Dicho";
import { Pausar } from "./Pausar";
import css from "./ajustes.module.css";

export function Atienden({ negocio, recursos }: { negocio: string; recursos: Recurso[] }) {
  const [abierto, setAbierto] = useState<string | null>(null), [dicho, setDicho] = useState("");
  const botones = useRef<Record<string, HTMLButtonElement | null>>({});
  const guardado = (id: string) => { setAbierto(null); setDicho(id); botones.current[id]?.focus(); };
  return (
    <div>
      {recursos.map((r) => (
        <article key={r.id} className={`${css.ficha} ${r.activo ? "" : css.pausado}`}>
          <div className="fila"><h3>{r.nombre}{r.activo ? "" : " (en pausa)"}</h3>
            <span className="fila" style={{ justifyContent: "start" }}><button type="button" ref={(b) => { botones.current[r.id] = b; }} aria-expanded={abierto === r.id} onClick={() => { setAbierto(abierto === r.id ? null : r.id); setDicho(""); }}>{abierto === r.id ? "Cerrar" : "Cambiar nombre"}<span className={css.lector}> de {r.nombre}</span></button>
              <Pausar negocio={negocio} que="recurso" id={r.id} nombre={r.nombre} activo={r.activo} /><Dicho>{dicho === r.id && "Listo, quedó guardado."}</Dicho></span></div>
          {abierto === r.id && <Formulario accion={guardarRecursoAccion.bind(null, negocio, r.id)} boton="Guardar" alGuardar={() => guardado(r.id)}><label>Nombre<input name="nombre" required maxLength={80} defaultValue={r.nombre} /></label></Formulario>}
        </article>
      ))}
      <div className={css.ficha} style={{ border: 0 }}>
        <Formulario accion={guardarRecursoAccion.bind(null, negocio, undefined)} boton="Agregar" limpiar listo="Agregado. Cargale los horarios acá abajo."><label>Agregar a alguien más<input name="nombre" required maxLength={80} placeholder="Nombre de la persona o del lugar" /></label></Formulario>
      </div>
    </div>
  );
}
