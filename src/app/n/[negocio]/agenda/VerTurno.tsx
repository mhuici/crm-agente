"use client";
import Link from "next/link";
import { useState } from "react";
import type { Recurso, Turno } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { moverTurno, type Guardado } from "./acciones";
import { ElegirHorario } from "./ElegirHorario";
import { ESTADOS } from "./Grilla";
import type { TurnoV } from "./vista";
import css from "./agenda.module.css";

const ORIGEN = { persona: null, interno: "Lo cargó el agente a pedido del equipo.", atencion: "Lo reservó el agente que atiende a los clientes." };

export function VerTurno({ negocio, turno: t, hoy, recursos, ocupado, alMarcar, alGuardar }: {
  negocio: string; turno: TurnoV; hoy: string; recursos: Recurso[]; ocupado: boolean; alMarcar: (e: Turno["estado"]) => void; alGuardar: (g: Guardado) => void;
}) {
  const [mover, setMover] = useState(false);
  const [recursoId, setRecursoId] = useState(recursos.some((r) => r.id === t.recursoId) ? t.recursoId : "");
  const [vuelta, setVuelta] = useState(0);
  const boton = (e: Turno["estado"], texto: string, clase = "") => <button type="button" className={clase} disabled={ocupado} onClick={() => alMarcar(e)}>{texto}</button>;
  return (
    <div className="pila">
      <p>{t.cuando}<br />{t.titulo}, con {t.recurso}{t.telefono && <><br /><a className={css.tel} href={`tel:${t.telefono.replace(/[^+\d]/g, "")}`}>{t.telefono}</a></>}</p>
      <p className="chico">{ESTADOS[t.estado]}. {ORIGEN[t.origen]}</p>
      <p className="fila" style={{ justifyContent: "start" }}><Link href={`/n/${negocio}/contactos/${t.contactoId}`}>Ver la ficha</Link><Link href={`/n/${negocio}/chats?contacto=${t.contactoId}`}>Abrir el chat</Link></p>
      {mover ? (
        <Formulario boton="Guardar el cambio" accion={async (d) => {
          const r = await moverTurno(negocio, t.id, d);
          if (r.ok) alGuardar(r.valor); else setVuelta(vuelta + 1);
          return r;
        }}>
          {(recursos.length > 1 || recursoId !== t.recursoId) && <label>Con quién<select name="recurso" required value={recursoId} onChange={(e) => setRecursoId(e.target.value)}>{!recursoId && <option value="">Elegí a alguien</option>}{recursos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>}
          <ElegirHorario negocio={negocio} servicioId={t.servicioId} recursoId={recursoId} diaInicial={t.dia < hoy ? hoy : t.dia} horaInicial={t.hora} excepto={t.id} vuelta={vuelta} />
          <div><button type="button" className="texto" onClick={() => setMover(false)}>Dejarlo como estaba</button></div>
        </Formulario>
      ) : (
        <div className="fila" style={{ justifyContent: "start" }}>
          {t.estado === "reservado" ? <>
            {/* Recién se sabe si vino cuando llega el día. */}
            {t.dia <= hoy && <>{boton("cumplido", "Vino", "primario")}{boton("ausente", "No vino")}</>}
            <button type="button" onClick={() => setMover(true)}>Reprogramar</button>
            {boton("cancelado", "Cancelar turno", "peligro")}
          </> : boton("reservado", "Volver a reservado")}
        </div>
      )}
    </div>
  );
}
