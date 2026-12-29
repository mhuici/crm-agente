import { unstable_rethrow } from "next/navigation";
import type { Resultado } from "@/lib/acceso";

/** Con internet, el pedido pudo llegar y perderse solo la respuesta: decir que no se guardó haría cargar lo mismo dos veces. */
export const sinRespuesta = () => navigator.onLine
  ? "Se cortó antes de terminar y puede haberse guardado igual. Fijate antes de probar de nuevo."
  : "No salió: no hay internet. Cuando vuelva, probá de nuevo.";

/** Corre una acción del servidor. Si no llegó la respuesta, lo devuelve como un error más: suelto, tira abajo la pantalla entera con lo que se estaba escribiendo. */
export async function intentar<T>(accion: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try { return await accion(); } catch (e) { unstable_rethrow(e); return { ok: false, error: sinRespuesta() }; }
}
