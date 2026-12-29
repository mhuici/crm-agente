import { notFound } from "next/navigation";
import { abrir } from "@/lib/acceso";
import { Menu } from "./Menu";

export default async function Ajustes({ params, children }: LayoutProps<"/n/[negocio]/ajustes">) {
  const { negocio } = await params;
  if (await abrir(negocio, async (c) => c.rol === "equipo")) notFound();
  const base = `/n/${negocio}/ajustes`;
  return (
    <div className="pila amplia">
      <Menu base={base} />
      {children}
    </div>
  );
}
