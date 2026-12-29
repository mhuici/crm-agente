import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { administra } from "@/lib/dominio/acciones";
import { verNegocio } from "@/lib/dominio/negocios";
import { cuantos, paraMandar, resumen, type Conteo, type Turnos } from "@/lib/dominio/resumen";
import { dia, plata } from "@/lib/fechas";
import { diaPedido, lunesDe, mayuscula, nombreDia, sumarDias } from "../agenda/dias";
import { Mandar } from "./Mandar";
import css from "./resumen.module.css";

export const metadata: Metadata = { title: "Resumen" };
const num = (n: number) => new Intl.NumberFormat("es-AR").format(n);

export default async function PaginaResumen({ params, searchParams }: PageProps<"/n/[negocio]/resumen">) {
  const [{ negocio }, q] = await Promise.all([params, searchParams]);
  const ahora = new Date();
  const { n, r, admin, hoy, lunes, primera } = await abrir(negocio, async (c) => {
    const n = await verNegocio(c), hoy = dia(ahora, n.zona), pedido = lunesDe(diaPedido(q.semana, hoy)), lunes = pedido > hoy ? lunesDe(hoy) : pedido;
    const [{ creado_en }] = await c.q<{ creado_en: Date }>("select creado_en from negocio where id = $1", [negocio]);
    return { n, hoy, lunes, primera: lunesDe(dia(creado_en, n.zona)), admin: administra(c.rol), r: await resumen(c, lunes, n.zona, ahora) };
  });
  const base = `/n/${negocio}`, domingo = sumarDias(lunes, 6), sinDiaSemana = (d: string) => nombreDia(d).replace(/^\S+ /, "");
  const titulo = `${lunes.slice(0, 7) === domingo.slice(0, 7) ? Number(lunes.slice(8)) : sinDiaSemana(lunes)} al ${sinDiaSemana(domingo)}${domingo.slice(0, 4) === hoy.slice(0, 4) || r.enCurso ? "" : ` de ${domingo.slice(0, 4)}`}`;
  const { nuevas, fuera, charlas, reservas, agenda, senas } = r.semana, antes = r.anterior;

  /** Un dato que no hay en esta semana: o todavía no empezó a haber, o empezó después. */
  const sinDato = (k: keyof Conteo, falta: React.ReactNode) => (r.desde[k] ? `Sin datos de esa semana: se cuenta desde el ${nombreDia(dia(r.desde[k], n.zona))}.` : falta);
  const ir = (ruta: string, texto: string) => admin && <Link href={`${base}/${ruta}`}>{texto}</Link>;
  const sinAgente = <>El agente todavía no le contestó a nadie. {ir("ajustes/agente", "Ver el agente")}</>;
  const comparar = (hoy: number | undefined | null, ayer: number | undefined | null, escribir = num) => {
    if (hoy == null || ayer == null) return null;
    const cual = r.enCurso ? "a esta altura de la semana anterior" : "la semana anterior", d = hoy - ayer;
    if (!ayer && hoy) return `${mayuscula(cual)}: ${escribir(0)}`;
    return d === 0 ? `Igual que ${cual}` : `${escribir(Math.abs(d))} ${d > 0 ? "más" : "menos"} que ${cual} (${escribir(ayer)})`;
  };
  const valen = (t: Turnos) => (t.plata === null || !t.n ? [] : [t.sinPrecio < t.n && `Valen ${plata(t.plata)}`, t.sinPrecio > 0 && (t.sinPrecio === 1 ? "Uno no tiene precio cargado" : `${num(t.sinPrecio)} no tienen precio cargado`)]);
  const precio = admin && "El valor es el precio que tenía el servicio al sacar el turno. No dice cuánto se cobró.";

  const datos: Dato[] = [
    { titulo: "Turnos que reservó el agente", valor: reservas && num(reservas.n), falta: sinDato("reservas", sinAgente), compara: comparar(reservas?.n, antes.reservas?.n),
      detalle: reservas ? [...valen(reservas), reservas.esperanSena > 0 && (reservas.esperanSena === 1 ? "Otro espera la seña" : `Otros ${num(reservas.esperanSena)} esperan la seña`), reservas.cancelados > 0 && (reservas.cancelados === 1 ? "Otro se canceló o no pagó la seña" : `Otros ${num(reservas.cancelados)} se cancelaron o no pagaron la seña`)] : [],
      que: <>Turnos que el agente sacó esta semana, solo, hablando con el cliente, y que siguen en pie. Pueden ser para más adelante. Los que después se cancelaron o no pagaron la seña van aparte. {precio}</> },
    { titulo: "Consultas contestadas con el negocio cerrado", valor: fuera === null ? null : num(fuera), compara: comparar(fuera, antes.fuera),
      falta: !r.tiene.horarios ? <>Falta cargar los horarios para saber cuándo está cerrado. {ir("ajustes/agenda", "Cargarlos")}</> : sinDato("fuera", sinAgente),
      que: <>Veces que el agente le contestó a alguien fuera del horario de atención. Si la persona manda varios mensajes seguidos, cuenta una sola. No cuenta cuando solo avisó que después contestaba alguien. El horario es el que está cargado hoy en la agenda, y los feriados y vacaciones cuentan como cerrado.</> },
    { titulo: "Personas nuevas que escribieron", valor: nuevas === null ? null : num(nuevas), compara: comparar(nuevas, antes.nuevas),
      falta: sinDato("nuevas", r.tiene.whatsapp ? "Todavía no escribió nadie." : <>Falta conectar WhatsApp. {ir("ajustes/whatsapp", "Conectarlo")}</>),
      que: <>Personas que esta semana escribieron por primera vez al WhatsApp del negocio. Si ya era cliente pero nunca había escrito a este número desde que está conectado, también cuenta.</> },
    { titulo: "Charlas que llevó solo el agente", valor: charlas && num(charlas.solas), falta: sinDato("charlas", sinAgente), compara: comparar(charlas?.solas, antes.charlas?.solas),
      detalle: charlas?.conAyuda ? [`En ${charlas.conAyuda === 1 ? "otra hizo" : `otras ${num(charlas.conAyuda)} hizo`} falta una persona`] : [],
      que: <>Charlas en las que esta semana contestó el agente, no pidió ayuda y no escribió nadie del equipo. No dice si el cliente quedó conforme: eso se ve leyendo la charla.</> },
    { titulo: "Turnos que vinieron", valor: agenda && num(agenda.vinieron.n), falta: sinDato("agenda", <>Todavía no hay turnos. <Link href={`${base}/agenda`}>Ir a la agenda</Link></>), compara: comparar(agenda?.vinieron.n, antes.agenda?.vinieron.n),
      detalle: agenda ? [...valen(agenda.vinieron), agenda.sinMarcar > 0 && <Link key="sin" href={`${base}/agenda?vista=semana&dia=${lunes}`}>{agenda.sinMarcar === 1 ? "Hay 1 que ya pasó y no dice si vino" : `Hay ${num(agenda.sinMarcar)} que ya pasaron y no dicen si vinieron`}</Link>] : [],
      que: <>Turnos de esta semana marcados como “Vino” en la agenda, los haya sacado quien los haya sacado. {precio}</> },
    { titulo: "Turnos a los que faltaron", valor: agenda && num(agenda.faltaron.n), falta: sinDato("agenda", <>Todavía no hay turnos. <Link href={`${base}/agenda`}>Ir a la agenda</Link></>), compara: comparar(agenda?.faltaron.n, antes.agenda?.faltaron.n),
      detalle: agenda ? valen(agenda.faltaron) : [], que: <>Turnos de esta semana marcados como “No vino” en la agenda. Los que cancelaron antes no cuentan. {precio}</> },
  ];
  if (admin) datos.push({ titulo: "Señas cobradas", valor: senas && plata(senas.plata), compara: comparar(senas?.plata, antes.senas?.plata, plata), detalle: senas?.n ? [cuantos(senas.n, "seña", "señas")] : [],
    falta: sinDato("senas", "Todavía no se cobran señas por acá. Se empieza a contar cuando conectes una cuenta para cobrarlas."),
    que: <>Señas que entraron esta semana, por el día en que se pagaron. Las que se devolvieron no cuentan.</> });

  const falta = [!r.tiene.whatsapp && ["ajustes/whatsapp", "Conectar WhatsApp"], !r.tiene.servicios && ["ajustes/agenda", "Cargar los servicios con sus precios"], !r.tiene.horarios && ["ajustes/agenda", "Cargar los horarios de atención"], !r.tiene.agente && ["ajustes/agente", "Prender el agente"]].filter((x) => x !== false);
  const nada = Object.values(r.desde).every((d) => !d), texto = admin && paraMandar(r, n.nombre, titulo);

  if (nada) return (
    <div className="pila">
      <h2>Resumen de la semana</h2>
      <p>Acá vas a ver cada semana qué hizo el agente y cómo viene la agenda. Todavía no pasó nada para contar.</p>
      {falta.length > 0 && <><p>{admin ? "Para que empiece a haber números, falta:" : "Quien administra el negocio todavía tiene que:"}</p><ul className={css.falta}>{falta.map(([ruta, t]) => <li key={t}>{ir(ruta, t) || t}</li>)}</ul></>}
    </div>
  );
  return (
    <div className="pila amplia">
      <div className="pila">
        <div className="fila">
          <h2>Semana del {titulo}</h2>
          <nav className={css.pasos} aria-label="Cambiar de semana">
            {lunes > primera && <Link className="boton" href={`${base}/resumen?semana=${sumarDias(lunes, -7)}`}>Anterior</Link>}
            {!r.enCurso && <Link className="boton" href={`${base}/resumen?semana=${sumarDias(lunes, 7)}`}>Siguiente</Link>}
          </nav>
        </div>
        {r.enCurso && <p className="chico">{mayuscula(nombreDia(hoy))}: la semana todavía no terminó.</p>}
        <p className={`zona fila ${css.ahora}`}>{r.esperando ? <><strong>{r.esperando === 1 ? "Ahora hay 1 charla esperando a una persona" : `Ahora hay ${num(r.esperando)} charlas esperando a una persona`}</strong><Link className="boton" href={`${base}/chats`}>Ver las charlas</Link></> : <span>Ahora nadie está esperando que le contesten.</span>}</p>
        {!r.tiene.whatsapp && r.desde.nuevas && <p className="zona error">WhatsApp está desconectado: no entra ningún mensaje. {ir("ajustes/whatsapp", "Volver a conectarlo")}</p>}
      </div>
      <div className="tarjetas">{datos.map((d) => <Tarjeta key={d.titulo} {...d} />)}</div>
      {texto && <section className={`pila ${css.mandar}`}><h2>Para mandar por WhatsApp</h2><p className="chico">No se manda solo: copialo y pegalo en el chat que quieras.</p><Mandar texto={texto} /></section>}
    </div>
  );
}

interface Dato { titulo: string; valor: string | null; falta: React.ReactNode; compara: string | null; detalle?: React.ReactNode[]; que: React.ReactNode }
const Tarjeta = ({ titulo, valor, falta, compara, detalle = [], que }: Dato) => (
  <section className={`tarjeta ${css.dato}`}>
    <h3>{titulo}</h3>
    {valor === null ? <p className="chico">{falta}</p> : <>
      <p className={css.valor}>{valor}</p>
      {detalle.filter(Boolean).map((x, i) => <p key={i}>{x}</p>)}
      {compara && <p className="chico">{compara}</p>}
    </>}
    <details><summary>Qué cuenta<span className={css.oculto}> {titulo}</span></summary><p>{que}</p></details>
  </section>
);
