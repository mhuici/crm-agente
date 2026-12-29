"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { borrar } from "../acciones";

export function Borrar({ negocio, contacto, nombre }: { negocio: string; contacto: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" className="peligro" onClick={() => setAbierto(true)}>Borrar</button>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo={`Borrar a ${nombre}`}>
        <Formulario accion={() => borrar(negocio, contacto)} boton="Borrar para siempre" peligro>
          <p>Se borran sus datos, notas, tareas, turnos y la conversación. Los turnos que tenía reservados quedan libres. No se puede deshacer.</p>
        </Formulario>
      </Dialogo>
    </>
  );
}
