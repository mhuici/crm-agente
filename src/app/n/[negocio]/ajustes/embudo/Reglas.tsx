"use client";
import { useState } from "react";
import type { Seguimiento } from "@/lib/dominio/seguimientos";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { personas } from "../../contactos/textos";
import { guardarRegla, quitarRegla } from "./acciones";
import s from "./ajustes.module.css";

type Opcion = { id: string; nombre: string };
export function Reglas({ negocio, reglas, etapas }: { negocio: string; reglas: Seguimiento[]; etapas: Opcion[] }) {
  const [abierta, setAbierta] = useState("");
  const [aviso, setAviso] = useState("");
  const r = reglas.find((x) => x.id === abierta), cerrar = () => setAbierta("");
  return (
    <div className="pila">
      {reglas.length > 0 ? <ul className="lista">{reglas.map((x) => <li key={x.id}>
        <span className={s.texto}>{x.dias === 1 ? "1 día" : `${x.dias} días`} en {x.etapa}{!x.activo && " (pausada)"}<br /><span className="chico">{x.accion === "tarea" ? "Crea la tarea" : "Manda el mensaje"}: {x.texto}</span></span>
        <button type="button" aria-label={`Editar la regla de ${x.etapa}, ${x.dias} días`} onClick={() => { setAviso(""); setAbierta(x.id); }}>Editar</button></li>)}</ul>
        : <p className="chico">Todavía no hay reglas.</p>}
      <p role="status" className="bien" hidden={!aviso}>{aviso}</p>
      <div><button type="button" onClick={() => { setAviso(""); setAbierta("nueva"); }}>Agregar regla</button></div>
      <Dialogo abierto={abierta === "nueva" || !!r} alCerrar={cerrar} titulo={r ? "Cambiar la regla" : "Agregar regla"}>
        <Regla key={abierta} r={r} etapas={etapas} guardar={async (d) => {
          const x = await guardarRegla(negocio, r?.id ?? null, d);
          if (x.ok) setAviso(!x.valor ? "Guardada." : `Guardada. ${x.valor === 1 ? "Quedó" : "Quedaron"} afuera ${personas(x.valor)} que ya ${x.valor === 1 ? "llevaba" : "llevaban"} más días.`);
          return x;
        }} cerrar={cerrar} />
        {r && <div className={s.corte}><Formulario accion={() => quitarRegla(negocio, r.id)} boton="Borrar regla" peligro alGuardar={cerrar} /></div>}
      </Dialogo>
    </div>
  );
}

function Regla({ r, etapas, guardar, cerrar }: { r?: Seguimiento; etapas: Opcion[]; guardar: (d: FormData) => ReturnType<typeof guardarRegla>; cerrar: () => void }) {
  const [accion, setAccion] = useState(r?.accion ?? "tarea");
  return (
    <Formulario accion={guardar} boton="Guardar" alGuardar={cerrar}>
      <div className={s.dos}>
        <label>Si pasa esta cantidad de días<input name="dias" type="number" inputMode="numeric" min={1} max={365} step={1} required defaultValue={r?.dias ?? 3} /></label>
        <label>En la etapa<select name="etapa" defaultValue={r?.etapa_id}>{etapas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
      </div>
      <label>Entonces<select name="accion" value={accion} onChange={(e) => setAccion(e.target.value as typeof accion)}><option value="tarea">Crear una tarea para el equipo</option><option value="mensaje">Mandarle un mensaje por WhatsApp</option></select></label>
      <label>{accion === "tarea" ? "Qué hay que hacer" : "Mensaje"}<textarea name="texto" required maxLength={1000} aria-describedby={accion === "mensaje" ? "ayuda-nombre" : undefined} defaultValue={r?.texto} placeholder={accion === "tarea" ? "Preguntar si pudo ver la propuesta" : "Hola {nombre}, ¿pudiste ver la propuesta?"} /></label>
      {accion === "mensaje" && <p id="ayuda-nombre" className="chico">Donde escribas {"{nombre}"} va el nombre de cada persona.</p>}
      {accion === "mensaje" && <label>Plantilla de WhatsApp (opcional)<input name="plantilla" maxLength={512} autoComplete="off" autoCapitalize="none" placeholder="recordatorio_propuesta" defaultValue={r?.plantilla ?? ""} />
        <span className="chico">El nombre de una plantilla aprobada por Meta. Si la persona no escribió en las últimas 24 horas, WhatsApp solo deja mandar plantillas.</span></label>}
      <label className="linea"><input type="checkbox" name="activo" value="si" defaultChecked={r?.activo ?? true} />Activa</label>
      <label className="linea"><input type="checkbox" name="atrasados" value="si" /><span>Incluir a los que hoy ya llevan más días<br /><span className="chico">Sin esto, vale para los que lleguen a esos días de acá en adelante.</span></span></label>
    </Formulario>
  );
}
