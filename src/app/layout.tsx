import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

const texto = Inter({ subsets: ["latin"], variable: "--fuente-texto" });
const titulos = Space_Grotesk({ subsets: ["latin"], variable: "--fuente-titulos", weight: ["500", "600"] });

export const metadata: Metadata = { title: { default: "CRM con agente", template: "%s · CRM con agente" }, robots: { index: false } };
export const viewport: Viewport = { themeColor: "#1240e0" };

export default function Raiz({ children }: { children: React.ReactNode }) {
  return <html lang="es-AR" className={`${texto.variable} ${titulos.variable}`}><body>{children}</body></html>;
}
