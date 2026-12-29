import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { campos, POR_COLUMNA, tablero, TOPE_COLUMNA } from "@/lib/dominio/contactos";
import { verNegocio } from "@/lib/dominio/negocios";
import { fechaCorta } from "@/lib/fechas";
import { hace, type Columna } from "./mover";
import { Tablero } from "./Tablero";

export const metadata: Metadata = { title: "Embudo" };

export default async function PaginaEmbudo({ params, searchParams }: PageProps<"/n/[negocio]/embudo">) {
  const { negocio } = await params, { q, mas } = await searchParams;
  const texto = typeof q === "string" ? q : "";
  // ?mas=etapa:100 trae más contactos de esa etapa.
  const ver = Object.fromEntries([mas ?? []].flat().map((x) => x.split(":")).map(([id, n]) => [id, Number(n)]));
  const { cols, cs, zona, ahora } = await abrir(negocio, async (c) => ({ cols: await tablero(c, { texto, ver }), cs: await campos(c), zona: (await verNegocio(c)).zona, ahora: new Date() }));

  const columnas = cols.map((e): Columna => {
    const quedan = e.cantidad - e.tarjetas.length;
    const p = new URLSearchParams(texto ? { q: texto } : {});
    for (const [id, n] of Object.entries({ ...ver, [e.id]: e.tarjetas.length + POR_COLUMNA })) p.append("mas", `${id}:${n}`);
    return {
      id: e.id, nombre: e.nombre, tipo: e.tipo, cantidad: e.cantidad, suma: e.suma, cantidadTotal: e.cantidad_total, sumaTotal: e.suma_total,
      verMas: quedan > 0 && e.tarjetas.length < TOPE_COLUMNA ? `?${p}` : null,
      tarjetas: e.tarjetas.map((t) => ({
        id: t.id, nombre: t.nombre, valor: t.valor, hace: hace(t.dias),
        proximo: t.proximo_en && { texto: `${t.proximo_en < ahora && t.proximo_tipo === "tarea" ? "Venció" : t.proximo_tipo === "turno" ? "Turno" : "Tarea"}: ${t.proximo_texto} · ${fechaCorta(t.proximo_en, zona)}`, vencio: t.proximo_tipo === "tarea" && t.proximo_en < ahora },
      })),
    };
  });
  const base = `/n/${negocio}`;
  return (
    <Tablero negocio={negocio} columnas={columnas} campos={cs.map(({ id, nombre }) => ({ id, nombre }))} busqueda={texto}>
      {!texto && columnas.every((c) => !c.cantidadTotal) && <p className="vacio">Todavía no hay contactos. Cargá el primero o <Link href={`${base}/contactos/importar`}>traé tu lista desde una planilla</Link>.</p>}
    </Tablero>
  );
}
