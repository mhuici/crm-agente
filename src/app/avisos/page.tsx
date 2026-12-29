import type { Metadata } from "next";
import Link from "next/link";
import { exigirPersona } from "@/lib/acceso";
import { DESDE, HASTA } from "@/lib/avisos/avisar";
import { claves } from "@/lib/avisos/push";
import { misNegocios } from "@/lib/dominio/negocios";
import { Avisos } from "./Avisos";

export const metadata: Metadata = { title: "Avisos" };

export default async function PaginaAvisos() {
  const p = await exigirPersona(), ns = await misNegocios(p.id), clave = claves()?.publica;
  return (
    <>
      <header className="franja"><div className="ancho"><div className="fila"><h1>Avisos</h1><Link href="/">Tus negocios</Link></div><p>Para enterarte cuando alguien te necesita, aunque no estés mirando el CRM.</p></div></header>
      <main className="ancho columnas">
        <section className="pila"><h2>En este aparato</h2>
          {!clave ? <p className="zona">Los avisos todavía no están configurados en el servidor. Pedíselo a quien instaló el CRM: los pasos están en la guía de avisos. Todo lo demás anda igual.</p>
            : !ns.length ? <p className="vacio">Todavía no estás en ningún negocio.</p> : <Avisos clave={clave} negocios={ns.map(({ id, nombre }) => ({ id, nombre }))} />}
        </section>
        <section className="pila"><h2>Cuándo te avisa</h2>
          <ul className="pila" style={{ paddingLeft: 20 }}>
            <li>Cuando el agente frena porque hace falta una persona.</li>
            <li>Cuando un cliente vuelve a escribir en una charla que lleva una persona, o con el agente apagado. Avisa por el primer mensaje sin leer, no por cada uno.</li>
            <li>Si pasó media hora y nadie lo miró: un recordatorio, entre las {DESDE} y las {HASTA}, con todo junto.</li>
          </ul>
          <p>El aviso dice de qué negocio es y que alguien espera. No muestra quién es ni qué escribió. Al tocarlo se abre la charla.</p>
          <p>Se prenden en cada aparato por separado. Si tocás Salir, ese aparato deja de avisar.</p>
          <details><summary style={{ minHeight: 44, paddingBlock: 10, cursor: "pointer" }}>¿No te llega ninguno?</summary><ul className="pila" style={{ padding: "4px 0 0 20px" }}>
            <li>Mandate uno de prueba con el botón de esta pantalla.</li>
            <li>Fijate que el teléfono no esté en “No molestar” o en un modo de concentración.</li>
            <li>En Android: Ajustes, Notificaciones, y que el navegador tenga permiso. Si tenés ahorro de batería, puede demorarlos.</li>
            <li>En la computadora, el navegador tiene que estar abierto, aunque sea sin ninguna ventana del CRM.</li>
          </ul></details>
        </section>
      </main>
    </>
  );
}
