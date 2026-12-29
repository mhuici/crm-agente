"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { personas } from "../../contactos/textos";
import { agregarCampo, guardarCampo, quitarCampo } from "./acciones";
import s from "./ajustes.module.css";

export function Campos({ negocio, campos }: { negocio: string; campos: { id: string; nombre: string; contactos: number }[] }) {
  const [abierto, setAbierto] = useState("");
  const x = campos.find((c) => c.id === abierto), cerrar = () => setAbierto("");
  return (
    <div className="pila">
      {campos.length > 0 && <ul className="lista">{campos.map((c) => <li key={c.id}><span className={s.texto}>{c.nombre}</span><button type="button" aria-label={`Editar ${c.nombre}`} onClick={() => setAbierto(c.id)}>Editar</button></li>)}</ul>}
      <Formulario accion={agregarCampo.bind(null, negocio)} boton="Agregar dato" limpiar>
        <label>Dato nuevo<input name="nombre" required maxLength={40} autoComplete="off" placeholder="Por ejemplo: Instagram" /></label>
      </Formulario>
      <Dialogo abierto={!!x} alCerrar={cerrar} titulo={`Dato ${x?.nombre ?? ""}`}>
        {x && <>
          <Formulario accion={guardarCampo.bind(null, negocio, x.id)} boton="Guardar" alGuardar={cerrar}><label>Nombre<input name="nombre" required maxLength={40} autoComplete="off" defaultValue={x.nombre} /></label></Formulario>
          <div className={s.corte}><Formulario accion={() => quitarCampo(negocio, x.id)} boton="Borrar dato" peligro alGuardar={cerrar}>
            <h3>Borrar este dato</h3>
            <p>{x.contactos ? `Se borra también lo que está cargado en ${personas(x.contactos)}. No se puede deshacer.` : "Ningún contacto lo tiene cargado."}</p>
          </Formulario></div>
        </>}
      </Dialogo>
    </div>
  );
}
