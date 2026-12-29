"use client";
import { useEffect, useState, useTransition } from "react";
import type { Resultado } from "@/lib/acceso";
import { guardarAvisos, probar, verAvisos } from "./acciones";
import { esIphone, puedeAvisar, suscribir, suscripcionDeAca } from "./aparato";

type Estado = "mirando" | "sin_soporte" | "iphone" | "bloqueado" | "apagado" | "prendido";
const SIN_CONEXION = "No pudimos conectarnos. Fijate si tenés internet y probá de nuevo.";
const datos = (s: PushSubscription) => { const j = s.toJSON(); return { direccion: s.endpoint, clave: j.keys?.p256dh ?? "", secreto: j.keys?.auth ?? "" }; };

export function Avisos({ clave, negocios }: { clave: string; negocios: { id: string; nombre: string }[] }) {
  const [estado, setEstado] = useState<Estado>("mirando"), [elegidos, setElegidos] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null), [ocupado, empezar] = useTransition();

  useEffect(() => {
    let vivo = true;
    (async (): Promise<[Estado, string[]]> => {
      if (!puedeAvisar()) return [esIphone() ? "iphone" : "sin_soporte", []];
      if (Notification.permission === "denied") return ["bloqueado", []];
      const s = await suscripcionDeAca(clave), ids = s ? await verAvisos(s.endpoint) : [];
      return [ids.length ? "prendido" : "apagado", ids];
    })().catch((): [Estado, string[]] => ["apagado", []]).then(([e, ids]) => { if (vivo) { setEstado(e); setElegidos(ids); } });
    return () => { vivo = false; };
  }, [clave]);

  const correr = (fn: () => Promise<Resultado<void>>, listo?: string) => empezar(async () => {
    let r: Resultado<void>;
    try { r = await fn(); } catch { r = { ok: false, error: SIN_CONEXION }; }
    setAviso(r.ok ? (listo ? { ok: true, texto: listo } : null) : { ok: false, texto: r.error });
  });
  const prender = () => correr(async () => {
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted") { if (permiso === "denied") setEstado("bloqueado"); return { ok: false, error: "Sin tu permiso no podemos avisarte." }; }
    let s: PushSubscription;
    try { s = await suscribir(clave); } catch { return { ok: false, error: "Este navegador no dejó prender los avisos. Fijate si tenés internet, o probá con Chrome, Edge, Firefox o Safari." }; }
    const todos = negocios.map((n) => n.id), r = await guardarAvisos(datos(s), todos);
    if (r.ok) { setElegidos(todos); setEstado("prendido"); }
    return r;
  }, "Listo. Mandate uno de prueba para ver cómo llega.");
  const conSuscripcion = async (fn: (s: PushSubscription) => Promise<Resultado<void>>): Promise<Resultado<void>> => {
    const s = await suscripcionDeAca(clave);
    if (s) return fn(s);
    setEstado("apagado");
    return { ok: false, error: "Los avisos se apagaron en este aparato. Volvé a prenderlos." };
  };
  const elegir = (id: string, si: boolean) => {
    const antes = elegidos, ahora = si ? [...elegidos, id] : elegidos.filter((x) => x !== id);
    setElegidos(ahora);
    correr(async () => { const r = await conSuscripcion((s) => guardarAvisos(datos(s), ahora)).catch((): Resultado<void> => ({ ok: false, error: SIN_CONEXION })); if (!r.ok) setElegidos(antes); return r; }, "Guardado.");
  };
  const apagar = () => correr(() => conSuscripcion(async (s) => {
    const r = await guardarAvisos(datos(s), []);
    if (r.ok) { await s.unsubscribe().catch(() => {}); setEstado("apagado"); setElegidos([]); }
    return r;
  }), "Apagados en este aparato.");

  return (
    <div className="pila">
      {estado === "mirando" && <p className="chico" role="status">Fijándonos cómo está este aparato…</p>}
      {estado === "sin_soporte" && <p className="zona">Este navegador no puede recibir avisos. Abrí el CRM con Chrome, Edge, Firefox o Safari, y que no sea en una ventana de incógnito.</p>}
      {estado === "iphone" && <div className="zona pila"><p><strong>En iPhone y iPad los avisos llegan solo si agregás el CRM a la pantalla de inicio.</strong> Hace falta iOS 16.4 o más nuevo.</p>
        <ol style={{ paddingLeft: 20 }}><li>Abrí esta página en Safari.</li><li>Tocá Compartir y después “Agregar a Inicio”. Si aparece “Abrir como app web”, dejalo activado.</li><li>Tocá Agregar.</li><li>Abrí el CRM desde el ícono nuevo, entrá con tu cuenta y volvé a esta pantalla, en Avisos.</li></ol></div>}
      {estado === "bloqueado" && <div className="zona pila"><p><strong>Los avisos están bloqueados para este sitio.</strong> Se cambia en el navegador, no desde acá.</p>
        <p>En Chrome o Edge: tocá el ícono a la izquierda de la dirección, entrá en los permisos del sitio y permití las notificaciones. En iPhone: Ajustes, Notificaciones, CRM. Después volvé a cargar esta página.</p></div>}
      {estado === "apagado" && <><p>Este aparato no te está avisando.</p><div><button type="button" className="primario" disabled={ocupado} onClick={prender}>{ocupado ? "Un momento…" : "Prender avisos en este aparato"}</button></div></>}
      {estado === "prendido" && <>
        <p><strong className="bien">Este aparato te avisa.</strong> Elegí de qué negocios:</p>
        <fieldset aria-label="Negocios de los que te avisa">{negocios.map((n) => <label key={n.id} className="linea"><input type="checkbox" checked={elegidos.includes(n.id)} disabled={ocupado} onChange={(e) => elegir(n.id, e.target.checked)} />{n.nombre}</label>)}</fieldset>
        {!elegidos.length && <p>No hay ninguno elegido: no te va a llegar nada.</p>}
        <div className="fila" style={{ justifyContent: "start" }}>
          <button type="button" disabled={ocupado || !elegidos.length} onClick={() => correr(() => conSuscripcion((s) => probar(s.endpoint)), "Mandado. Tiene que llegar en unos segundos.")}>Mandarme uno de prueba</button>
          <button type="button" className="peligro" disabled={ocupado} onClick={apagar}>Apagar en este aparato</button>
        </div>
      </>}
      <p role="status">{aviso && <span className={aviso.ok ? "bien" : "error"}>{aviso.texto}</span>}</p>
    </div>
  );
}
