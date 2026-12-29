import Link from "next/link";
import { exigirPersona } from "@/lib/acceso";
import { esImplementador, misNegocios } from "@/lib/dominio/negocios";
import { plata } from "@/lib/fechas";
import { Salir } from "@/ui/Acceso";

export default async function Inicio() {
  const p = await exigirPersona();
  const [ns, implementa] = await Promise.all([misNegocios(p.id), esImplementador(p.id)]);
  const total = ns.reduce((s, n) => s + (n.abono ?? 0), 0);
  return (
    <>
      <header className="franja"><div className="ancho"><div className="fila"><h1>Tus negocios</h1><span className="fila">{ns.length > 0 && <Link href="/avisos">Avisos</Link>}<Salir /></span></div>{total > 0 && <p>Cobrás {plata(total)} por mes en abonos.</p>}</div></header>
      <main className="ancho pila amplia">
        {ns.length ? <div className="tarjetas">{ns.map((n) => (
          <Link key={n.id} href={`/n/${n.id}`} className="zona pila" style={{ color: "inherit", textDecoration: "none" }}>
            <h2>{n.nombre}</h2><p className="chico">{n.rubro || "Sin rubro"}{n.abono != null && ` · ${plata(n.abono)} por mes`}</p>
          </Link>))}</div>
          : <p className="vacio">{implementa ? "Todavía no hay negocios. Creá el primero: puede ser el tuyo." : "Tu cuenta todavía no está en ningún negocio. Pedile el enlace de invitación a quien te lo está armando."}</p>}
        {implementa && <div><Link className="boton primario" href="/nuevo">Nuevo negocio</Link></div>}
      </main>
    </>
  );
}
