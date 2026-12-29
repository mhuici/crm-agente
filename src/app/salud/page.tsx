import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirPersona } from "@/lib/acceso";
import { misNegocios } from "@/lib/dominio/negocios";
import { avisoDeLaTarea, hace, ultimaCorrida, usoDelMes } from "@/lib/dominio/salud";
import { costo, dolares, escribirCosto, PRECIOS_AL } from "@/lib/ia/costos";
import css from "./salud.module.css";

export const metadata: Metadata = { title: "Costos y tarea automática" };
const num = (n: number) => new Intl.NumberFormat("es-AR").format(n);

export default async function PaginaSalud() {
  const p = await exigirPersona();
  const ns = (await misNegocios(p.id)).filter((n) => n.rol === "implementador");
  if (!ns.length) notFound();
  const [uso, corrida] = await Promise.all([usoDelMes(p.id), ultimaCorrida(p.id)]), tarea = avisoDeLaTarea(corrida);
  const filas = ns.map((n) => ({ n, usos: uso.filter((u) => u.negocio_id === n.id).sort((a, b) => (costo(b) ?? 0) - (costo(a) ?? 0)) })).filter((x) => x.usos.length);
  return (
    <main className="ancho pila amplia">
      <div><Link className={css.volver} href="/">Volver a tus negocios</Link></div>
      <h1>Costos y tarea automática</h1>
      <section className="pila"><h2>Lo que gastó la IA este mes</h2>
        <p>En total, <strong>{escribirCosto(uso)}</strong>. Es una estimación con los precios que publicaba Anthropic el {PRECIOS_AL}, sin impuestos: lo que vale es la factura. La ve solo quien implementa.</p>
        {filas.length > 0 ? <div className={css.marco}>
          <table className={css.tabla}>
            <thead><tr><th scope="col">Negocio</th><th scope="col" className={css.modelo}>Modelo</th><th scope="col" className={css.extra}>Pedidos</th><th scope="col" className={css.extra}>Tokens que leyó</th><th scope="col" className={css.extra}>Tokens que escribió</th><th scope="col">Costo</th></tr></thead>
            <tbody>{filas.flatMap(({ n, usos }) => usos.map((u, i) => { const x = costo(u); return (
              <tr key={n.id + u.modelo}>{i === 0 && <th scope="rowgroup" rowSpan={usos.length}><Link href={`/n/${n.id}`}>{n.nombre}</Link></th>}<td className={css.modelo}>{u.modelo}</td><td className={css.extra}>{num(u.pedidos)}</td><td className={css.extra}>{num(u.entrada + u.cache_lectura + u.cache_escritura)}</td><td className={css.extra}>{num(u.salida)}</td><td>{x === null ? "Sin precio conocido" : dolares(x)}</td></tr>); }))}</tbody>
          </table>
        </div> : <p className="vacio">Este mes todavía no se usó la IA.</p>}
      </section>
      <section className={`pila ${css.tarea}`}><h2>La tarea automática</h2>
        <p>Cada 15 minutos el CRM hace los seguimientos y retoma las charlas que quedaron a medias. Es una sola para todos los negocios.</p>
        <p className="zona">{tarea ? <span className={tarea.urgente ? "error" : undefined}>{tarea.que}</span> : <span className="bien">Anda bien.</span>}{corrida && <> Última vuelta: {hace(corrida.en)}.</>}</p>
        {tarea && <><h3>Qué revisar</h3><ol className={css.pasos}>
          <li>En Vercel, entrá al proyecto, a <strong>Observability</strong> y a <strong>Schedules</strong>. Tiene que figurar <strong>pendientes</strong> y estar habilitada. Ahí también se ve cada vuelta y cómo terminó.</li>
          <li>En las variables de entorno tiene que estar <strong>CRON_SECRET</strong>. Si la cargaste o la cambiaste recién, hay que volver a publicar.</li>
          <li>Si corre pero falla, qué pasó está en los registros de Vercel, buscando <strong>/api/tareas/pendientes</strong>.</li>
        </ol></>}
      </section>
    </main>
  );
}
