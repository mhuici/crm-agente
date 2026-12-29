import type { MetadataRoute } from "next";

/** Lo que hace falta para agregar el CRM a la pantalla de inicio. En iPhone, sin esto no hay avisos. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", start_url: "/", scope: "/", display: "standalone", lang: "es-AR", name: "CRM con agente", short_name: "CRM", background_color: "#ffffff", theme_color: "#1240e0",
    icons: [{ src: "/icono-192.png", sizes: "192x192", type: "image/png" }, { src: "/icono-512.png", sizes: "512x512", type: "image/png" }, { src: "/icono-recorte-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
  };
}
