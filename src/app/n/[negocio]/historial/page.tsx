import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { historial, type PedidoHecho } from "@/lib/dominio/acciones";
import { verNegocio } from "@/lib/dominio/negocios";
import { fechaCorta } from "@/lib/fechas";
import { Formulario } from "@/ui/Formulario";
import { deshacerPedido } from "../pedir/acciones";
import estilos from "./historial.module.css";

export const metadata: Metadata = { title: "Historial" };

export default async function PaginaHistorial({ params, searchParams }: PageProps<"/n/[negocio]/historial">) {
  const { negocio } = await params, { antes } = await searchParams;
  const desde = typeof antes === "string" && !Number.isNaN(Date.parse(antes)) ? new Date(antes) : undefined;
  const { pedidos, siguiente, zona } = await abrir(negocio, async (c) => ({ ...(await historial(c, { antes: desde })), zona: (await verNegocio(c)).zona }));
  return (
    <div className="pila">
      <h2>Lo que hicieron los agentes</h2>
      <p className="chico">Cada pedido se deshace entero. Si alguien cambió algo después, no se pisa: te decimos qué fue.</p>
      {pedidos.length ? <ol className={estilos.lista}>{pedidos.map((p) => (
        <li key={p.id} className="tarjeta">
          <div>
            <h3>{p.agente === "atencion" ? "Mientras atendía a un cliente" : p.texto ? `“${p.texto}”` : "Pedido al agente"}</h3>
            <p className="chico">{quien(p)} · <time dateTime={p.cuando.toISOString()}>{fechaCorta(p.cuando, zona)}</time></p>
          </div>
          <ul className={p.deshecho ? estilos.deshecho : estilos.cambios}>{(p.cambios.length ? p.cambios : ["Hizo un cambio"]).map((x, i) => <li key={i}>{x}</li>)}</ul>
          {p.deshecho ? <p className="chico">Deshecho{p.deshecho.quien && ` por ${p.deshecho.quien}`} · {fechaCorta(p.deshecho.cuando, zona)}</p>
            : p.viejo ? null : !p.puedeDeshacer ? <p className="chico">Cambió cómo está armado el CRM: lo deshace quien administra el negocio.</p>
            : <>{p.agente === "atencion" && <p className="chico">El cliente puede haber recibido ya la respuesta. Si deshacés algo de un turno, te dejamos una tarea para avisarle.</p>}
              <Formulario accion={deshacerPedido.bind(null, negocio, p.id)} boton="Deshacer" className={estilos.accion} /></>}
        </li>))}</ol>
        : <p className="vacio">{desde ? "No hay nada más viejo." : "Todavía no hicieron nada. Pedile algo al agente desde la barra de arriba y va a quedar anotado acá."}</p>}
      <nav className="fila" aria-label="Páginas del historial">
        {desde && <Link href={`/n/${negocio}/historial`}>Volver a lo más nuevo</Link>}
        {siguiente && <Link href={`/n/${negocio}/historial?antes=${encodeURIComponent(siguiente.toISOString())}`}>Ver más viejos</Link>}
      </nav>
    </div>
  );
}
const quien = (p: PedidoHecho) => (p.agente === "atencion" ? "Agente de atención" : `Lo pidió ${p.quien ?? "alguien que ya no está en el negocio"}`);
