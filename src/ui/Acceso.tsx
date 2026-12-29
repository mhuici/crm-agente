"use client";
import { createAuthClient } from "better-auth/react";
import Link from "next/link";
import { Formulario } from "./Formulario";

const cliente = createAuthClient({ basePath: "/api/acceso" });
const ERRORES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "El correo o la contraseña no coinciden.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Ya hay una cuenta con ese correo. Entrá con tu contraseña.",
  PASSWORD_TOO_SHORT: "La contraseña tiene que tener al menos 10 caracteres.",
  INVALID_EMAIL: "Ese correo no parece válido.",
  INVALID_TOKEN: "Este enlace venció, ya se usó o está incompleto. Pedile otro a quien te instaló el CRM.",
};
const mensaje = (e: { code?: string; status: number }) => e.status === 429 ? "Demasiados intentos. Esperá un minuto y probá de nuevo." : ERRORES[e.code ?? ""] ?? "No se pudo entrar. Probá de nuevo.";

/** `siguiente` ya viene validado por la página: siempre es una ruta de este sitio. */
export function Acceso({ nueva, siguiente }: { nueva?: boolean; siguiente: string }) {
  const q = siguiente === "/" ? "" : `?siguiente=${encodeURIComponent(siguiente)}`;
  return (
    <>
      <Formulario boton={nueva ? "Crear cuenta" : "Entrar"} accion={async (d) => {
        const v = (k: string) => String(d.get(k) ?? "");
        const { error } = nueva
          ? await cliente.signUp.email({ name: v("nombre").trim(), email: v("correo").trim(), password: v("clave") })
          : await cliente.signIn.email({ email: v("correo").trim(), password: v("clave") });
        if (error) return { ok: false, error: mensaje(error) };
        window.location.assign(siguiente);
      }}>
        {nueva && <label>Nombre<input name="nombre" autoComplete="name" required maxLength={80} /></label>}
        <label>Correo<input name="correo" type="email" autoComplete="email" required /></label>
        <label>Contraseña<input name="clave" type="password" autoComplete={nueva ? "new-password" : "current-password"} required minLength={nueva ? 10 : undefined} />{nueva && <span className="chico">Al menos 10 caracteres.</span>}</label>
      </Formulario>
      <p>{nueva ? <>¿Ya tenés cuenta? <Link href={`/entrar${q}`}>Entrar</Link></> : <>¿Es la primera vez? <Link href={`/registro${q}`}>Crear cuenta</Link></>}</p>
      {!nueva && <p className="chico">Si te olvidaste la contraseña, quien te instaló el CRM te manda un enlace para elegir otra.</p>}
    </>
  );
}

/** El permiso viene después del # para que no quede en los registros del servidor. */
export function NuevaClave() {
  return (
    <Formulario boton="Guardar" accion={async (d) => {
      const clave = String(d.get("clave") ?? "");
      if (clave !== String(d.get("otra") ?? "")) return { ok: false, error: "Las dos contraseñas no son iguales." };
      const { error } = await cliente.resetPassword({ newPassword: clave, token: window.location.hash.slice(1) || "-" });
      if (error) return { ok: false, error: mensaje(error) };
      window.location.assign("/entrar");
    }}>
      <label>Contraseña nueva<input name="clave" type="password" autoComplete="new-password" required minLength={10} /><span className="chico">Al menos 10 caracteres.</span></label>
      <label>Repetila<input name="otra" type="password" autoComplete="new-password" required minLength={10} /></label>
      <p className="chico">Se cierra la sesión en todos los aparatos donde habías entrado.</p>
    </Formulario>
  );
}

// Al salir, este aparato deja de avisar: puede ser una computadora compartida.
const apagarAvisos = async () => { try { await (await (await navigator.serviceWorker?.getRegistration("/"))?.pushManager?.getSubscription())?.unsubscribe(); } catch { /* no estaban prendidos */ } };
export function Salir() {
  return <button type="button" className="texto" style={{ color: "inherit" }} onClick={async () => { await apagarAvisos(); await cliente.signOut(); window.location.assign("/entrar"); }}>Salir</button>;
}
