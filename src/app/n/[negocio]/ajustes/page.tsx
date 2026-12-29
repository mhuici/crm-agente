import type { Metadata } from "next";
import { abrirAdmin } from "@/lib/acceso";
import { miembros, verNegocio } from "@/lib/dominio/negocios";
import { Formulario } from "@/ui/Formulario";
import { guardarAbono, guardarNegocio, sacarMiembro } from "./acciones";
import { Invitar } from "./Invitar";

export const metadata: Metadata = { title: "Ajustes" };
const ROLES: Record<string, string> = { implementador: "Implementador", duenio: "Responsable", equipo: "Equipo" };

export default async function PaginaAjustes({ params }: PageProps<"/n/[negocio]/ajustes">) {
  const { negocio } = await params;
  const { n, gente, abono, implementa, yo } = await abrirAdmin(negocio, async (c) => ({
    n: await verNegocio(c), gente: await miembros(c), implementa: c.rol === "implementador", yo: c.usuarioId,
    abono: (await c.q<{ monto: number }>("select monto from abono"))[0]?.monto,
  }));
  return (
    <div className="columnas">
      <section className="pila"><h2>El negocio</h2>
        <Formulario accion={guardarNegocio.bind(null, negocio)} boton="Guardar" listo="Guardado">
          <label>Nombre<input name="nombre" defaultValue={n.nombre} required maxLength={80} /></label>
          <label>Rubro<input name="rubro" defaultValue={n.rubro} maxLength={80} /></label>
        </Formulario>
        {implementa && <Formulario accion={guardarAbono.bind(null, negocio)} boton="Guardar abono" listo="Guardado">
          <label>Lo que le cobrás por mes<input name="monto" type="number" min={0} step="1" defaultValue={abono ?? ""} /><span className="chico">En pesos. Lo ve solo quien implementa.</span></label>
        </Formulario>}
      </section>
      <section className="pila"><h2>Quiénes entran</h2>
        <ul className="lista">{gente.map((m) => <li key={m.usuario_id}><span>{m.nombre}<br /><span className="chico">{m.correo} · {ROLES[m.rol]}</span></span>
          {m.usuario_id !== yo && (implementa || m.rol !== "implementador") && <Formulario accion={sacarMiembro.bind(null, negocio, m.usuario_id)} boton="Sacar" peligro />}</li>)}</ul>
        <Invitar negocio={negocio} implementa={implementa} />
      </section>
    </div>
  );
}
