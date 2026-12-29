"use client";
import { useEffect, useState } from "react";

/** Escribir una fecha con el teclado pasa por varias fechas a medias: espera un momento antes de ir. */
export function IrAFecha({ dia, alIr }: { dia: string; alIr: (dia: string) => void }) {
  const [valor, setValor] = useState(dia);
  const [previo, setPrevio] = useState(dia);
  if (previo !== dia) { setPrevio(dia); setValor(dia); }
  useEffect(() => {
    if (valor === dia || valor < "2000") return;
    const espera = setTimeout(() => alIr(valor), 500);
    return () => clearTimeout(espera);
  }, [valor, dia, alIr]);
  return <input type="date" aria-label="Ir a una fecha" value={valor} onChange={(e) => setValor(e.target.value)} />;
}
