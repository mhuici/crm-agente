"use client";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { Saber } from "@/lib/dominio/saber";
import { Dialogo } from "@/ui/Dialogo";
import { Formulario } from "@/ui/Formulario";
import { ensenar, olvidar, usarSaber } from "./acciones";
import css from "./agente.module.css";
import { Boton } from "./Boton";

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const DE_ENTRADA = 6;

function Campos({ de }: { de?: { pregunta: string; respuesta: string } }) {
  return <>
    <label>Si preguntan<input name="pregunta" defaultValue={de?.pregunta} maxLength={300} required placeholder="¿Tienen estacionamiento?" /></label>
    <label>Contesta<textarea name="respuesta" defaultValue={de?.respuesta} maxLength={1000} required placeholder="Sí, a media cuadra. La primera hora es sin cargo." /></label>
  </>;
}

/** Las respuestas que ya le enseñaron. `pregunta`: viene del examen, para escribirle la respuesta. */
export function Aprendido({ negocio, saberes, pregunta }: { negocio: string; saberes: Saber[]; pregunta: string }) {
  const [busca, setBusca] = useState(""), [todas, setTodas] = useState(false), [abierto, setAbierto] = useState<{ que: "cambiar" | "borrar"; id: string } | null>(null);
  const router = useRouter(), ruta = usePathname();
  const palabras = plano(busca).split(/\s+/).filter(Boolean), hallados = saberes.filter((s) => { const t = plano(`${s.pregunta} ${s.respuesta}`); return palabras.every((p) => t.includes(p)); });
  const elegido = saberes.find((s) => s.id === abierto?.id), cerrar = () => setAbierto(null);
  return (
    <section className={`pila ${css.ancla}`} id="aprendido">
      <h2>Lo que ya aprendió{saberes.length > 0 && ` (${saberes.length})`}</h2>
      <details className={`${css.guia} ${css.ancla}`} id="agregar" key={pregunta} open={!!pregunta || undefined}><summary>Enseñarle algo más</summary>
        <div className={css.adentro}><Formulario boton="Enseñárselo" listo="Listo: ya lo sabe." limpiar accion={ensenar.bind(null, negocio, {})} alGuardar={() => { if (pregunta) router.replace(ruta, { scroll: false }); }}>
          <Campos de={pregunta ? { pregunta, respuesta: "" } : undefined} />
        </Formulario></div>
      </details>
      {!saberes.length && <p className="chico">Todavía nada. Las respuestas que le enseñes quedan acá, para cambiarlas cuando haga falta.</p>}
      {saberes.length > DE_ENTRADA && <label>Buscar en lo que aprendió<input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" /></label>}
      {saberes.length > 0 && <ul className={`${css.dudas} ${css.aprendidas}`}>
        {(todas || busca ? hallados : hallados.slice(0, DE_ENTRADA)).map((s) => (
          <li key={s.id} className="tarjeta" data-pausado={!s.activo || undefined}>
            <h3>{s.pregunta}</h3>
            <p className={css.respuesta}>{s.respuesta}</p>
            {!s.activo && <p className="chico"><strong>En pausa:</strong> el agente no la usa.</p>}
            <div className={css.botones}>
              <button type="button" onClick={() => setAbierto({ que: "cambiar", id: s.id })}>Cambiar</button>
              <Boton className="texto" accion={() => usarSaber(negocio, s.id, !s.activo)}>{s.activo ? "Pausar" : "Volver a usar"}</Boton>
              <button type="button" className="texto peligro" onClick={() => setAbierto({ que: "borrar", id: s.id })}>Borrar</button>
            </div>
          </li>
        ))}
      </ul>}
      <p role="status" className="chico" hidden={!busca}>{busca && (hallados.length ? `${hallados.length} de ${saberes.length}` : "No hay nada con esas palabras.")}</p>
      {!todas && !busca && saberes.length > DE_ENTRADA && <button type="button" className={css.solo} onClick={() => setTodas(true)}>Ver las {saberes.length}</button>}
      <Dialogo abierto={!!elegido} alCerrar={cerrar} titulo={abierto?.que === "borrar" ? "Borrar esta respuesta" : "Cambiar la respuesta"}>
        {elegido && (abierto?.que === "borrar"
          ? <div className="pila"><p>Si preguntan «{elegido.pregunta}», el agente ya no va a saber qué decir y va a frenar. Si es por un tiempo, mejor pausala.</p>
              <div className={css.botones}><Boton className="peligro" accion={() => olvidar(negocio, elegido.id)} alHacer={cerrar}>Borrarla</Boton></div></div>
          : <Formulario boton="Guardar" accion={async (f) => { const r = await ensenar(negocio, { id: elegido.id }, f); if (r.ok) cerrar(); return r; }}><Campos de={elegido} /></Formulario>)}
      </Dialogo>
    </section>
  );
}
