import type { Metadata } from "next";
import { abrirAdmin } from "@/lib/acceso";
import { campos, etapas } from "@/lib/dominio/contactos";
import { seguimientos } from "@/lib/dominio/seguimientos";
import { Campos } from "./Campos";
import { Etapas } from "./Etapas";
import { Reglas } from "./Reglas";

export const metadata: Metadata = { title: "Etapas y seguimientos" };

export default async function AjustesEmbudo({ params }: PageProps<"/n/[negocio]/ajustes/embudo">) {
  const { negocio } = await params;
  const { es, cs, rs, enEtapa, conDato } = await abrirAdmin(negocio, async (c) => ({
    es: await etapas(c), cs: await campos(c), rs: await seguimientos(c),
    enEtapa: await c.q<{ id: string; n: number }>("select etapa_id as id, count(*) as n from contacto group by etapa_id"),
    conDato: await c.q<{ id: string; n: number }>("select f.id, count(k.id) as n from campo f left join contacto k on k.datos ? f.id::text group by f.id"),
  }));
  const cuantos = (xs: { id: string; n: number }[], id: string) => xs.find((x) => x.id === id)?.n ?? 0;
  return (
    <div className="columnas">
      <section className="pila"><h2>Etapas del embudo</h2>
        <Etapas negocio={negocio} etapas={es.map((e) => ({ id: e.id, nombre: e.nombre, tipo: e.tipo, contactos: cuantos(enEtapa, e.id), reglas: rs.filter((r) => r.etapa_id === e.id).length }))} />
      </section>
      <section className="pila"><h2>Seguimientos</h2>
        <p>Para que nadie quede olvidado: si un contacto se queda quieto en una etapa, se crea una tarea o le llega un mensaje.</p>
        <Reglas negocio={negocio} reglas={rs} etapas={es.map(({ id, nombre }) => ({ id, nombre }))} />
      </section>
      <section className="pila"><h2>Datos de cada contacto</h2>
        <p>Además de nombre, teléfono, correo y valor, lo que en tu rubro haga falta saber.</p>
        <Campos negocio={negocio} campos={cs.map((x) => ({ id: x.id, nombre: x.nombre, contactos: cuantos(conDato, x.id) }))} />
      </section>
    </div>
  );
}
