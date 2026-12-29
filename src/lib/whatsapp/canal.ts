import "server-only";
import type { Ctx } from "../base";
import { cifrar, descifrar } from "../cifrado";
import { ErrorNegocio } from "../errores";
import { comprobar, type Canal } from "./meta";

export interface CanalGuardado { id: string; negocio_id: string; numero_id: string; cuenta_id: string; numero: string; creado_en: Date; token_cifrado: string }

export const canalActual = async (c: Ctx) => (await c.q<CanalGuardado>("select id, negocio_id, numero_id, cuenta_id, numero, creado_en, token_cifrado from canal where activo order by creado_en desc limit 1"))[0] ?? null;

/** Abre la clave guardada. Solo en memoria y para hablar con Meta: no se devuelve a la pantalla ni se anota. */
export function abrirCanal(g: CanalGuardado): Canal {
  try { return { numero_id: g.numero_id, cuenta_id: g.cuenta_id, token: descifrar(g.token_cifrado, g.negocio_id) }; }
  catch { throw new ErrorNegocio("whatsapp", "No se pudo leer la clave de WhatsApp guardada. Volvé a cargarla en Ajustes, WhatsApp."); }
}

const soloAdmin = (c: Ctx) => { if (c.rol !== "implementador" && c.rol !== "duenio") throw new ErrorNegocio("sin_permiso", "Eso lo cambia quien administra el negocio."); };
type Abrir = <T>(fn: (c: Ctx) => Promise<T>) => Promise<T>;

/** Conecta un número, o cambia la clave del que ya está. Primero lo comprueba contra Meta, sin la base tomada. */
export async function conectar(abrir: Abrir, d: { numeroId: string; cuentaId: string; clave: string; pin?: string }): Promise<void> {
  const limpio = { numero_id: d.numeroId.trim(), cuenta_id: d.cuentaId.trim(), token: d.clave.trim() }, pin = d.pin?.trim() || undefined;
  if (!/^\d{5,30}$/.test(limpio.numero_id)) throw new ErrorNegocio("dato_invalido", "El id del número son solo números. No es el teléfono: está al lado, en la misma pantalla de Meta.");
  if (!/^\d{5,30}$/.test(limpio.cuenta_id)) throw new ErrorNegocio("dato_invalido", "El id de la cuenta de WhatsApp son solo números.");
  if (!/^[\x21-\x7e]{20,4000}$/.test(limpio.token)) throw new ErrorNegocio("dato_invalido", "La clave no parece completa. Copiala entera, sin espacios.");
  if (pin && !/^\d{6}$/.test(pin)) throw new ErrorNegocio("dato_invalido", "El PIN son 6 números.");
  await abrir(async (c) => {
    soloAdmin(c);
    const a = await canalActual(c);
    if (a && a.numero_id !== limpio.numero_id) throw new ErrorNegocio("numero_en_uso", `Ya está conectado el ${a.numero}. Para cambiarlo por otro, primero desconectalo.`);
  });
  const { numero } = await comprobar(limpio, pin);
  await abrir(async (c) => {
    soloAdmin(c);
    const valores = [c.negocioId, limpio.numero_id, limpio.cuenta_id, numero.slice(0, 40), cifrar(limpio.token, c.negocioId)];
    const cambiado = await c.q("update canal set cuenta_id = $3, numero = $4, token_cifrado = $5, activo = true where negocio_id = $1 and numero_id = $2 returning id", valores);
    if (!cambiado.length) await c.intentar(() => c.q("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado) values ($1, $2, $3, $4, $5)", valores));
  });
}

/** Borra el número y su clave. Los chats quedan guardados. */
export async function desconectar(c: Ctx): Promise<void> {
  soloAdmin(c);
  await c.q("update conversacion set canal_id = null, responder_desde = null where canal_id is not null");
  await c.q("delete from canal");
}
