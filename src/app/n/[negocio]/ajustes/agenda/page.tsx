import type { Metadata } from "next";
import { abrirAdmin } from "@/lib/acceso";
import { bloqueos, horarios, recursos, servicios } from "@/lib/dominio/agenda";
import { verCuenta } from "@/lib/dominio/cobros";
import { verNegocio } from "@/lib/dominio/negocios";
import { dia, plata } from "@/lib/fechas";
import { Formulario } from "@/ui/Formulario";
import { guardarRitmoAccion } from "./acciones";
import { Atienden } from "./Atienden";
import { Bloqueos, type BloqueoV } from "./Bloqueos";
import { Horarios } from "./Horarios";
import { Servicios } from "./Servicios";
import { cuando } from "./cuando";
import { escribirPrecio } from "./precio";

export const metadata: Metadata = { title: "Servicios y horarios" };

const PASOS = [10, 15, 20, 30, 45, 60, 90, 120];
const ANTICIPACION: [number, string][] = [[0, "Hasta último momento"], [30, "30 minutos antes"], [60, "1 hora antes"], [120, "2 horas antes"], [240, "4 horas antes"], [720, "12 horas antes"], [1440, "1 día antes"], [2880, "2 días antes"], [10080, "1 semana antes"]];

export default async function PaginaAjustesAgenda({ params }: PageProps<"/n/[negocio]/ajustes/agenda">) {
  const { negocio } = await params;
  const { n, cobra, ss, rs, hs, bs } = await abrirAdmin(negocio, async (c) => ({ n: await verNegocio(c), cobra: !!(await verCuenta(c)), ss: await servicios(c, false), rs: await recursos(c, false), hs: await horarios(c), bs: await bloqueos(c, { desde: new Date() }) }));
  const bloqueados: BloqueoV[] = bs.map((b) => ({ id: b.id, motivo: b.motivo || "Bloqueado", quien: b.recurso ?? "Todo el negocio", cuando: cuando(b.inicio, b.fin, n.zona) }));
  const pasos = PASOS.includes(n.paso_turnos_min) ? PASOS : [...PASOS, n.paso_turnos_min].sort((a, b) => a - b);
  const antes = ANTICIPACION.some(([m]) => m === n.anticipacion_min) ? ANTICIPACION : [...ANTICIPACION, [n.anticipacion_min, `${n.anticipacion_min} minutos antes`] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <div className="columnas">
      <div className="pila amplia">
        <section className="pila" aria-labelledby="t-servicios"><h2 id="t-servicios">Servicios</h2>
          <Servicios negocio={negocio} cobra={cobra} recursos={rs} servicios={ss.map((s) => ({ ...s, precio: escribirPrecio(s.precio), sena: escribirPrecio(s.sena ?? null), resumen: [`${s.duracion_min} min`, s.precio === null ? "sin precio" : plata(s.precio), ...(s.sena ? [`seña ${plata(s.sena)}`] : [])].join(" · ") }))} />
        </section>
        <section className="pila" aria-labelledby="t-atienden"><h2 id="t-atienden">Quién atiende</h2>
          <p className="chico">Una persona, un consultorio, un box: cada uno tiene su agenda y no puede tener dos turnos a la vez.</p>
          <Atienden negocio={negocio} recursos={rs} />
        </section>
        <section className="pila" aria-labelledby="t-ritmo"><h2 id="t-ritmo">Cómo se ofrecen los turnos</h2>
          <Formulario accion={guardarRitmoAccion.bind(null, negocio)} boton="Guardar" listo="Guardado">
            <label>Empiezan cada<select name="paso" defaultValue={n.paso_turnos_min}>{pasos.map((p) => <option key={p} value={p}>{p} minutos</option>)}</select></label>
            <label>Se pueden pedir<select name="anticipacion" defaultValue={n.anticipacion_min}>{antes.map(([m, t]) => <option key={m} value={m}>{t}</option>)}</select>
              <span className="chico">Vale para el agente y para los horarios que ves libres. Desde la agenda siempre podés poner uno a mano.</span></label>
          </Formulario>
        </section>
      </div>
      <div className="pila amplia">
        <section className="pila" aria-labelledby="t-horarios"><h2 id="t-horarios">Horarios de atención</h2>
          <Horarios negocio={negocio} recursos={rs} horarios={hs.map((h) => ({ recurso_id: h.recurso_id, dia: h.dia, desde: h.desde.slice(0, 5), hasta: h.hasta.slice(0, 5) }))} />
        </section>
        <section className="pila" aria-labelledby="t-bloqueos"><h2 id="t-bloqueos">Feriados y días sin atender</h2>
          <Bloqueos negocio={negocio} recursos={rs} bloqueos={bloqueados} hoy={dia(new Date(), n.zona)} />
        </section>
      </div>
    </div>
  );
}
