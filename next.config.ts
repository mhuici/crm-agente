import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["pg"],
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
    ] },
    // Lo que mandan los clientes: aunque alguien lo abra suelto, no puede correr nada. Va acá porque estas cabeceras les ganan a las de la ruta.
    { source: "/n/:negocio/chats/adjunto/:mensaje", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox" }] }];
  },
};

export default nextConfig;
