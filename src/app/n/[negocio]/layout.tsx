import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { verNegocio } from "@/lib/dominio/negocios";
import { Salir } from "@/ui/Acceso";
import { Solapas } from "@/ui/Solapas";

export async function generateMetadata({ params }: LayoutProps<"/n/[negocio]">): Promise<Metadata> {
  const n = await abrir((await params).negocio, verNegocio);
  return { title: { default: n.nombre, template: `%s · ${n.nombre}` } };
}

export default async function Marco({ params, children }: LayoutProps<"/n/[negocio]">) {
  const { negocio } = await params;
  const { n, admin } = await abrir(negocio, async (c) => ({ n: await verNegocio(c), admin: c.rol !== "equipo" }));
  const items: [string, string][] = [["embudo", "Embudo"], ["contactos", "Contactos"], ["chats", "Chats"], ["agenda", "Agenda"], ["historial", "Historial"]];
  if (admin) items.push(["ajustes", "Ajustes"]);
  return (
    <>
      <header className="franja"><div className="ancho">
        <div className="fila"><h1>{n.nombre}</h1><span className="fila"><Link href="/">Tus negocios</Link><Salir /></span></div>
      </div></header>
      <Solapas base={`/n/${negocio}`} items={items} />
      <main className="ancho">{children}</main>
    </>
  );
}
