"use client";
import Link from "next/link";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { crear } from "./acciones";
import { CamposContacto, type Opcion } from "./CamposContacto";

export function NuevoContacto({ negocio, etapas, campos }: { negocio: string; etapas: Opcion[]; campos: Opcion[] }) {
  const [abierto, setAbierto] = useState(false), [agregado, setAgregado] = useState<{ id: string; nombre: string } | null>(null);
  return (
    <>
      <button type="button" className="primario" onClick={() => { setAbierto(true); setAgregado(null); }}>Nuevo contacto</button>
      {/* La lista va por orden alfabético: sin esto no se ve si quedó. */}
      <span role="status" style={agregado ? { flexBasis: "100%", order: 1 } : undefined}>{agregado && <><span className="bien">Agregado:</span> <Link href={`/n/${negocio}/contactos/${agregado.id}`}>{agregado.nombre}</Link></>}</span>
      <Dialogo abierto={abierto} alCerrar={() => setAbierto(false)} titulo="Nuevo contacto">
        <Formulario boton="Agregar" alGuardar={() => setAbierto(false)} accion={async (d) => {
          const r = await crear(negocio, d);
          if (r.ok) setAgregado({ id: r.valor, nombre: String(d.get("nombre")).trim() });
          return r;
        }}><CamposContacto etapas={etapas} campos={campos} /></Formulario>
      </Dialogo>
    </>
  );
}
