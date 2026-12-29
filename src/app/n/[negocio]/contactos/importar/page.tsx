import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { campos, etapas } from "@/lib/dominio/contactos";
import { Importar } from "./Importar";

export const metadata: Metadata = { title: "Importar contactos" };

export default async function PaginaImportar({ params }: PageProps<"/n/[negocio]/contactos/importar">) {
  const { negocio } = await params;
  const { es, cs } = await abrir(negocio, async (c) => ({ es: await etapas(c), cs: await campos(c) }));
  return (
    <div className="pila" style={{ maxWidth: 760 }}>
      <Link href={`/n/${negocio}/contactos`}>Volver a contactos</Link>
      <h2>Importar contactos</h2>
      <p>Traé tu lista desde Excel o Google Sheets. Guardala como CSV: en Excel, <b>Archivo, Guardar como, CSV</b>; en Google Sheets, <b>Archivo, Descargar, Valores separados por comas</b>.</p>
      <Importar negocio={negocio} etapas={es.map(({ id, nombre }) => ({ id, nombre }))} campos={cs.map(({ id, nombre }) => ({ id, nombre }))} />
    </div>
  );
}
