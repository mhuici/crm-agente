// Muestra los avisos que manda el servidor (src/lib/avisos). No guarda nada ni cambia cómo se cargan las páginas.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const propia = (ruta) => { try { const u = new URL(ruta, self.location.origin); return u.origin === self.location.origin ? u : new URL("/", self.location.origin); } catch { return new URL("/", self.location.origin); } };
const mismaCharla = (a, b) => b.searchParams.has("contacto") && a.pathname === b.pathname && a.searchParams.get("contacto") === b.searchParams.get("contacto");
const ventanas = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (e) => e.waitUntil((async () => {
  let d = {};
  try { d = e.data.json(); } catch { /* se muestra igual: un aviso que no se ve hace que el navegador los apague */ }
  const ir = propia(d.ir || "/"), mirando = (await ventanas()).some((v) => v.focused && mismaCharla(new URL(v.url), ir));
  const tag = d.tema || "crm";
  await self.registration.showNotification(d.titulo || "CRM", { body: d.texto || "Alguien espera una respuesta.", tag, renotify: !mirando, silent: mirando, icon: "/icono-192.png", badge: "/insignia-96.png", lang: "es-AR", data: { ir: ir.href } });
  // Ya la tiene adelante: se muestra sin sonido, porque es obligatorio, y se va.
  if (mirando) for (const n of await self.registration.getNotifications({ tag })) n.close();
})()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ir = propia(e.notification.data?.ir || "/");
  e.waitUntil((async () => {
    // No se cambia de página una ventana abierta: podría haber un mensaje a medio escribir.
    const abierta = (await ventanas()).find((v) => v.url === ir.href || mismaCharla(new URL(v.url), ir));
    if (abierta) await abierta.focus(); else await self.clients.openWindow(ir.href);
  })());
});
