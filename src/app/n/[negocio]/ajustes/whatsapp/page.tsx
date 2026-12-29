import type { Metadata } from "next";
import { abrirAdmin } from "@/lib/acceso";
import { verNegocio } from "@/lib/dominio/negocios";
import { fechaCorta } from "@/lib/fechas";
import { canalActual } from "@/lib/whatsapp/canal";
import { Formulario } from "@/ui/Formulario";
import { conectarNumero } from "./acciones";
import { Copiar } from "./Copiar";
import { Desconectar } from "./Desconectar";
import s from "./whatsapp.module.css";

export const metadata: Metadata = { title: "WhatsApp" };

export default async function WhatsApp({ params }: PageProps<"/n/[negocio]/ajustes/whatsapp">) {
  const { negocio } = await params;
  // A la pantalla va solo lo que se muestra: la clave no sale de acá.
  const d = await abrirAdmin(negocio, async (c) => {
    const g = await canalActual(c);
    const [{ ultimo }] = await c.q<{ ultimo: Date | null }>("select max(ultimo_cliente_en) as ultimo from conversacion where canal_id = $1", [g?.id ?? null]);
    return { zona: (await verNegocio(c)).zona, canal: g && { numero: g.numero, numero_id: g.numero_id, cuenta_id: g.cuenta_id }, ultimo };
  });
  const direccion = `${process.env.BETTER_AUTH_URL?.replace(/\/+$/, "") ?? ""}/api/whatsapp`;
  const falta = ["WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"].filter((k) => !process.env[k]);
  return (
    <div className="columnas">
      <section className="pila"><h2>WhatsApp</h2>
        {falta.length > 0 && <p className="zona error">Falta configurar {falta.join(" y ")} en el servidor. Hasta entonces no entra ningún mensaje.</p>}
        {d.canal ? <>
          <dl className={s.datos}><dt>Número conectado</dt><dd><strong>{d.canal.numero}</strong></dd><dt>Último mensaje recibido</dt><dd>{d.ultimo ? fechaCorta(d.ultimo, d.zona) : "Ninguno todavía. Mandale un mensaje desde tu teléfono para probar."}</dd></dl>
          <Desconectar negocio={negocio} numero={d.canal.numero} />
          <details className={s.clave}><summary>Cambiar la clave</summary>
            <Formulario accion={conectarNumero.bind(null, negocio)} boton="Comprobar y guardar" listo="Guardada" limpiar>
              <input type="hidden" name="numero_id" value={d.canal.numero_id} /><input type="hidden" name="cuenta_id" value={d.canal.cuenta_id} />
              <Clave etiqueta="Clave nueva" />
            </Formulario>
          </details>
        </> : <>
          <p>Conectá el número del negocio para que los mensajes entren acá y el agente los conteste. Los tres datos salen de Meta: están en los pasos.</p>
          <Formulario accion={conectarNumero.bind(null, negocio)} boton="Comprobar y conectar">
            <label>Id del número<input name="numero_id" inputMode="numeric" autoComplete="off" required maxLength={40} /><span className="chico">Meta lo llama “Phone number ID”. No es el teléfono.</span></label>
            <label>Id de la cuenta de WhatsApp<input name="cuenta_id" inputMode="numeric" autoComplete="off" required maxLength={40} /><span className="chico">“WhatsApp Business Account ID”.</span></label>
            <Clave etiqueta="Clave" />
            <label>PIN de 6 números<input name="pin" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" title="6 números" /><span className="chico">Solo si el número todavía no está registrado. Lo elegís vos: anotalo.</span></label>
          </Formulario>
        </>}
      </section>
      <section className="pila"><h2>Pasos en Meta</h2>
        <ol className={s.pasos}>
          <li>Entrá a <strong>developers.facebook.com</strong> y creá una app con WhatsApp. Una sola app sirve para todos los números que tengas en tu cuenta de Meta.</li>
          <li>En WhatsApp, Configuración, pegá esta dirección como <strong>Callback URL</strong> y, como <strong>Verify token</strong>, la palabra de verificación que eligió quien instaló el CRM (la guardó como WHATSAPP_VERIFY_TOKEN).<Copiar texto={direccion} etiqueta="Dirección para los avisos" /></li>
          <li>Ahí mismo, suscribite al campo <strong>messages</strong>. Sin esto no entra ningún mensaje.</li>
          <li>Agregá el número. No puede estar en uso en otro WhatsApp. Copiá de ahí el id del número y el de la cuenta.</li>
          <li>Creá un <strong>usuario del sistema</strong>, dale acceso a la app y a la cuenta de WhatsApp, y generá su clave con los permisos <strong>whatsapp_business_messaging</strong> y <strong>whatsapp_business_management</strong>. La clave de prueba que muestra Meta vence en unas horas.</li>
          <li>Cargá un medio de pago en la cuenta de WhatsApp. Sin él, Meta deja de entregar al pasar los mensajes gratis del mes.</li>
          <li>Pasá la app a modo <strong>Live</strong> y conectá el número con el formulario.</li>
        </ol>
      </section>
    </div>
  );
}

const Clave = ({ etiqueta }: { etiqueta: string }) => (
  <label>{etiqueta}<input name="clave" type="password" autoComplete="off" required maxLength={4000} /><span className="chico">Se guarda cifrada y no se vuelve a mostrar.</span></label>
);
