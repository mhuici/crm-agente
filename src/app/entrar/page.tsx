import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { personaActual } from "@/lib/acceso";
import { rutaPropia } from "@/lib/rutas";
import { Acceso } from "@/ui/Acceso";

export const metadata: Metadata = { title: "Entrar" };
export default async function Entrar({ searchParams }: PageProps<"/entrar">) {
  const siguiente = rutaPropia((await searchParams).siguiente);
  if (await personaActual()) redirect(siguiente);
  return <main className="angosto"><h1>Entrar</h1><Acceso siguiente={siguiente} /></main>;
}
