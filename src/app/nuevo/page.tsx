import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { exigirPersona, personaActual, sinSesion, type Resultado } from "@/lib/acceso";
import { copiarNegocio, crearNegocio, esImplementador, misNegocios } from "@/lib/dominio/negocios";
import { PLANTILLAS, type ClavePlantilla } from "@/lib/dominio/plantillas";
import { ErrorNegocio } from "@/lib/errores";
import { Formulario } from "@/ui/Formulario";

export const metadata: Metadata = { title: "Nuevo negocio" };

async function crear(d: FormData): Promise<Resultado> {
  "use server";
  const p = await personaActual();
  if (!p) return sinSesion;
  const [de, clave] = String(d.get("base")).split(":");
  const nombre = String(d.get("nombre") ?? "");
  let id: string;
  try { id = de === "copia" ? await copiarNegocio(p.id, clave, nombre) : await crearNegocio(p.id, { nombre, plantilla: clave as ClavePlantilla }); }
  catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
  // El resumen de un negocio vacío dice qué falta para arrancar.
  redirect(`/n/${id}/resumen`);
}

export default async function Nuevo() {
  const p = await exigirPersona();
  if (!(await esImplementador(p.id))) notFound();
  const mios = (await misNegocios(p.id)).filter((n) => n.rol === "implementador");
  return (
    <main className="angosto">
      <Link href="/">Volver a tus negocios</Link>
      <h1>Nuevo negocio</h1>
      <Formulario accion={crear} boton="Crear negocio">
        <label>Nombre<input name="nombre" required maxLength={80} /></label>
        <label>Empezar desde
          <select name="base">
            <optgroup label="Una plantilla">{Object.entries(PLANTILLAS).map(([k, t]) => <option key={k} value={`plantilla:${k}`}>{t.rubro || "Otro rubro"}</option>)}</optgroup>
            {mios.length > 0 && <optgroup label="Una copia">{mios.map((n) => <option key={n.id} value={`copia:${n.id}`}>{n.nombre}</option>)}</optgroup>}
          </select>
          {mios.length > 0 && <span className="chico">Una copia lleva etapas, datos y seguimientos. Los que mandan mensajes llegan pausados, y los que nombran un precio no se copian. No lleva servicios, precios, horarios, contactos ni chats.</span>}
        </label>
      </Formulario>
    </main>
  );
}
