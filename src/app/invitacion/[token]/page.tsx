import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirPersona, personaActual, type Resultado } from "@/lib/acceso";
import { aceptarInvitacion, verInvitacion } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { Formulario } from "@/ui/Formulario";

export const metadata: Metadata = { title: "Invitación", referrer: "no-referrer" };
const ROLES: Record<string, string> = { implementador: "a administrarlo", duenio: "como responsable del negocio", equipo: "como parte del equipo" };

export default async function Invitacion({ params }: PageProps<"/invitacion/[token]">) {
  const { token } = await params;
  const i = await verInvitacion(token);
  if (!i) return <main className="angosto"><h1>La invitación venció</h1><p>También puede ser que ya se haya usado. Pedí una nueva a quien te la mandó.</p><Link href="/">Ir al inicio</Link></main>;
  const p = await personaActual();
  const siguiente = `/invitacion/${token}`;

  async function aceptar(): Promise<Resultado> {
    "use server";
    let id: string;
    try { id = await aceptarInvitacion((await exigirPersona()).id, token); } catch (e) { if (e instanceof ErrorNegocio) return { ok: false, error: e.message }; throw e; }
    redirect(`/n/${id}`);
  }
  return (
    <main className="angosto">
      <h1>Te invitaron a {i.negocio}</h1>
      <p>Vas a entrar {ROLES[i.rol]}.</p>
      {p ? <><p className="chico">Entraste con {p.correo}.</p><Formulario accion={aceptar} boton="Aceptar invitación" /></>
        : <><p>Primero creá tu cuenta o entrá con la que ya tengas.</p><Link className="boton primario" href={`/registro?siguiente=${encodeURIComponent(siguiente)}`}>Crear cuenta</Link><Link className="boton" href={`/entrar?siguiente=${encodeURIComponent(siguiente)}`}>Ya tengo cuenta</Link></>}
    </main>
  );
}
