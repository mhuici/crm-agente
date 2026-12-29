"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { sacarMiembro } from "./acciones";

export function Sacar({ negocio, usuarioId, nombre }: { negocio: string; usuarioId: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" className="peligro" aria-label={`Sacar a ${nombre}`} onClick={() => setAbierto(true)}>Sacar</button>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo={`¿Sacar a ${nombre}?`}>
        <Formulario accion={() => sacarMiembro(negocio, usuarioId)} boton="Sacar" peligro alGuardar={() => setAbierto(false)}>
          <p>Deja de entrar a este negocio en el momento. Lo que cargó queda. Para que vuelva, hay que mandarle otra invitación.</p>
        </Formulario>
      </Dialogo>
    </>
  );
}
