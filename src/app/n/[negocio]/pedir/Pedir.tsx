"use client";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { deshacerPedido } from "./acciones";
import type { RespuestaPedido } from "./route";
import estilos from "./pedir.module.css";

type Salida = { tipo: "trabajando" } | { tipo: "aviso"; texto: string } | { tipo: "listo"; texto: string; hecho: string[]; pedidoId: string; deshacer: "se puede" | "un momento" | "hecho"; error?: string };

/** La barra para pedirle cosas al agente. El layout la muestra en todas las pantallas del negocio. */
export function Pedir({ negocio, sugerencias, largo }: { negocio: string; sugerencias: string[]; largo: number }) {
  const router = useRouter();
  const enEmbudo = usePathname() === `/n/${negocio}/embudo`;
  const caja = useRef<HTMLInputElement>(null);
  const previos = useRef<{ pedido: string; respuesta: string }[]>([]);
  const [texto, setTexto] = useState("");
  const [salida, setSalida] = useState<Salida | null>(null);
  const ocupado = salida?.tipo === "trabajando";

  async function pedir() {
    const pedido = texto.trim();
    if (!pedido || ocupado) return;
    setSalida({ tipo: "trabajando" });
    let r: RespuestaPedido;
    try {
      const x = await fetch(`/n/${negocio}/pedir`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pedido, previos: previos.current }) });
      r = await x.json();
    } catch {
      // El servidor pudo haber terminado igual: que no lo pida dos veces sin mirar.
      setSalida({ tipo: "aviso", texto: "Se cortó la conexión. Antes de pedirlo de nuevo, fijate en Historial si llegó a hacer algo." });
      router.refresh();
      return;
    }
    if (!r.ok) return setSalida({ tipo: "aviso", texto: r.error });
    const respuesta = [r.texto, ...r.hecho.map((h) => `- ${h}`)].join("\n");
    previos.current = [...previos.current, { pedido: pedido.slice(0, 600), respuesta: respuesta.slice(0, 1200) }].slice(-4);
    if (!r.cortado) setTexto("");
    setSalida({ tipo: "listo", texto: r.texto, hecho: r.hecho, pedidoId: r.pedidoId, deshacer: "se puede" });
    if (r.hecho.length) router.refresh();
  }

  async function deshacer(s: Extract<Salida, { tipo: "listo" }>) {
    setSalida({ ...s, deshacer: "un momento", error: undefined });
    const r = await deshacerPedido(negocio, s.pedidoId).catch(() => ({ ok: false as const, error: "No se pudo deshacer. Probá de nuevo desde Historial." }));
    // Sin esto el agente seguiría creyendo que lo que hizo está en pie.
    if (r.ok) previos.current = previos.current.map((p, i) => (i === previos.current.length - 1 ? { ...p, respuesta: `${p.respuesta} (La persona deshizo esto.)` } : p));
    setSalida((a) => (a?.tipo === "listo" && a.pedidoId === s.pedidoId ? { ...s, deshacer: r.ok ? "hecho" : "se puede", error: r.ok ? undefined : r.error } : a));
  }

  return (
    <div className={estilos.barra}>
      <form className={estilos.caja} onSubmit={(e) => { e.preventDefault(); void pedir(); }}>
        <input ref={caja} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Pedile al agente" placeholder="Pedile algo al agente" autoComplete="off" enterKeyHint="send" maxLength={largo} readOnly={ocupado} />
        <button disabled={ocupado}>{ocupado ? "Haciéndolo…" : "Hacelo"}</button>
      </form>
      {!salida && <div className={estilos.sugerencias} data-embudo={enEmbudo} role="group" aria-label="Ideas para pedirle">
        {sugerencias.map((s) => <button key={s} type="button" onClick={() => { setTexto(s); caja.current?.focus(); }}>{s.replace(/ $/, "…")}</button>)}
      </div>}
      <div role="status" className={salida ? estilos.salida : undefined}>
        {salida?.tipo === "trabajando" && <p className={estilos.trabajando}><span aria-hidden="true" />Trabajando en eso. Puede tardar un rato; podés seguir usando el CRM.</p>}
        {salida?.tipo === "aviso" && <p>{salida.texto}</p>}
        {salida?.tipo === "listo" && <>
          <p className={estilos.respuesta}>{salida.texto}</p>
          {salida.hecho.length > 0 && <ul className={salida.deshacer === "hecho" ? estilos.deshecho : undefined}>{salida.hecho.map((h, i) => <li key={i}>{h}</li>)}</ul>}
          {salida.deshacer === "hecho" && <p>Listo, quedó todo como estaba antes.</p>}
          {salida.error && <p>{salida.error}</p>}
        </>}
      </div>
      {salida && !ocupado && <div className={estilos.botones}>
        {salida.tipo === "listo" && salida.hecho.length > 0 && salida.deshacer !== "hecho" && <button type="button" disabled={salida.deshacer === "un momento"} onClick={() => void deshacer(salida)}>{salida.deshacer === "un momento" ? "Deshaciendo…" : "Deshacer"}</button>}
        <button type="button" onClick={() => { setSalida(null); caja.current?.focus(); }}>Cerrar</button>
      </div>}
    </div>
  );
}
