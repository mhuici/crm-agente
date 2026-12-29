import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { abrir } from "@/lib/acceso";
import { tareas, turnosDe, type Turno } from "@/lib/dominio/agenda";
import { campos, etapas, notas, verContacto, type Nota } from "@/lib/dominio/contactos";
import { verNegocio } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { dia, fechaCorta, plata } from "@/lib/fechas";
import { mostrarTelefono } from "@/lib/telefono";
import { Formulario } from "@/ui/Formulario";
import { hace } from "../../embudo/mover";
import { agregarNota } from "../acciones";
import s from "../contactos.module.css";
import { Borrar } from "./Borrar";
import { Datos } from "./Datos";
import { Tareas } from "./Tareas";

const ESTADO: Record<Turno["estado"], string> = { retenido: "Espera la seña", reservado: "Reservado", cumplido: "Vino", ausente: "No vino", cancelado: "Cancelado" };
const AUTOR: Record<Nota["autor"], string> = { persona: "", interno: " · la anotó el agente", atencion: " · la anotó el agente de atención" };

const traer = cache((negocio: string, id: string) => abrir(negocio, async (c) => {
  try { return { admin: c.rol !== "equipo", k: await verContacto(c, id), n: await verNegocio(c), es: await etapas(c), cs: await campos(c), ns: await notas(c, id), ts: await turnosDe(c, id), tt: await tareas(c, { contactoId: id, conHechas: true }), ahora: new Date() }; }
  catch (e) { if (e instanceof ErrorNegocio && e.codigo === "no_esta") return null; throw e; }
}));

export async function generateMetadata({ params }: PageProps<"/n/[negocio]/contactos/[contacto]">): Promise<Metadata> {
  const { negocio, contacto } = await params;
  return { title: (await traer(negocio, contacto))?.k.nombre ?? "Contactos" };
}

export default async function Ficha({ params }: PageProps<"/n/[negocio]/contactos/[contacto]">) {
  const { negocio, contacto } = await params;
  const d = await traer(negocio, contacto);
  if (!d) notFound();
  const { k, n: { zona }, ahora } = d;
  const dias = Math.round((Date.parse(dia(ahora, zona)) - Date.parse(dia(k.etapa_desde, zona))) / 864e5);
  const inicial = {
    nombre: k.nombre, telefono: k.telefono ? mostrarTelefono(k.telefono) : "", correo: k.correo ?? "", valor: k.valor == null ? "" : new Intl.NumberFormat("es-AR").format(k.valor),
    etapa: k.etapa_id, acepta: k.acepta_mensajes ? "si" : "no", ...Object.fromEntries(d.cs.map((x) => [`dato:${x.id}`, k.datos[x.id] ?? ""])),
  };
  return (
    <div className="pila amplia">
      <div className="fila">
        <div><h2>{k.nombre}</h2><p className="chico">{d.es.find((e) => e.id === k.etapa_id)?.nombre} · {hace(dias).toLowerCase()}{!k.acepta_mensajes && " · no quiere mensajes"}</p></div>
        <div className={s.barra}><Link className="boton" href={`/n/${negocio}/chats?contacto=${k.id}`}>Abrir chat</Link>{d.admin && <Borrar negocio={negocio} contacto={k.id} nombre={k.nombre} />}</div>
      </div>
      <div className="columnas">
        <section className="pila"><h3>Datos</h3><Datos negocio={negocio} contacto={k.id} inicial={inicial} etapas={d.es} campos={d.cs} /></section>
        <div className="pila amplia">
          <section className="pila"><h3>Tareas</h3>
            <Tareas negocio={negocio} contacto={k.id} sugerida={`${dia(new Date(ahora.getTime() + 864e5), zona)}T10:00`}
              tareas={d.tt.map((t) => ({ id: t.id, texto: t.texto, cuando: fechaCorta(t.vence_en, zona), hecha: !!t.hecha_en, vencio: !t.hecha_en && t.vence_en < ahora }))} />
          </section>
          <section><h3>Turnos</h3>
            {d.ts.length ? <ul className="lista">{d.ts.map((t) => <li key={t.id}><span>{fechaCorta(t.inicio, zona)}<br /><span className="chico">{t.titulo} · {t.recurso}</span></span><span className="chico">{t.estado === "retenido" && t.vence_en! <= ahora ? "Venció la espera de la seña" : ESTADO[t.estado]}{t.sena?.estado === "pagado" ? ` · seña paga, ${plata(t.sena.monto)}` : t.sena?.estado === "devuelto" ? " · seña devuelta" : ""}</span></li>)}</ul>
              : <p className="chico">No tiene turnos. Se reservan desde la Agenda.</p>}
          </section>
        </div>
        <section className="pila"><h3>Notas</h3>
          <Formulario accion={agregarNota.bind(null, negocio, k.id)} boton="Agregar nota" limpiar><textarea name="texto" aria-label="Nota nueva" required maxLength={4000} placeholder="Qué te dijo, qué quedó pendiente…" /></Formulario>
          <ul className="lista">{d.ns.map((x) => <li key={x.id}><div><p className={s.texto}>{x.texto}</p><p className="chico">{fechaCorta(x.creada_en, zona)}{AUTOR[x.autor]}</p></div></li>)}</ul>
        </section>
      </div>
    </div>
  );
}
