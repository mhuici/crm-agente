"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { crear } from "./acciones";
import { CamposContacto, type Opcion } from "./CamposContacto";

export function NuevoContacto({ negocio, etapas, campos }: { negocio: string; etapas: Opcion[]; campos: Opcion[] }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" className="primario" onClick={() => setAbierto(true)}>Nuevo contacto</button>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo="Nuevo contacto">
        <Formulario accion={crear.bind(null, negocio)} boton="Agregar" alGuardar={() => setAbierto(false)}><CamposContacto etapas={etapas} campos={campos} /></Formulario>
      </Dialogo>
    </>
  );
}
