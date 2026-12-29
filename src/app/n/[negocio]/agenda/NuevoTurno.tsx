"use client";
import { useState } from "react";
import type { Recurso } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { sacarTurno, type Guardado } from "./acciones";
import type { ServicioV } from "./Agenda";
import { BuscarContacto } from "./BuscarContacto";
import { ElegirHorario } from "./ElegirHorario";

export interface Sugerido { dia: string; recursoId: string; hora: string }

export function NuevoTurno({ negocio, servicios, recursos, sugerido, alGuardar }: { negocio: string; servicios: ServicioV[]; recursos: Recurso[]; sugerido: Sugerido; alGuardar: (g: Guardado) => void }) {
  const [servicioId, setServicioId] = useState(servicios.length === 1 ? servicios[0].id : "");
  const [recursoId, setRecursoId] = useState(sugerido.recursoId);
  const [vuelta, setVuelta] = useState(0);
  const s = servicios.find((x) => x.id === servicioId);
  const pueden = recursos.filter((r) => !s?.recursos.length || s.recursos.includes(r.id));
  const quien = pueden.some((r) => r.id === recursoId) ? recursoId : "";
  return (
    <Formulario boton="Guardar turno" accion={async (d) => {
      const r = await sacarTurno(negocio, d);
      if (r.ok) alGuardar(r.valor); else setVuelta(vuelta + 1);
      return r;
    }}>
      <label>Servicio<select name="servicio" required value={servicioId} onChange={(e) => setServicioId(e.target.value)}><option value="">Elegí uno</option>{servicios.map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.duracion} min)</option>)}</select></label>
      <BuscarContacto negocio={negocio} etiqueta="Para quién" conNuevo />
      {pueden.length > 1 ? <label>Con quién<select name="recurso" value={quien} onChange={(e) => setRecursoId(e.target.value)}><option value="">Cualquiera que esté libre</option>{pueden.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
        : recursos.length > 1 && pueden[0] && <p className="chico">Lo atiende {pueden[0].nombre}.</p>}
      {s?.sena && <label className="linea"><input type="checkbox" name="sena" value="si" /><span>Pedir la seña de {s.sena}<br /><span className="chico">Te damos el enlace para mandarle y el turno se confirma cuando paga.</span></span></label>}
      <ElegirHorario negocio={negocio} servicioId={servicioId} recursoId={quien} diaInicial={sugerido.dia} horaInicial={sugerido.hora} vuelta={vuelta} />
    </Formulario>
  );
}
