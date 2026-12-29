"use client";
import Link from "next/link";
import { useState } from "react";
import type { Recurso, Turno } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { moverTurno, type Guardado } from "./acciones";
import { CopiarEnlace } from "./CopiarEnlace";
import { ElegirHorario } from "./ElegirHorario";
import { comoEsta } from "./Grilla";
import type { TurnoV } from "./vista";
import css from "./agenda.module.css";

const ORIGEN = { persona: null, interno: "Lo cargó el agente a pedido del equipo.", atencion: "Lo reservó el agente que atiende a los clientes." };

export function VerTurno({ negocio, turno: t, hoy, recursos, ocupado, alMarcar, alCobrar, alGuardar }: {
  negocio: string; turno: TurnoV; hoy: string; recursos: Recurso[]; ocupado: boolean; alMarcar: (e: Turno["estado"]) => void; alCobrar: () => void; alGuardar: (g: Guardado) => void;
}) {
  const [mover, setMover] = useState(false);
  const [recursoId, setRecursoId] = useState(recursos.some((r) => r.id === t.recursoId) ? t.recursoId : "");
  const [vuelta, setVuelta] = useState(0);
  const [cancelar, setCancelar] = useState(false);
  const s = t.sena, pagada = s?.estado === "pagado";
  const boton = (e: Turno["estado"], texto: string, clase = "") => <button type="button" className={clase} disabled={ocupado} onClick={() => alMarcar(e)}>{texto}</button>;
  return (
    <div className="pila">
      <p>{t.cuando}<br />{t.titulo}, con {t.recurso}{t.telefono && <><br /><a className={css.tel} href={`tel:${t.telefono.replace(/[^+\d]/g, "")}`}>{t.telefono}</a></>}</p>
      <p className="chico">{comoEsta(t)}. {ORIGEN[t.origen]}</p>
      {s && <Sena sena={s} cancelado={t.estado === "cancelado"} />}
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
      ) : cancelar ? (
        <div className="pila zona">
          <p>La seña de {s!.monto} ya está cobrada. Cancelar el turno no la devuelve: si corresponde, {s!.aMano ? "devolvésela vos" : "devolvésela desde Mercado Pago"}.</p>
          <div className="fila" style={{ justifyContent: "start" }}>{boton("cancelado", "Cancelar el turno igual", "peligro")}<button type="button" onClick={() => setCancelar(false)}>Dejarlo como estaba</button></div>
        </div>
      ) : (
        <div className="fila" style={{ justifyContent: "start" }}>
          {t.estado === "reservado" ? <>
            {/* Recién se sabe si vino cuando llega el día. */}
            {t.dia <= hoy && <>{boton("cumplido", "Vino", "primario")}{boton("ausente", "No vino")}</>}
            <button type="button" onClick={() => setMover(true)}>Reprogramar</button>
            {pagada ? <button type="button" className="peligro" disabled={ocupado} onClick={() => setCancelar(true)}>Cancelar turno</button> : boton("cancelado", "Cancelar turno", "peligro")}
          </> : t.estado === "retenido" ? <>
            {s?.enlace && s.espera === "guardado" && <CopiarEnlace enlace={s.enlace} />}
            {s && <button type="button" className="primario" disabled={ocupado} onClick={alCobrar}>Cobrada a mano</button>}
            {s?.espera !== "vencio" && <button type="button" onClick={() => setMover(true)}>Reprogramar</button>}
            {boton("reservado", "Confirmar sin seña")}
            {boton("cancelado", "Soltar el lugar", "peligro")}
          </> : boton("reservado", "Volver a reservado")}
        </div>
      )}
    </div>
  );
}

const ESPERA = { guardado: "Todavía no la pagó. Cuando entre la plata, el turno se confirma solo.", vencio: "No pagó a tiempo: el lugar ya se puede ofrecer a otra persona. En unos minutos se suelta solo, salvo que el pago haya entrado.", revisar: "El turno no se confirmó solo. Fijate en Mercado Pago y decidí vos." };
/** Cómo viene la seña, y qué hacer si algo no cierra. */
function Sena({ sena: s, cancelado }: { sena: NonNullable<TurnoV["sena"]>; cancelado: boolean }) {
  if (!s.espera && !s.revisar && s.estado !== "pagado" && s.estado !== "devuelto") return cancelado ? null : <p className="chico">Se reservó sin cobrar la seña de {s.monto}.</p>;
  return (
    <div className="zona">
      <p><strong>Seña de {s.monto}{s.estado === "pagado" ? `, paga ${s.aMano ? "(cobrada a mano)" : "por Mercado Pago"}` : s.estado === "devuelto" ? ", devuelta" : ""}</strong></p>
      {s.revisar && <p className="error">{s.revisar}</p>}
      {s.espera ? <p>{ESPERA[s.espera]}</p> : cancelado && s.estado === "pagado" && <p>El turno está cancelado y la seña sigue cobrada. {s.aMano ? "Si corresponde, devolvésela." : "Si corresponde, devolvésela desde Mercado Pago."}</p>}
    </div>
  );
}
