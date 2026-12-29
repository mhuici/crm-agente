"use client";
import { Formulario } from "@/ui/Formulario";
import { guardar } from "../acciones";
import { CamposContacto, type Opcion } from "../CamposContacto";

export function Datos({ negocio, contacto, inicial, etapas, campos }: { negocio: string; contacto: string; inicial: Record<string, string>; etapas: Opcion[]; campos: Opcion[] }) {
  return (
    <Formulario boton="Guardar" listo="Guardado" accion={(d) => {
      // Se manda solo lo que se tocó: así no se pisa lo que otra persona o el agente cambió mientras tanto.
      for (const [k, v] of [...d]) if (v === inicial[k]) d.delete(k);
      return guardar(negocio, contacto, d);
    }}>
      <CamposContacto inicial={inicial} etapas={etapas} campos={campos} />
      <label>Mensajes por WhatsApp<select key={inicial.acepta} name="acepta" defaultValue={inicial.acepta}><option value="si">Se le puede escribir</option><option value="no">Pidió que no le escriban</option></select></label>
    </Formulario>
  );
}
