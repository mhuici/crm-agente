"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { desconectarNumero } from "./acciones";

export function Desconectar({ negocio, numero }: { negocio: string; numero: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <div><button type="button" className="peligro" onClick={() => setAbierto(true)}>Desconectar</button></div>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo={`¿Desconectar el ${numero}?`}>
        <Formulario accion={() => desconectarNumero(negocio)} boton="Desconectar" peligro alGuardar={() => setAbierto(false)}>
          <p>El CRM deja de recibir y mandar mensajes de ese número, y se borra la clave guardada. Los chats y los contactos quedan.</p>
        </Formulario>
      </Dialogo>
    </>
  );
}
