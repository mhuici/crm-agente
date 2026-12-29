"use server";
import { revalidatePath } from "next/cache";
import { hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import { esUuid } from "@/lib/base";
import { deshacerOExplicar } from "@/lib/dominio/acciones";
import { noEsta } from "@/lib/errores";

export async function deshacerPedido(negocio: string, pedidoId: string): Promise<Resultado<void>> {
  const r = await hacer(negocio, async (c) => {
    if (!esUuid(pedidoId)) throw noEsta("Ese pedido");
    await deshacerOExplicar(c, pedidoId);
  });
  // También si falló: lo que se ve puede estar viejo, por ejemplo si otra persona lo deshizo recién.
  if (seVuelveAMostrar(r)) revalidatePath(`/n/${negocio}`, "layout");
  return r;
}
