"use client";
import { useState } from "react";
import type { Recurso } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { guardarRecursoAccion } from "./acciones";
import { Pausar } from "./Pausar";
import css from "./ajustes.module.css";

export function Atienden({ negocio, recursos }: { negocio: string; recursos: Recurso[] }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  return (
    <div>
      {recursos.map((r) => (
        <article key={r.id} className={`${css.ficha} ${r.activo ? "" : css.pausado}`}>
          <div className="fila"><h3>{r.nombre}{r.activo ? "" : " (en pausa)"}</h3>
            <span className="fila"><button type="button" aria-expanded={abierto === r.id} onClick={() => setAbierto(abierto === r.id ? null : r.id)}>{abierto === r.id ? "Cerrar" : "Cambiar nombre"}<span className={css.lector}> de {r.nombre}</span></button>
              <Pausar negocio={negocio} que="recurso" id={r.id} nombre={r.nombre} activo={r.activo} /></span></div>
          {abierto === r.id && <Formulario accion={guardarRecursoAccion.bind(null, negocio, r.id)} boton="Guardar" alGuardar={() => setAbierto(null)}><label>Nombre<input name="nombre" required maxLength={80} defaultValue={r.nombre} /></label></Formulario>}
        </article>
      ))}
      <div className={css.ficha} style={{ border: 0 }}>
        <Formulario accion={guardarRecursoAccion.bind(null, negocio, undefined)} boton="Agregar" limpiar listo="Agregado. Cargale los horarios acá abajo."><label>Agregar a alguien más<input name="nombre" required maxLength={80} placeholder="Nombre de la persona o del lugar" /></label></Formulario>
      </div>
    </div>
  );
}
