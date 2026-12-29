// Lo que hay que preguntarle a este navegador. Solo se usa en la pantalla.
const igual = (a: ArrayBuffer | null | undefined, clave: string) => !!a && btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === clave;

export const puedeAvisar = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** iPad se presenta como Mac: se lo distingue porque se toca. */
export const esIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

/** Null si los avisos no están prendidos acá, o si se prendieron con una clave del servidor que ya cambió. */
export async function suscripcionDeAca(clave: string): Promise<PushSubscription | null> {
  if (!puedeAvisar() || Notification.permission !== "granted") return null;
  const s = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  return s && igual(s.options.applicationServerKey, clave) ? s : null;
}
/** Hay que llamarla desde un toque: los navegadores no dejan pedir permiso de otra manera. */
export async function suscribir(clave: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const r = await navigator.serviceWorker.ready, vieja = await r.pushManager.getSubscription();
  if (vieja && igual(vieja.options.applicationServerKey, clave)) return vieja;
  await vieja?.unsubscribe();
  const crudo = atob(clave.replace(/-/g, "+").replace(/_/g, "/"));
  return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(crudo, (x) => x.charCodeAt(0)) });
}
