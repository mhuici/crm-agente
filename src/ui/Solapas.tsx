"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Con internet lento pasan segundos hasta que cambia la página: que se note que el toque entró. */
function Yendo() { const { pending } = useLinkStatus(); return pending ? <span data-yendo /> : null; }

/** `marcas`: algo para mostrar al lado del nombre de una solapa, por ejemplo cuántas charlas esperan. */
export function Solapas({ base, items, marcas }: { base: string; items: [string, string][]; marcas?: Record<string, React.ReactNode> }) {
  const p = usePathname(), tira = useRef<HTMLDivElement>(null);
  // En el celular no entran todas: que se vea cuál está abierta.
  useEffect(() => { const t = tira.current, a = t?.querySelector<HTMLElement>("[aria-current]"); if (t && a) t.scrollLeft = a.offsetLeft - (t.clientWidth - a.offsetWidth) / 2; }, [p]);
  return (
    <nav className="solapas" aria-label="Secciones"><div className="ancho" ref={tira}>
      {items.map(([ruta, nombre]) => <Link key={ruta} href={`${base}/${ruta}`} aria-current={p === `${base}/${ruta}` || p.startsWith(`${base}/${ruta}/`) ? "page" : undefined}>{nombre}{marcas?.[ruta]}<Yendo /></Link>)}
    </div></nav>
  );
}
