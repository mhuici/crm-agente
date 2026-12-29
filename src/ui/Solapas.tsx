"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Solapas({ base, items }: { base: string; items: [string, string][] }) {
  const p = usePathname();
  return (
    <nav className="solapas" aria-label="Secciones"><div className="ancho">
      {items.map(([ruta, nombre]) => <Link key={ruta} href={`${base}/${ruta}`} aria-current={p === `${base}/${ruta}` || p.startsWith(`${base}/${ruta}/`) ? "page" : undefined}>{nombre}</Link>)}
    </div></nav>
  );
}
