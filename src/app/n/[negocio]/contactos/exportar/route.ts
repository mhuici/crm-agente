import { notFound } from "next/navigation";
import { abrir } from "@/lib/acceso";
import { hacerCsv } from "@/lib/csv";
import { campos, contactosParaExportar, etapas } from "@/lib/dominio/contactos";
import { verNegocio } from "@/lib/dominio/negocios";
import { dia } from "@/lib/fechas";
import { mostrarTelefono } from "@/lib/telefono";

export async function GET(pedido: Request, { params }: RouteContext<"/n/[negocio]/contactos/exportar">) {
  const texto = new URL(pedido.url).searchParams.get("q") ?? "";
  const { rol, zona, es, cs, ks } = await abrir((await params).negocio, async (c) => ({ rol: c.rol, zona: (await verNegocio(c)).zona, es: await etapas(c), cs: await campos(c), ks: c.rol === "equipo" ? [] : await contactosParaExportar(c, texto) }));
  if (rol === "equipo") notFound(); // llevarse la lista entera es de quien administra
  const etapa = new Map(es.map((e) => [e.id, e.nombre]));
  // Sin el "+" los números de acá se ven limpios en la planilla y se pueden volver a importar.
  const telefono = (t: string) => t.startsWith("54") ? mostrarTelefono(t).slice(1) : mostrarTelefono(t);
  const csv = hacerCsv([
    ["Nombre", "Teléfono", "Correo", "Valor", "Etapa", ...cs.map((x) => x.nombre), "Acepta mensajes", "Cargado"],
    ...ks.map((k) => [k.nombre, k.telefono && telefono(k.telefono), k.correo, k.valor, etapa.get(k.etapa_id) ?? "", ...cs.map((x) => k.datos[x.id] ?? ""), k.acepta_mensajes ? "Sí" : "No", dia(k.creado_en, zona)]),
  ]);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contactos-${dia(new Date(), zona)}.csv"`, "Cache-Control": "no-store" } });
}
