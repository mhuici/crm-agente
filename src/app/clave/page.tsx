import type { Metadata } from "next";
import { NuevaClave } from "@/ui/Acceso";

export const metadata: Metadata = { title: "Elegir otra contraseña" };
export default function Clave() {
  return <main className="angosto"><h1>Elegir otra contraseña</h1><NuevaClave /></main>;
}
