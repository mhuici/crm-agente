import Link from "next/link";
import { exigirPersona } from "@/lib/acceso";
import { esImplementador, misNegocios, type NegocioEnLista } from "@/lib/dominio/negocios";
import { avisoDeLaTarea, avisos, hace, saludDe, ultimaCorrida, usoDelMes, type Aviso, type Salud } from "@/lib/dominio/salud";
import { plata } from "@/lib/fechas";
import { escribirCosto } from "@/lib/ia/costos";
import { Salir } from "@/ui/Acceso";
import css from "./portada.module.css";

export default async function Inicio() {
  const p = await exigirPersona();
  const [ns, implementa] = await Promise.all([misNegocios(p.id), esImplementador(p.id)]);
  const total = ns.reduce((s, n) => s + (n.abono ?? 0), 0);
  return (
    <>
      <header className="franja"><div className="ancho"><div className="fila"><h1>Tus negocios</h1><span className="fila">{ns.length > 0 && <Link href="/avisos">Avisos</Link>}<Salir /></span></div>{total > 0 && <p>Cobrás {plata(total)} por mes en abonos.</p>}</div></header>
      <main className="ancho pila amplia">
        {!ns.length ? <p className="vacio">{implementa ? "Todavía no hay negocios. Creá el primero: puede ser el tuyo." : "Tu cuenta todavía no está en ningún negocio. Pedile el enlace de invitación a quien te lo está armando."}</p>
          : ns.some((n) => n.rol === "implementador") ? <Implementa usuario={p.id} ns={ns} /> : <div className="tarjetas">{ns.map((n) => <Simple key={n.id} n={n} />)}</div>}
        {implementa && <div><Link className="boton primario" href="/nuevo">Nuevo negocio</Link></div>}
      </main>
    </>
  );
}

const Simple = ({ n }: { n: NegocioEnLista }) => (
  <Link href={`/n/${n.id}`} className="zona pila" style={{ color: "inherit", textDecoration: "none" }}>
    <h2>{n.nombre}</h2><p className="chico">{n.rubro || "Sin rubro"}</p>
  </Link>
);

/** Los que necesitan algo van arriba; los que solo miran un negocio ajeno lo ven como siempre. */
async function Implementa({ usuario, ns }: { usuario: string; ns: NegocioEnLista[] }) {
  const [salud, uso, corrida] = await Promise.all([saludDe(usuario), usoDelMes(usuario), ultimaCorrida(usuario)]);
  const ahora = new Date(), de = new Map(salud.map((s) => [s.negocio_id, s])), tarea = avisoDeLaTarea(corrida, ahora);
  const xs = ns.map((n) => { const s = de.get(n.id); return { n, s, avisos: s ? avisos(s, ahora) : [], ia: escribirCosto(uso.filter((u) => u.negocio_id === n.id)) }; });
  const mal = xs.filter((x) => x.avisos.length).sort((a, b) => Number(b.avisos[0].urgente) - Number(a.avisos[0].urgente)), bien = xs.filter((x) => !x.avisos.length);
  return (
    <>
      <p className={`fila ${css.ia}`}><span>IA de este mes: <strong>{escribirCosto(uso)}</strong> <span className="chico">estimado</span></span><Link href="/salud">Ver el detalle</Link></p>
      <section className="pila"><h2>{mal.length || tarea ? "Necesitan algo" : "Todo en orden"}</h2>
        {tarea && <div className={`tarjeta ${css.mal}`} data-urgente={tarea.urgente || undefined}><h3>Todos los negocios</h3><ul className={css.avisos}><Que a={tarea}><Link href="/salud">Ver qué hacer</Link></Que></ul></div>}
        {mal.map(({ n, s, avisos, ia }) => (
          <div key={n.id} className={`tarjeta ${css.mal}`} data-urgente={avisos[0].urgente || undefined}>
            <h3><Link href={`/n/${n.id}`}>{n.nombre}</Link></h3>
            <ul className={css.avisos}>{avisos.map((a) => <Que key={a.que} a={a}><Link href={`/n/${n.id}/${a.ruta}`}>{a.hacer}</Link></Que>)}</ul>
            <Estado n={n} s={s!} ia={ia} ahora={ahora} />
          </div>))}
        {!mal.length && !tarea && <p>Ninguno necesita nada ahora.</p>}
      </section>
      {bien.length > 0 && <section className="pila">{(mal.length > 0 || tarea) && <h2>Los demás</h2>}
        <div className="tarjetas">{bien.map(({ n, s, ia }) => (s ? <div key={n.id} className="zona pila"><h3 className={css.nombre}><Link href={`/n/${n.id}`}>{n.nombre}</Link></h3><Estado n={n} s={s} ia={ia} ahora={ahora} /></div> : <Simple key={n.id} n={n} />))}</div>
      </section>}
    </>
  );
}

const Que = ({ a, children }: { a: Pick<Aviso, "urgente" | "que">; children: React.ReactNode }) => <li><span>{a.urgente && <strong className="error">Urgente. </strong>}{a.que}</span>{children}</li>;
const Estado = ({ n, s, ia, ahora }: { n: NegocioEnLista; s: Salud; ia: string; ahora: Date }) => (
  <p className={`chico ${css.estado}`}>
    {n.rubro || "Sin rubro"}{n.abono != null && ` · ${plata(n.abono)} por mes`} · IA: {ia}<br />
    {!s.conectado_desde && !s.ultimo_entrante ? <Link href={`/n/${n.id}/ajustes/whatsapp`}>Falta conectar WhatsApp</Link> : s.ultimo_entrante ? `Último mensaje recibido ${hace(s.ultimo_entrante, ahora)}` : "WhatsApp conectado, todavía no escribió nadie"}
  </p>
);
