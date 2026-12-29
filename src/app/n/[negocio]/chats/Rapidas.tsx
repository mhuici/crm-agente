"use client";
import { useState } from "react";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { borrarRapida, guardarRapida } from "./acciones";
import s from "./chats.module.css";

interface Rapida { id: string; titulo: string; texto: string }

/** Los textos cortos del negocio, a un toque. Entran en el casillero para revisarlos: no se mandan solos. */
export function Rapidas({ negocio, rapidas, admin, alElegir }: { negocio: string; rapidas: Rapida[]; admin: boolean; alElegir: (texto: string) => void }) {
  const [abierto, setAbierto] = useState(false), [cual, setCual] = useState<string | null>(null);
  if (!rapidas.length && !admin) return null;
  const cerrar = () => { setAbierto(false); setCual(null); };
  return (
    <>
      <div className={s.rapidas} role="group" aria-label="Respuestas rápidas">
        {rapidas.map((r) => <button key={r.id} type="button" title={r.texto} onClick={() => alElegir(r.texto)}>{r.titulo}</button>)}
        {admin && <button type="button" className="texto" onClick={() => setAbierto(true)}>{rapidas.length ? "Editar" : "Crear respuestas rápidas"}</button>}
      </div>
      <Dialogo abierto={abierto} alCerrar={cerrar} titulo="Respuestas rápidas">
        <div className="pila">
          <p className="chico">Textos que el equipo repite. Aparecen arriba del casillero: al tocar una se escribe sola, y la mandás vos. Donde pongas {"{nombre}"} va el nombre del cliente.</p>
          {rapidas.length > 0 && <ul className="lista">{rapidas.map((r) => <li key={r.id}>{cual === r.id
            ? <div className={s.rapida}><Formulario accion={guardarRapida.bind(null, negocio, r.id)} boton="Guardar" alGuardar={() => setCual(null)}><Campos r={r} /></Formulario>
              <div className="fila" style={{ justifyContent: "start" }}><button type="button" onClick={() => setCual(null)}>Cancelar</button><Formulario className="" accion={() => borrarRapida(negocio, r.id)} boton="Borrar" peligro /></div></div>
            : <><span className={s.muestra}><strong>{r.titulo}</strong><span className="chico">{r.texto}</span></span><button type="button" onClick={() => setCual(r.id)} aria-label={`Cambiar ${r.titulo}`}>Cambiar</button></>}</li>)}</ul>}
          <h3>Agregar una</h3>
          <Formulario accion={guardarRapida.bind(null, negocio, null)} boton="Agregar" listo="Agregada" limpiar><Campos /></Formulario>
        </div>
      </Dialogo>
    </>
  );
}
const Campos = ({ r }: { r?: Rapida }) => <>
  <label>Nombre corto<input name="titulo" required maxLength={40} defaultValue={r?.titulo} placeholder="Dirección" autoComplete="off" /></label>
  <label>Texto<textarea name="texto" required maxLength={1000} defaultValue={r?.texto} placeholder="Hola {nombre}, estamos en…" /></label>
</>;
