/** Vuelve a pedir la página si el servidor contesta y la sesión sigue abierta. Si no, `refresh` la cambiaría por la de error del navegador o por Entrar, con lo que se estaba escribiendo. */
export async function ponerAlDia(negocio: string, router: { refresh: () => void }): Promise<"bien" | "sin_red" | "sin_sesion"> {
  if (!navigator.onLine) return "sin_red";
  const r = await fetch(`/n/${negocio}/chats/esperando`, { cache: "no-store" }).catch(() => null);
  // 404: lo sacaron del negocio. Tampoco tiene que seguir viendo lo de antes.
  if (r?.ok || r?.status === 404) { router.refresh(); return "bien"; }
  return r?.status === 401 ? "sin_sesion" : "sin_red";
}
