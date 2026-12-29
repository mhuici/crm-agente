import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { campos, etapas, paginaContactos, POR_PAGINA } from "@/lib/dominio/contactos";
import { plata } from "@/lib/fechas";
import { mostrarTelefono } from "@/lib/telefono";
import { Buscar } from "./Buscar";
import s from "./contactos.module.css";
import { NuevoContacto } from "./NuevoContacto";
import { numero, personas } from "./textos";

export const metadata: Metadata = { title: "Contactos" };

export default async function PaginaContactos({ params, searchParams }: PageProps<"/n/[negocio]/contactos">) {
  const { negocio } = await params, { q, pagina: p } = await searchParams;
  const texto = typeof q === "string" ? q : "", base = `/n/${negocio}/contactos`;
  const { admin, es, cs, filas, total, pagina, paginas } = await abrir(negocio, async (c) => ({ admin: c.rol !== "equipo", es: await etapas(c), cs: await campos(c), ...(await paginaContactos(c, { texto, pagina: Number(p) })) }));
  const etapa = new Map(es.map((e) => [e.id, e.nombre]));
  const ir = (n: number) => `${base}?${new URLSearchParams({ ...(texto && { q: texto }), pagina: String(n) })}`;
  const desde = (pagina - 1) * POR_PAGINA + 1;
  return (
    <div className="pila">
      <div className={s.barra}>
        <Buscar inicial={texto} />
        <NuevoContacto negocio={negocio} etapas={es} campos={cs} />
        <Link className="boton" href={`${base}/importar`}>Importar</Link>
        {admin && total > 0 && <a className="boton" href={`${base}/exportar${texto ? `?q=${encodeURIComponent(texto)}` : ""}`} download>{texto ? "Exportar estos" : "Exportar"}</a>}
      </div>
      {total > 0 ? <p className="chico" role="status">{paginas === 1 ? personas(total) : `Del ${numero(desde)} al ${numero(desde + filas.length - 1)}, de ${personas(total)}`}</p>
        : <p className="vacio" role="status">{texto ? <>Nadie coincide con «{texto}». Probá con parte del nombre o del teléfono.</> : <>Todavía no hay contactos. Cargá el primero o <Link href={`${base}/importar`}>traé tu lista desde una planilla</Link>.</>}</p>}
      <ul className="lista">{filas.map((k) => (
        <li key={k.id}>
          <span className={s.persona}><Link href={`${base}/${k.id}`} prefetch={false}>{k.nombre}</Link><span className="chico">{[k.telefono && mostrarTelefono(k.telefono), k.correo].filter(Boolean).join(" · ") || "Sin teléfono ni correo"}</span></span>
          <span className="chico">{etapa.get(k.etapa_id)}{k.valor != null && ` · ${plata(k.valor)}`}</span>
        </li>))}</ul>
      {paginas > 1 && <nav className="fila" aria-label="Páginas">
        {pagina > 1 ? <Link className="boton" href={ir(pagina - 1)}>Anterior</Link> : <span />}
        <span className="chico">Página {pagina} de {paginas}</span>
        {pagina < paginas ? <Link className="boton" href={ir(pagina + 1)}>Siguiente</Link> : <span />}
      </nav>}
    </div>
  );
}
