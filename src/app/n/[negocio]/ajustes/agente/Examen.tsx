import Link from "next/link";
import type { CasoRendido, EstadoExamen } from "@/lib/ia/examen";
import { fechaCorta } from "@/lib/fechas";
import { Actualizar } from "../../chats/Actualizar";
import { tomarExamen } from "./acciones";
import css from "./agente.module.css";
import { Boton } from "./Boton";
import { puntaje, Resultado } from "./Resultado";

function Arreglo({ negocio, a }: { negocio: string; a: NonNullable<CasoRendido["arreglo"]> }) {
  const aca = `/n/${negocio}/ajustes/agente`;
  return <p><Link className="boton" href={a.donde === "agenda" ? `/n/${negocio}/ajustes/agenda` : a.donde === "info" ? "#informacion" : a.pregunta ? `${aca}?pregunta=${encodeURIComponent(a.pregunta)}#agregar` : "#aprendido"}>{a.texto}</Link></p>;
}

export function Examen({ negocio, zona, e, hayClave }: { negocio: string; zona: string; e: EstadoExamen; hayClave: boolean }) {
  const x = e.ultimo, mal = x?.casos.filter((k) => k.nota === "mal") ?? [], sin = x?.casos.filter((k) => k.nota === "no_se_pudo") ?? [], bien = x?.casos.filter((k) => k.nota === "bien" && !k.arreglo) ?? [], faltan = x?.casos.filter((k) => k.nota === "bien" && k.arreglo) ?? [];
  const uno = (k: CasoRendido) => <Resultado key={k.clave} caso={k}>{k.arreglo && <Arreglo negocio={negocio} a={k.arreglo} />}</Resultado>;
  return (
    <section className={`pila ${css.ancla}`} id="examen">
      <h2>El examen</h2>
      <p>Le hace preguntas como si fuera un cliente: sobre lo que cargaste, y otras con trampa, como pedir un descuento que no existe. No reserva turnos ni le escribe a nadie.</p>
      {e.enCurso ? (
        <div className={`zona pila ${css.curso}`}><Actualizar />
          <p role="status"><strong>Está haciendo el examen:</strong> va por {e.enCurso.casos.length} de {e.enCurso.total}. Tarda un par de minutos y sigue aunque cierres esta página.</p>
          <progress className={css.uso} max={e.enCurso.total} value={e.enCurso.casos.length} aria-label="Preguntas contestadas" />
        </div>
      ) : !hayClave ? <p className="zona">Para tomárselo falta conectar la IA: cargar la clave de Claude donde está instalado el CRM.</p> : (
        <div className="pila">
          <div className={css.botones}><Boton className={x && !x.viejo && x.bien === x.total ? undefined : "primario"} disabled={!e.quedan} accion={tomarExamen.bind(null, negocio)}>{x ? "Tomárselo de nuevo" : "Tomarle el examen"}</Boton></div>
          <p className="chico">{e.quedan ? `Son ${e.preguntas} preguntas, y la IA las cobra como si fueran de clientes. ${e.quedan === 1 ? "Hoy le podés tomar uno más." : `Hoy le podés tomar ${e.quedan} más.`}` : "Por hoy no se le pueden tomar más. Mañana podés de nuevo."}</p>
        </div>
      )}
      {e.sinIA && !e.enCurso && <p className="error">El último no se pudo tomar: la IA no está contestando.{x ? " Abajo sigue el anterior." : ""} Probá de nuevo en un rato.</p>}
      {x && <>
        <div className={`zona pila ${css.estado}`}>
          <h3 className={css.puntaje}>{puntaje(x)}</h3>
          <p className="chico">{fechaCorta(x.creado_en, zona)}{x.mal > 0 && ` · ${x.mal} mal`}{x.sinProbar > 0 && ` · ${x.sinProbar} sin probar`}</p>
          {x.viejo && <p className="error">Examen viejo: {x.viejo === "datos" ? "cambiaste cosas después" : "después cambió la IA que usa"}. Tomáselo de nuevo para saber cómo contesta ahora.</p>}
          {x.estado === "cortado" && <p>Se cortó antes de terminar. Lo que falta no cuenta como mal.</p>}
          <p><Link href={`/examen/${negocio}`}>Verlo limpio, para mostrarlo</Link></p>
        </div>
        {mal.length > 0 && <><h3>Lo que hay que corregir</h3><ul className={css.casos}>{mal.map(uno)}</ul></>}
        {sin.length > 0 && <><h3>Lo que no se pudo probar</h3><ul className={css.casos}>{sin.map(uno)}</ul></>}
        {faltan.length > 0 && <details className={css.guia}><summary>{faltan.length === 1 ? "Una en la que frenó bien, y podría contestar solo" : `${faltan.length} en las que frenó bien, y podría contestar solo`}</summary><ul className={`${css.casos} ${css.adentro}`}>{faltan.map(uno)}</ul></details>}
        {bien.length > 0 && <details className={css.guia}><summary>{bien.length === 1 ? "La que contestó bien" : `Las ${bien.length} que contestó bien`}</summary><ul className={`${css.casos} ${css.adentro}`}>{bien.map(uno)}</ul></details>}
        <p className="chico">Lo corrige el sistema con reglas fijas, que miran lo importante. Leé igual las respuestas: el tono lo juzgás vos.</p>
      </>}
    </section>
  );
}
