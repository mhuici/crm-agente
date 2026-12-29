import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { personaActual } from "@/lib/acceso";
import { rutaPropia } from "@/lib/rutas";
import { Acceso } from "@/ui/Acceso";

export const metadata: Metadata = { title: "Crear cuenta" };
export default async function Registro({ searchParams }: PageProps<"/registro">) {
  const siguiente = rutaPropia((await searchParams).siguiente);
  if (await personaActual()) redirect(siguiente);
  return <main className="angosto"><h1>Crear cuenta</h1><Acceso nueva siguiente={siguiente} /></main>;
}
