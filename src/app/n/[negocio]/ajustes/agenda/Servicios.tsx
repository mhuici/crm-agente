"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { Recurso, Servicio } from "@/lib/dominio/agenda";
import { Formulario } from "@/ui/Formulario";
import { guardarServicioAccion } from "./acciones";
import { Dicho } from "./Dicho";
import { Pausar } from "./Pausar";
import css from "./ajustes.module.css";

type ServicioV = Omit<Servicio, "precio" | "sena"> & { precio: string; sena: string; resumen: string };

export function Servicios({ negocio, cobra, servicios, recursos }: { negocio: string; cobra: boolean; servicios: ServicioV[]; recursos: Recurso[] }) {
  const [abierto, setAbierto] = useState<string | null>(null), [dicho, setDicho] = useState("");
  const botones = useRef<Record<string, HTMLButtonElement | null>>({});
  const abrir = (id: string) => { setAbierto(abierto === id ? null : id); setDicho(""); };
  // Sin esto el formulario desaparece, la pantalla salta a lo que sigue y no se sabe si quedó.
  const guardado = (id: string) => { setAbierto(null); setDicho(id); botones.current[id]?.focus(); };
  const boton = (id: string, texto: string, nombre = "") => <button type="button" ref={(b) => { botones.current[id] = b; }} aria-expanded={abierto === id} onClick={() => abrir(id)}>{abierto === id ? "Cerrar" : texto}<span className={css.lector}> {nombre}</span></button>;
  const nombres = (ids: string[]) => recursos.filter((r) => ids.includes(r.id)).map((r) => r.nombre).join(", ");
  const campos = (s?: ServicioV) => (
    <Formulario accion={guardarServicioAccion.bind(null, negocio, s?.id)} boton={s ? "Guardar" : "Agregar servicio"} alGuardar={() => guardado(s?.id ?? "nuevo")}>
      <label>Nombre<input name="nombre" required maxLength={80} defaultValue={s?.nombre} placeholder="Limpieza facial" /></label>
      <div className={css.par}>
        <label>Minutos que dura<input name="duracion" type="number" inputMode="numeric" required min={5} max={1440} step={1} defaultValue={s?.duracion_min ?? 60} /></label>
        <label>Precio en pesos<input name="precio" inputMode="decimal" maxLength={20} defaultValue={s?.precio} placeholder="38.000" /></label>
      </div>
      <label>Seña en pesos<input name="sena" inputMode="decimal" maxLength={20} defaultValue={s?.sena} placeholder="Sin seña" />
        <span className="chico">Opcional. El turno se confirma cuando el cliente la paga.{cobra ? "" : <> Para que el agente la pida, conectá Mercado Pago en <Link href={`/n/${negocio}/ajustes/cobros`}>Cobros</Link>.</>}</span></label>
      <label>Detalle<textarea name="detalle" maxLength={1000} defaultValue={s?.detalle} placeholder="Qué incluye, cómo hay que venir. El agente lo usa para contestar." /></label>
      {recursos.length > 1 && <fieldset className={css.opciones}><legend>Quién lo hace</legend>
        {recursos.map((r) => <label key={r.id} className="linea"><input type="checkbox" name="recursos" value={r.id} defaultChecked={s?.recursos.includes(r.id)} />{r.nombre}{r.activo ? "" : " (en pausa)"}</label>)}
        <p className="chico" style={{ gridColumn: "1/-1" }}>Si no marcás a nadie, lo hace cualquiera.</p>
      </fieldset>}
    </Formulario>
  );
  return (
    <div>
      {!servicios.length && <p className="vacio">Todavía no hay servicios. Agregá el primero para poder sacar turnos.</p>}
      {servicios.map((s) => (
        <article key={s.id} className={`${css.ficha} ${s.activo ? "" : css.pausado}`}>
          <div className="fila">
            <div><h3>{s.nombre}{s.activo ? "" : " (en pausa)"}</h3><p className="chico">{s.resumen}{s.recursos.length ? ` · ${nombres(s.recursos)}` : ""}</p></div>
            <span className="fila" style={{ justifyContent: "start" }}>{boton(s.id, "Editar", s.nombre)}
              <Pausar negocio={negocio} que="servicio" id={s.id} nombre={s.nombre} activo={s.activo} /><Dicho>{dicho === s.id && "Listo, quedó guardado."}</Dicho></span>
          </div>
          {abierto === s.id && campos(s)}
        </article>
      ))}
      <div className={css.ficha} style={{ border: 0 }}>
        <div className="fila" style={{ justifyContent: "start" }}>{abierto === "nuevo" && <h3>Servicio nuevo</h3>}{boton("nuevo", "Agregar un servicio")}<Dicho>{dicho === "nuevo" && "Listo, quedó en la lista."}</Dicho></div>
        {abierto === "nuevo" && campos()}
      </div>
    </div>
  );
}
