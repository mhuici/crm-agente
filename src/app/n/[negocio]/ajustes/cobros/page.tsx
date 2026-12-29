import type { Metadata } from "next";
import Link from "next/link";
import { abrirAdmin } from "@/lib/acceso";
import { servicios } from "@/lib/dominio/agenda";
import { verCuenta } from "@/lib/dominio/cobros";
import { plata } from "@/lib/fechas";
import { enEspera } from "@/lib/mercadopago/cuenta";
import { Formulario } from "@/ui/Formulario";
import { Copiar } from "../whatsapp/Copiar";
import s from "../whatsapp/whatsapp.module.css";
import { conectarCuenta, cambiarEspera } from "./acciones";
import { Desconectar } from "./Desconectar";

export const metadata: Metadata = { title: "Cobros" };

const ESPERAS: [number, string][] = [[15, "15 minutos"], [30, "30 minutos"], [60, "1 hora"], [120, "2 horas"], [180, "3 horas"], [360, "6 horas"], [720, "12 horas"], [1440, "24 horas"]];

export default async function Cobros({ params }: PageProps<"/n/[negocio]/ajustes/cobros">) {
  const { negocio } = await params;
  // A la pantalla va solo lo que se muestra: las claves no salen de la base.
  const d = await abrirAdmin(negocio, async (c) => ({ cuenta: await verCuenta(c), esperan: await enEspera(c), conSena: (await servicios(c)).filter((x) => x.sena) }));
  const direccion = `${process.env.BETTER_AUTH_URL?.replace(/\/+$/, "") ?? ""}/api/mercadopago/${negocio}`;
  const espera = d.cuenta?.minutos_espera ?? 60;
  const esperas = ESPERAS.some(([m]) => m === espera) ? ESPERAS : [...ESPERAS, [espera, `${espera} minutos`] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <div className="columnas">
      <div className="pila amplia">
        <section className="pila"><h2>Cobrar la seña con Mercado Pago</h2>
          {d.cuenta ? <>
            <dl className={s.datos}><dt>La plata va a la cuenta de</dt><dd><strong>{d.cuenta.nombre}</strong></dd><dt>Esperando la seña ahora</dt><dd>{d.esperan === 1 ? "1 turno" : `${d.esperan} turnos`}</dd></dl>
            <Desconectar negocio={negocio} nombre={d.cuenta.nombre} esperan={d.esperan} />
            <details className={s.clave}><summary>Cambiar las claves</summary>
              <Formulario accion={conectarCuenta.bind(null, negocio)} boton="Comprobar y guardar" listo="Guardadas" limpiar><Claves /></Formulario>
            </details>
          </> : <>
            <p>El agente guarda el lugar, manda el enlace de pago y confirma el turno solo cuando entra la plata. Va directo a la cuenta de Mercado Pago del negocio.</p>
            <Formulario accion={conectarCuenta.bind(null, negocio)} boton="Comprobar y conectar"><Claves /></Formulario>
          </>}
        </section>
        {d.cuenta && <>
          <section className="pila"><h2>Cuánto se guarda el lugar</h2>
            <Formulario accion={cambiarEspera.bind(null, negocio)} boton="Guardar" listo="Guardado">
              <label>Tiempo para pagar<select name="minutos" defaultValue={espera}>{esperas.map(([m, t]) => <option key={m} value={m}>{t}</option>)}</select>
                <span className="chico">Si no paga en ese tiempo, el lugar se libera. Nunca se guarda más allá de la hora del turno. Vale para los turnos nuevos.</span></label>
            </Formulario>
          </section>
          <section className="pila"><h2>Servicios con seña</h2>
            {d.conSena.length ? <ul className="lista">{d.conSena.map((x) => <li key={x.id}><span>{x.nombre}</span><strong>{plata(x.sena!)}</strong></li>)}</ul> : <p className="zona">Ningún servicio tiene seña todavía: el agente reserva sin pedirla.</p>}
            <p><Link href={`/n/${negocio}/ajustes/agenda`}>{d.conSena.length ? "Cambiar las señas" : "Cargar la seña de un servicio"}</Link></p>
          </section>
        </>}
      </div>
      <section className="pila"><h2>Pasos en Mercado Pago</h2>
        <ol className={s.pasos}>
          <li>Entrá a <strong>mercadopago.com.ar/developers</strong> con la cuenta del negocio y abrí <strong>Tus integraciones</strong>.</li>
          <li>Tocá <strong>Crear aplicación</strong>. Ponele un nombre y elegí cobros online con <strong>Checkout Pro</strong>.</li>
          <li>Adentro de la aplicación, en <strong>Credenciales de producción</strong>, completá lo que pide y activalas. Copiá el <strong>Access Token</strong>: empieza con APP_USR-.</li>
          <li>En <strong>Webhooks</strong>, tocá Configurar notificaciones y pegá esta dirección como <strong>URL de producción</strong>.<Copiar texto={direccion} etiqueta="Dirección para los avisos de pago" /></li>
          <li>Ahí mismo marcá los eventos <strong>Pagos</strong> y <strong>Contracargos</strong>, y guardá. Sin esto el turno no se confirma en el momento.</li>
          <li>Al guardar aparece la <strong>clave secreta</strong>. Copiala, y pegá las dos claves en el formulario.</li>
          <li>Ponele la seña a cada servicio y probá con un turno tuyo antes de usarlo con clientes.</li>
        </ol>
        <p className="chico">El CRM no toca la plata ni la devuelve. Las devoluciones se hacen desde Mercado Pago.</p>
      </section>
    </div>
  );
}

const Claves = () => <>
  <label>Access Token<input name="token" type="password" autoComplete="off" required maxLength={1100} /></label>
  <label>Clave secreta de los avisos<input name="firma" type="password" autoComplete="off" required maxLength={600} /><span className="chico">Las dos se guardan cifradas y no se vuelven a mostrar.</span></label>
</>;
