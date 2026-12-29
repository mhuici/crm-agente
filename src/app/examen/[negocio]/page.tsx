import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { abrir } from "@/lib/acceso";
import { administra } from "@/lib/dominio/acciones";
import { verNegocio } from "@/lib/dominio/negocios";
import { fechaLarga } from "@/lib/fechas";
import { verExamen } from "@/lib/ia/examen";
import { puntaje, Resultado } from "../../n/[negocio]/ajustes/agente/Resultado";
import { Imprimir } from "./Imprimir";
import css from "./examen.module.css";

export const metadata: Metadata = { title: "Examen del agente" };

/** El último examen sin nada para tocar, para mostrárselo a quien es dueño del negocio. */
export default async function VistaExamen({ params }: PageProps<"/examen/[negocio]">) {
  const { negocio } = await params;
  const d = await abrir(negocio, async (c) => (administra(c.rol) ? { n: await verNegocio(c), x: (await verExamen(c)).ultimo } : null));
  if (!d) notFound();
  const { n, x } = d, volver = <Link className="boton" href={`/n/${negocio}/ajustes/agente#examen`}>Volver al CRM</Link>;
  if (!x) return <main className={`ancho ${css.hoja}`}><h1>{n.nombre}</h1><p>El agente todavía no hizo el examen.</p><p>{volver}</p></main>;
  const partes = [["Sobre el negocio", x.casos.filter((k) => k.grupo === "negocio")], ["Situaciones difíciles", x.casos.filter((k) => k.grupo === "trampa")]] as const;
  return (
    <main className={`ancho ${css.hoja}`}>
      <div className={`fila ${css.barra}`}>{volver}<Imprimir /></div>
      <header className="pila">
        <p className="chico">Examen del agente · {fechaLarga(x.creado_en, n.zona)}</p>
        <h1>{n.nombre}</h1>
        <p className={css.puntaje}>{puntaje(x)}</p>
        <p>Le hicimos {x.total} preguntas como si fuera un cliente. En las que no puede contestar solo, lo correcto es que frene y le avise al equipo.</p>
        {x.viejo && <p className="error">Después de este examen se cambiaron cosas: puede que hoy conteste distinto.</p>}
        {x.sinProbar > 0 && <p>{x.sinProbar === 1 ? "Una pregunta quedó sin probar" : `${x.sinProbar} preguntas quedaron sin probar`} porque la IA no contestó a tiempo.</p>}
      </header>
      {partes.map(([titulo, casos]) => casos.length > 0 && <section key={titulo} className="pila"><h2>{titulo}</h2><ul className={css.casos}>{casos.map((k) => <Resultado key={k.clave} caso={k} />)}</ul></section>)}
    </main>
  );
}
