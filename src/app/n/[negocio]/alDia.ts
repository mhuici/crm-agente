/** Vuelve a pedir la página si el servidor contesta y la sesión sigue abierta. Si no, `refresh` la cambiaría por la de error del navegador o por Entrar, con lo que se estaba escribiendo. */
export async function ponerAlDia(negocio: string, router: { refresh: () => void }) {
  if (!navigator.onLine) return;
  const r = await fetch(`/n/${negocio}/chats/esperando`, { cache: "no-store" }).catch(() => null);
  if (r?.ok) router.refresh();
}
