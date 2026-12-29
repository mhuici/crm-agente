"use client";
import { useState } from "react";
import type { Rol } from "@/lib/base";
import { Formulario } from "@/ui/Formulario";
import { crearInvitacion } from "./acciones";

export function Invitar({ negocio, implementa }: { negocio: string; implementa: boolean }) {
  const [enlace, setEnlace] = useState("");
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="pila">
      <Formulario boton="Crear enlace de invitación" accion={async (d) => {
        const r = await crearInvitacion(negocio, d.get("rol") as Exclude<Rol, "sistema">);
        if (r.ok) { setEnlace(window.location.origin + r.valor); setCopiado(false); }
        return r;
      }}>
        <label>Va a entrar como
          <select name="rol"><option value="equipo">Equipo: usa el CRM</option><option value="duenio">Responsable: además cambia los ajustes</option>{implementa && <option value="implementador">Implementador: además ve los abonos</option>}</select>
        </label>
      </Formulario>
      {enlace && <div className="zona pila">
        <p>Mandale este enlace. Sirve una vez y vence en 7 días.</p>
        <input readOnly value={enlace} aria-label="Enlace de invitación" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" onClick={() => navigator.clipboard.writeText(enlace).then(() => setCopiado(true), () => {})}>{copiado ? "Copiado" : "Copiar enlace"}</button>
      </div>}
    </div>
  );
}
