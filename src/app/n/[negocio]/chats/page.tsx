import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { claves } from "@/lib/avisos/push";
import { esUuid } from "@/lib/base";
import { miembros, verNegocio } from "@/lib/dominio/negocios";
import { dia, local } from "@/lib/fechas";
import { mostrarTelefono } from "@/lib/telefono";
import { canalActual } from "@/lib/whatsapp/canal";
import { charlas, HILO, LISTA, verCharla } from "@/lib/whatsapp/chats";
import { respuestas } from "@/lib/whatsapp/respuestas";
import { DIAS_ARCHIVO, nombreSeguro, tratar } from "@/lib/whatsapp/tipos";
import { Actualizar } from "./Actualizar";
import { AvisosAca } from "./AvisosAca";
import { Buscar } from "./Buscar";
import { Charla } from "./Charla";
import s from "./chats.module.css";

export const metadata: Metadata = { title: "Chats" };
export const maxDuration = 300; // el agente contesta después de devolverle una charla

const nombreDelDia = (d: Date, zona: string, ahora: Date) => {
  const hoy = dia(ahora, zona), ese = dia(d, zona);
  if (ese === hoy) return "Hoy";
  if (ese === dia(new Date(Date.parse(`${hoy}T12:00:00Z`) - 86_400_000), "UTC")) return "Ayer";
  return new Intl.DateTimeFormat("es-AR", { timeZone: zona, weekday: "short", day: "numeric", month: "short", ...(ese.slice(0, 4) !== hoy.slice(0, 4) && { year: "numeric" }) }).format(d);
};
const DE: Record<string, string> = { agente: "Agente: ", persona: "Equipo: ", sistema: "Automático: ", cliente: "" };

export default async function Chats({ params, searchParams }: PageProps<"/n/[negocio]/chats">) {
  const [{ negocio }, { contacto, q: buscado }] = await Promise.all([params, searchParams]), q = typeof buscado === "string" ? buscado.trim().slice(0, 100) : "";
  const { n, admin, conectado, gente, lista, charla, rapidas } = await abrir(negocio, async (c) => ({
    n: await verNegocio(c), admin: c.rol !== "equipo", conectado: !!(await canalActual(c)), gente: new Map((await miembros(c)).map((m) => [m.usuario_id, m.nombre])),
    lista: await charlas(c, q), rapidas: await respuestas(c), charla: esUuid(contacto) ? await verCharla(c, contacto) : null,
  }));
  const base = `/n/${negocio}/chats`, ahora = new Date(), hora = (d: Date) => local(d, n.zona).slice(11), con = q ? `q=${encodeURIComponent(q)}` : "";
  const clave = claves()?.publica, caduca = ahora.getTime() - DIAS_ARCHIVO * 86_400_000;
  return (
    <>
      <Actualizar />
      <h2 className={s.oculto}>Chats</h2>
      {!conectado && <p className="zona" style={{ marginBottom: 16 }}>Todavía no hay un número de WhatsApp conectado. {admin ? <Link href={`/n/${negocio}/ajustes/whatsapp`}>Conectarlo</Link> : "Lo conecta quien administra el negocio."}</p>}
      <div className={s.chats} data-abierta={contacto ? "" : undefined}>
        <nav className={s.lista} aria-label="Charlas">
          <div className={s.arriba}><Buscar inicial={q} />{clave && <AvisosAca negocio={negocio} clave={clave} />}</div>
          {!lista.length && <p className="vacio">{q ? <>No hay charlas con “{q}”. <Link href={`/n/${negocio}/contactos?${con}`}>Buscar en Contactos</Link></> : conectado ? "Cuando alguien escriba al WhatsApp del negocio, la charla aparece acá." : "No hay charlas."}</p>}
          <ul>{lista.map((x) => (
            <li key={x.contacto_id}><Link href={`${base}?${con && `${con}&`}contacto=${x.contacto_id}`} prefetch={false} aria-current={x.contacto_id === charla?.contacto_id ? "true" : undefined}>
              <span className={s.renglon}><strong>{x.nombre}</strong><span className="chico">{dia(x.ultimo_en, n.zona) === dia(ahora, n.zona) ? hora(x.ultimo_en) : nombreDelDia(x.ultimo_en, n.zona, ahora)}</span></span>
              <span className={s.renglon}><span className={s.ultimo}>{x.texto === null ? "Sin mensajes" : DE[x.autor ?? "cliente"] + x.texto}</span>{x.sin_leer > 0 && <span className={s.sinLeer}>{x.sin_leer > 99 ? "99+" : x.sin_leer}<span className={s.oculto}> sin leer</span></span>}</span>
              {x.atiende === "persona" && (x.motivo_persona ? <span className="error">Te necesita: {x.motivo_persona}</span> : <span className="chico">Atiende una persona</span>)}
            </Link></li>))}
          </ul>
          {lista.length === LISTA && <p className="chico">Se ven las últimas {LISTA}. Para una más vieja, buscala por el nombre.</p>}
        </nav>
        <section className={s.panel} aria-label={charla ? `Charla con ${charla.nombre}` : "Charla"}>
          {charla ? <Charla key={charla.contacto_id} negocio={negocio} volver={con ? `${base}?${con}` : base} contactoId={charla.contacto_id} nombre={charla.nombre} telefono={charla.telefono && mostrarTelefono(charla.telefono)}
            aceptaMensajes={charla.acepta_mensajes} atiende={charla.atiende} motivo={charla.motivo_persona} sinLeer={charla.sin_leer} abierta={charla.abierta} contestando={charla.contestando} conectado={conectado} agenteActivo={n.agente_activo}
            hayMas={charla.mensajes.length === HILO} rapidas={rapidas} admin={admin}
            mensajes={charla.mensajes.map((m) => ({ id: m.id, autor: m.autor, quien: m.autor === "persona" ? (m.usuario_id && gente.get(m.usuario_id)) || "Equipo" : "", tipo: m.tipo, texto: m.texto, estado: m.estado, error: m.error, dia: nombreDelDia(m.creado_en, n.zona, ahora), hora: hora(m.creado_en),
              adjunto: m.adjunto && { ruta: `${base}/adjunto/${m.id}`, clase: tratar(m.tipo, m.adjunto).clase, conocido: tratar(m.tipo, m.adjunto).conocido, nombre: nombreSeguro(m.adjunto.nombre, m.tipo, m.adjunto), vencido: m.creado_en.getTime() < caduca } }))} />
            : <p className="vacio">{contacto ? <>Esa charla no existe o ya no está. <Link href={base}>Ver todas</Link></> : "Elegí una charla para verla."}</p>}
        </section>
      </div>
    </>
  );
}
