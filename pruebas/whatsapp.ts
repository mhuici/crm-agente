import { afterAll, beforeAll, beforeEach } from "vitest";
import { conSistema } from "@/lib/base";
import { cifrar } from "@/lib/cifrado";
import type { Mensaje } from "@/lib/whatsapp/chats";
import { recibir } from "@/lib/whatsapp/recibir";
import { admin, negocio } from "./base";
import { aviso, CLAVE, CUENTA, metaFalsa, NUMERO, SECRETO } from "./meta-falsa.mjs";

/** El WhatsApp de mentira de este archivo de pruebas. */
export let meta: Awaited<ReturnType<typeof metaFalsa>>;
export function conMeta() {
  beforeAll(async () => { meta = await metaFalsa(); process.env.WHATSAPP_API_URL = meta.url; process.env.WHATSAPP_APP_SECRET = SECRETO; process.env.WHATSAPP_VERIFY_TOKEN = "verificar"; process.env.CRON_SECRET = "clave-del-reloj-de-prueba"; });
  beforeEach(() => meta.limpiar());
  afterAll(() => meta.cerrar());
}

let n = 0;
/** Un negocio con WhatsApp conectado y el agente prendido. */
export async function conectado(o: { agente?: boolean } = {}) {
  const x = await negocio(), numero = `${NUMERO}${++n}`;
  await admin.query("insert into canal (negocio_id, numero_id, cuenta_id, numero, token_cifrado) values ($1, $2, $3, '+54 9 11 5550-0000', $4)", [x.id, numero, CUENTA, cifrar(CLAVE, x.id)]);
  await admin.query("update negocio set agente_activo = $2 where id = $1", [x.id, o.agente ?? true]);
  return {
    ...x, numero,
    entra: (...mensajes: object[]) => recibir(aviso({ mensajes, numero })),
    estados: (...estados: object[]) => recibir(aviso({ estados, numero })),
    charla: async () => (await admin.query("select v.*, k.nombre, k.telefono, k.acepta_mensajes from conversacion v join contacto k on k.id = v.contacto_id where v.negocio_id = $1 order by v.ultimo_en desc", [x.id])).rows[0],
    mensajes: async (): Promise<(Mensaje & { externo_id: string | null })[]> => (await admin.query("select * from mensaje where negocio_id = $1 order by creado_en, id", [x.id])).rows,
    sistema: <T>(fn: Parameters<typeof conSistema<T>>[1]) => conSistema(x.id, fn),
  };
}
