import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { cuantasEsperan } from "@/lib/avisos/avisar";
import { administra, LARGO_PEDIDO } from "@/lib/dominio/acciones";
import { verNegocio } from "@/lib/dominio/negocios";
import { Salir } from "@/ui/Acceso";
import { Solapas } from "@/ui/Solapas";
import { Esperando } from "./chats/Esperando";
import { Pedir } from "./pedir/Pedir";

export async function generateMetadata({ params }: LayoutProps<"/n/[negocio]">): Promise<Metadata> {
  const n = await abrir((await params).negocio, verNegocio);
  return { title: { default: n.nombre, template: `%s · ${n.nombre}` } };
}

const IDEAS = ["¿A quién tengo que llamar hoy?", "¿Cómo venimos este mes?", "Agendá para mañana a las 10 llamar a ", "¿Qué contactos hace más de una semana que no se mueven?"];
const IDEAS_ADMIN = ["Agregá una etapa después de ", "Agregá el dato Instagram a las fichas"];

export default async function Marco({ params, children }: LayoutProps<"/n/[negocio]">) {
  const { negocio } = await params;
  const { n, admin, esperan } = await abrir(negocio, async (c) => ({ n: await verNegocio(c), admin: administra(c.rol), esperan: await cuantasEsperan(c) }));
  const items: [string, string][] = [["resumen", "Resumen"], ["embudo", "Embudo"], ["contactos", "Contactos"], ["chats", "Chats"], ["agenda", "Agenda"], ["historial", "Historial"]];
  if (admin) items.push(["ajustes", "Ajustes"]);
  return (
    <>
      <header className="franja"><div className="ancho">
        <div className="fila"><h1>{n.nombre}</h1><span className="fila"><Link href="/">Tus negocios</Link><Salir /></span></div>
        <Pedir key={negocio} negocio={negocio} largo={LARGO_PEDIDO} sugerencias={[...IDEAS, ...(admin ? IDEAS_ADMIN : [])]} />
      </div></header>
      <Solapas base={`/n/${negocio}`} items={items} marcas={{ chats: <Esperando key={negocio} negocio={negocio} dato={{ esperan }} /> }} />
      <main className="ancho">{children}</main>
    </>
  );
}
