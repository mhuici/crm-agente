import Link from "next/link";
import { notFound } from "next/navigation";
import { abrir } from "@/lib/acceso";

export default async function Ajustes({ params, children }: LayoutProps<"/n/[negocio]/ajustes">) {
  const { negocio } = await params;
  if (await abrir(negocio, async (c) => c.rol === "equipo")) notFound();
  const base = `/n/${negocio}/ajustes`;
  return (
    <div className="pila amplia">
      <nav className="fila" style={{ justifyContent: "start" }} aria-label="Ajustes">
        <Link href={base}>Negocio y equipo</Link><Link href={`${base}/embudo`}>Etapas y seguimientos</Link><Link href={`${base}/agenda`}>Servicios y horarios</Link><Link href={`${base}/agente`}>Agente</Link><Link href={`${base}/whatsapp`}>WhatsApp</Link><Link href={`${base}/cobros`}>Cobros</Link>
      </nav>
      {children}
    </div>
  );
}
