import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { abrir } from "@/lib/acceso";
import { horarios, servicios } from "@/lib/dominio/agenda";
import { verNegocio } from "@/lib/dominio/negocios";
import { dudas, saberes } from "@/lib/dominio/saber";
import { fechaCorta } from "@/lib/fechas";
import { respuestasDelMes } from "@/lib/ia/atencion";
import { reparos, verExamen } from "@/lib/ia/examen";
import { Formulario } from "@/ui/Formulario";
import { guardarInfo, guardarTope, prender } from "./acciones";
import css from "./agente.module.css";
import { Aprendido } from "./Aprendido";
import { Dudas } from "./Dudas";
import { Examen } from "./Examen";
import { Probar } from "./Probar";

export const metadata: Metadata = { title: "Agente" };
/** El examen sigue corriendo después de contestar la acción, y para eso cuenta el tiempo de esta página. */
export const maxDuration = 300;
const numero = (n: number) => new Intl.NumberFormat("es-AR").format(n);

export default async function PaginaAgente({ params, searchParams }: PageProps<"/n/[negocio]/ajustes/agente">) {
  const { negocio } = await params, { pregunta } = await searchParams;
  const d = await abrir(negocio, async (c) => c.rol === "equipo" ? null : {
    n: await verNegocio(c), servicios: await servicios(c), horarios: (await horarios(c)).length, usadas: await respuestasDelMes(c),
    dudas: await dudas(c), saberes: await saberes(c), examen: await verExamen(c),
    canales: (await c.q<{ n: number }>("select count(*) as n from canal where activo"))[0].n,
  });
  if (!d) notFound();
  const { n, usadas } = d, hayClave = !!process.env.ANTHROPIC_API_KEY, base = `/n/${negocio}/ajustes`;
  const sinPrecio = d.servicios.filter((s) => s.precio === null).length, agotado = usadas >= n.tope_respuestas, reparo = reparos(d.examen);

  const falta: [string, React.ReactNode][] = [];
  if (!hayClave) falta.push(["ia", <><strong>Conectar la IA.</strong> Sin la clave de Claude el agente no puede contestar ni probarse. La carga quien instaló el CRM.</>]);
  if (!n.info) falta.push(["info", <><strong>Escribir la información del negocio.</strong> Sin eso, casi todo lo pasa a una persona.</>]);
  if (!d.servicios.length) falta.push(["servicios", <><strong>Cargar los servicios y sus precios</strong> en <Link href={`${base}/agenda`}>Servicios y horarios</Link>.</>]);
  else if (sinPrecio) falta.push(["precios", <><strong>{sinPrecio === 1 ? "Hay un servicio sin precio." : `Hay ${sinPrecio} servicios sin precio.`}</strong> Si preguntan cuánto sale, lo pasa a una persona. Se carga en <Link href={`${base}/agenda`}>Servicios y horarios</Link>.</>]);
  if (!d.horarios) falta.push(["horarios", <><strong>Cargar los horarios</strong> en <Link href={`${base}/agenda`}>Servicios y horarios</Link>. Sin eso no puede dar turnos.</>]);
  if (!d.canales) falta.push(["whatsapp", <><strong>Conectar un número</strong> en <Link href={`${base}/whatsapp`}>WhatsApp</Link>. Mientras tanto podés probarlo acá.</>]);

  return (
    <div className="pila amplia">
      <section className={`zona pila ${css.estado}`}>
        <h2>{n.agente_activo ? "El agente está prendido" : "El agente está apagado"}</h2>
        <p>{n.agente_activo
          ? "Les contesta a tus clientes sin que hagas nada: pasa los precios y horarios que cargaste, y toma turnos. Si no sabe algo, frena y te avisa."
          : "Los mensajes de tus clientes los contesta tu equipo. Probalo más abajo y prendelo cuando te guste cómo contesta."}</p>
        {n.agente_activo && !hayClave && <p className="error">Está prendido, pero falta conectar la IA: todas las charlas le quedan al equipo.</p>}
        {n.agente_activo && agotado && <p className="error">Llegó al tope de este mes y dejó de contestar. Subilo más abajo o esperá al mes que viene.</p>}
        {n.agente_activo && reparo.length > 0 && !d.examen.enCurso && <p>{reparo.join(" ")} <a href="#examen">Ir al examen</a></p>}
        <Formulario key={`${n.agente_activo} ${reparo.join()}`} accion={prender.bind(null, negocio, !n.agente_activo)} boton={n.agente_activo ? "Apagarlo" : "Prenderlo"}>
          {!n.agente_activo && reparo.length > 0 && hayClave && <div className={css.reparos}>
            <p><strong>{d.examen.enCurso ? "Está haciendo el examen: esperá a ver cómo le va." : "Antes de prenderlo, fijate:"}</strong></p>
            {!d.examen.enCurso && <ul>{reparo.map((x) => <li key={x}>{x}</li>)}</ul>}
            <p><a href="#examen">Ir al examen</a></p>
            <label className="linea"><input type="checkbox" name="entiendo" value="si" />Entiendo y quiero prenderlo igual</label>
          </div>}
        </Formulario>
      </section>

      {falta.length > 0 && <section className="pila"><h2>Para que conteste bien, falta</h2><ul className={css.falta}>{falta.map(([k, t]) => <li key={k}>{t}</li>)}</ul></section>}

      <Dudas negocio={negocio} dudas={d.dudas.map((x) => ({ ...x, cuando: fechaCorta(x.ultima, n.zona) }))} />
      <Aprendido negocio={negocio} saberes={d.saberes} pregunta={typeof pregunta === "string" ? pregunta.slice(0, 300) : ""} />

      <div className="columnas">
        <div className="pila amplia">
          <section className={`pila ${css.ancla}`} id="informacion"><h2>Lo que sabe del negocio</h2>
            <p>Escribilo como se lo contarías a alguien que empieza a atender hoy. Lo que no esté acá no lo inventa: lo pasa a una persona.</p>
            <details className={css.guia}><summary>Qué conviene escribir</summary>
              <ul>
                <li>Dónde están y cómo llegar, o hasta dónde van.</li>
                <li>Qué días atienden, y los feriados o vacaciones que vienen.</li>
                <li>Cómo se paga. Si hay seña, cuotas o descuentos, con qué condición.</li>
                <li>Qué pasa si alguien cancela, cambia o falta.</li>
                <li>Las preguntas que más les hacen, con la respuesta.</li>
                <li>Lo que no hacen, para que no lo ofrezca.</li>
              </ul>
              <p>Los precios de cada servicio van en <Link href={`${base}/agenda`}>Servicios y horarios</Link>. No escribas nada que un cliente no pueda leer: costos, claves o datos de otras personas.</p>
            </details>
            <Formulario accion={guardarInfo.bind(null, negocio)} boton="Guardar" listo="Guardado. El agente ya lo usa." cuidar>
              <label>Información del negocio<textarea name="info" className={css.info} maxLength={8000} defaultValue={n.info} placeholder={"Estamos en Av. Siempreviva 742, timbre 2.\nAtendemos de lunes a viernes de 10 a 19.\nPagando en efectivo hay 10% de descuento.\nPara cancelar, avisar un día antes."} /></label>
            </Formulario>
          </section>
          <section className="pila"><h2>Tope de respuestas por mes</h2>
            <p>Este mes contestó <strong>{numero(usadas)}</strong> de {numero(n.tope_respuestas)}.</p>
            <progress className={css.uso} data-lleno={agotado || undefined} max={Math.max(n.tope_respuestas, 1)} value={Math.min(usadas, Math.max(n.tope_respuestas, 1))} aria-label="Respuestas usadas este mes" />
            <Formulario accion={guardarTope.bind(null, negocio)} boton="Guardar tope" listo="Guardado">
              <label>Hasta cuántas respuestas por mes<input name="tope" type="number" inputMode="numeric" min={0} max={999999} step={1} required defaultValue={n.tope_respuestas} /><span className="chico">Sirve para que el gasto no se te vaya. Al llegar deja de contestar, y las charlas quedan para tu equipo hasta el mes siguiente.</span></label>
            </Formulario>
          </section>
        </div>
        <section className="pila"><h2>{n.agente_activo ? "Probalo" : "Probalo antes de prenderlo"}</h2>
          <p>Escribile como si fueras un cliente. Usa la información que ya guardaste y los horarios de verdad, pero no guarda contactos ni turnos.</p>
          {hayClave ? <Probar negocio={negocio} /> : <p className="zona">Para probarlo falta conectar la IA: cargar la clave de Claude donde está instalado el CRM.</p>}
        </section>
      </div>

      <Examen negocio={negocio} zona={n.zona} e={d.examen} hayClave={hayClave} />
    </div>
  );
}
