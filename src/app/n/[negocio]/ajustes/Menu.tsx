"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const PARTES = [["", "Negocio y equipo"], ["/embudo", "Etapas y seguimientos"], ["/agenda", "Servicios y horarios"], ["/agente", "Agente"], ["/whatsapp", "WhatsApp"], ["/cobros", "Cobros"]];

export function Menu({ base }: { base: string }) {
  const p = usePathname();
  return (
    <nav className="fila" style={{ justifyContent: "start" }} aria-label="Ajustes">
      {PARTES.map(([ruta, nombre]) => p === base + ruta ? <Link key={ruta} href={base + ruta} aria-current="page" style={{ color: "inherit", fontWeight: 600, textDecoration: "none" }}>{nombre}</Link> : <Link key={ruta} href={base + ruta}>{nombre}</Link>)}
    </nav>
  );
}
