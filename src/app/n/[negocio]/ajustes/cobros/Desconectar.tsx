"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { desconectarCuenta } from "./acciones";

export function Desconectar({ negocio, nombre, esperan }: { negocio: string; nombre: string; esperan: number }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <div><button type="button" className="peligro" onClick={() => setAbierto(true)}>Desconectar</button></div>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo="¿Desconectar Mercado Pago?">
        <Formulario accion={() => desconectarCuenta(negocio)} boton="Desconectar" peligro alGuardar={() => setAbierto(false)}>
          <p>Se borran las claves de {nombre} y el agente vuelve a reservar sin pedir seña. Lo que ya se cobró queda en Mercado Pago.</p>
          {esperan > 0 && <p className="zona">{esperan === 1 ? "Hay 1 turno esperando la seña: queda reservado sin cobrarla, con una tarea" : `Hay ${esperan} turnos esperando la seña: quedan reservados sin cobrarla, con una tarea por cada uno`} para que mires en Mercado Pago si pagó.</p>}
        </Formulario>
      </Dialogo>
    </>
  );
}
