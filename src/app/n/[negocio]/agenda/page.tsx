import type { Metadata } from "next";
import Link from "next/link";
import { abrir } from "@/lib/acceso";
import { bloqueos, horarios, recursos, servicios, tareas, turnos, type Tarea } from "@/lib/dominio/agenda";
import { verCuenta } from "@/lib/dominio/cobros";
import { verNegocio } from "@/lib/dominio/negocios";
import { deLocal, dia as diaDe, fechaCorta, local, plata } from "@/lib/fechas";
import { mostrarTelefono } from "@/lib/telefono";
import { Agenda } from "./Agenda";
import { diaPedido, lunesDe, mayuscula, nombreDia, nombreSemana, sumarDias } from "./dias";
import { Tareas, type TareaV } from "./Tareas";
import { armarVista } from "./vista";
import css from "./agenda.module.css";

export const metadata: Metadata = { title: "Agenda" };

export default async function PaginaAgenda({ params, searchParams }: PageProps<"/n/[negocio]/agenda">) {
  const [{ negocio }, q] = await Promise.all([params, searchParams]);
  const ahora = new Date();
  const d = await abrir(negocio, async (c) => {
    const { zona } = await verNegocio(c);
    const hoy = diaDe(ahora, zona), dia = diaPedido(q.dia, hoy), semana = q.vista === "semana";
    const dias = semana ? Array.from({ length: 7 }, (_, i) => sumarDias(lunesDe(dia), i)) : [dia];
    const rango = { desde: deLocal(`${dias[0]}T00:00`, zona), hasta: deLocal(`${sumarDias(dias.at(-1)!, 1)}T00:00`, zona) };
    const rs = await recursos(c, false), hs = await horarios(c), ts = await turnos(c, rango);
    const ks = await c.q<{ id: string; telefono: string | null }>("select id, telefono from contacto where id = any($1)", [[...new Set(ts.map((t) => t.contacto_id))]]);
    const quien = rs.some((r) => r.id === q.quien) ? String(q.quien) : "";
    return {
      admin: c.rol !== "equipo", zona, hoy, dia, dias, semana, quien, rs, ss: await servicios(c), cobra: !!(await verCuenta(c)), hs, pendientes: await tareas(c, { conHechas: true }),
      vista: armarVista({ ahora, dias, zona, quien, recursos: rs, turnos: ts, horarios: hs, bloqueos: await bloqueos(c, rango), telefonos: new Map(ks.map((k) => [k.id, k.telefono && mostrarTelefono(k.telefono)])) }),
    };
  });
  const reloj = local(ahora, d.zona).slice(11);
  const enPantalla = (t: Tarea): TareaV => {
    const l = local(t.vence_en, d.zona);
    return { id: t.id, texto: t.texto, contacto: t.contacto, origen: t.origen, cuando: l.startsWith(d.hoy) ? `Hoy ${l.slice(11)}` : fechaCorta(t.vence_en, d.zona) };
  };
  const sinHacer = d.pendientes.filter((t) => !t.hecha_en), vencio = (t: Tarea) => t.vence_en < ahora, esHoy = (t: Tarea) => diaDe(t.vence_en, d.zona) === d.hoy;
  const vencidas = sinHacer.filter(vencio);
  const falta = !d.ss.length ? "servicios" : !d.rs.some((r) => r.activo) ? "nadie que atienda" : !d.hs.length ? "horarios de atención" : null;
  return (
    <div className={css.marco} data-semana={d.semana ? "" : undefined}>
      <div className="pila">
        {falta && <p className="zona">Todavía no hay {falta}: sin eso no se pueden ofrecer turnos. {d.admin ? <Link href={`/n/${negocio}/ajustes/agenda`}>Cargarlo ahora</Link> : "Pedile a quien administra el negocio que lo cargue."}</p>}
        <Agenda negocio={negocio} dia={d.dia} hoy={d.hoy} ahora={{ dia: d.hoy, minuto: Number(reloj.slice(0, 2)) * 60 + Number(reloj.slice(3)) }} semana={d.semana} quien={d.quien}
          titulo={mayuscula(d.semana ? nombreSemana(d.dias[0]) : nombreDia(d.dia))} recursos={d.rs} servicios={d.ss.map((s) => ({ id: s.id, nombre: s.nombre, duracion: s.duracion_min, recursos: s.recursos, sena: d.cobra && s.sena ? plata(s.sena) : null }))}
          vista={d.vista} pendientes={sinHacer.length} vencidas={vencidas.length} />
      </div>
      <Tareas negocio={negocio} vence={`${sumarDias(d.hoy, 1)}T10:00`} vencidas={vencidas.map(enPantalla)} hoy={sinHacer.filter((t) => !vencio(t) && esHoy(t)).map(enPantalla)}
        proximas={sinHacer.filter((t) => !vencio(t) && !esHoy(t)).map(enPantalla)} hechas={d.pendientes.filter((t) => t.hecha_en).slice(0, 10).map(enPantalla)} />
    </div>
  );
}
