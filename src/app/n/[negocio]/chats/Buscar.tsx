"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import s from "./chats.module.css";

/** Busca una charla mientras se escribe, sin cerrar la que está abierta. */
export function Buscar({ inicial }: { inicial: string }) {
  const router = useRouter(), ruta = usePathname(), params = useSearchParams(), [buscando, empezar] = useTransition();
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined), caja = useRef<HTMLInputElement>(null);
  const buscar = () => {
    clearTimeout(espera.current);
    const p = new URLSearchParams(params), q = caja.current?.value.trim() ?? "";
    if (q) p.set("q", q); else p.delete("q");
    empezar(() => router.replace(p.size ? `${ruta}?${p}` : ruta, { scroll: false }));
  };
  useEffect(() => () => clearTimeout(espera.current), []);
  return (
    <form role="search" className={s.buscar} aria-busy={buscando} onSubmit={(e) => { e.preventDefault(); buscar(); }}>
      <input ref={caja} type="search" name="q" aria-label="Buscar una charla por nombre o teléfono" placeholder="Buscar por nombre o teléfono" autoComplete="off" maxLength={100} defaultValue={inicial}
        onChange={() => { clearTimeout(espera.current); espera.current = setTimeout(buscar, 300); }} />
    </form>
  );
}
