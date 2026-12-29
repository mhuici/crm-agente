"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/** Busca mientras se escribe. Lo buscado queda en la dirección: sirve para volver y para compartir. */
export function Buscar({ inicial }: { inicial: string }) {
  const router = useRouter(), ruta = usePathname();
  const [buscando, empezar] = useTransition();
  const caja = useRef<HTMLInputElement>(null), pedido = useRef(inicial), espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const buscar = (escrito: string) => {
    const q = pedido.current = escrito.trim();
    clearTimeout(espera.current);
    empezar(() => router.replace(q ? `${ruta}?q=${encodeURIComponent(q)}` : ruta, { scroll: false }));
  };
  // Si la búsqueda cambió por otro lado (tocar la solapa de nuevo la saca), la caja la sigue.
  useEffect(() => { if (!buscando && caja.current && inicial !== pedido.current) caja.current.value = pedido.current = inicial; }, [inicial, buscando]);
  useEffect(() => () => clearTimeout(espera.current), []);
  return (
    <form role="search" style={{ flex: "1 1 180px", maxWidth: 360 }} aria-busy={buscando} onSubmit={(e) => { e.preventDefault(); buscar(caja.current?.value ?? ""); }}>
      <input ref={caja} type="search" name="q" aria-label="Buscar por nombre, teléfono o correo" placeholder="Buscar contacto" autoComplete="off" maxLength={100} defaultValue={inicial}
        onChange={(e) => { const q = e.currentTarget.value; clearTimeout(espera.current); espera.current = setTimeout(() => buscar(q), 300); }} />
    </form>
  );
}
