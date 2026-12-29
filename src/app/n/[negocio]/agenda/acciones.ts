"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { hacer, seVuelveAMostrar, type Resultado } from "@/lib/acceso";
import type { Ctx } from "@/lib/base";
import { cambiarEstadoTurno, crearTarea, huecos, marcarTarea, reprogramar, reservar, type Turno, type Visto } from "@/lib/dominio/agenda";
import { cobrarAMano, reservarConSena } from "@/lib/dominio/cobros";
import { borrarContacto, buscarContactos, crearContacto } from "@/lib/dominio/contactos";
import { verNegocio } from "@/lib/dominio/negocios";
import { ErrorNegocio } from "@/lib/errores";
import { deLocal, dia, local } from "@/lib/fechas";
import { cerrarEnlace, pedirEnlace } from "@/lib/mercadopago/cobrar";
import { mostrarTelefono } from "@/lib/telefono";
import { nombreDia, sumarDias } from "./dias";

const texto = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
const falta = (mensaje: string) => new ErrorNegocio("dato_invalido", mensaje);

async function cambiar<T>(id: string, fn: (c: Ctx) => Promise<T>): Promise<Resultado<T>> {
  const r = await hacer(id, fn);
  if (r.ok) revalidatePath(`/n/${id}/agenda`);
  return r;
}
async function instante(c: Ctx, elDia: string, hora: string): Promise<Date> {
  const i = deLocal(`${elDia}T${hora}`, (await verNegocio(c)).zona);
  if (Number.isNaN(i.getTime())) throw falta("Elegí el día y la hora.");
  return i;
}

export interface Encontrado { id: string; nombre: string; telefono: string }
export async function buscar(id: string, que: string): Promise<Resultado<Encontrado[]>> {
  return hacer(id, async (c) => (await buscarContactos(c, { texto: String(que).slice(0, 100), limite: 5 })).map((k) => ({ id: k.id, nombre: k.nombre, telefono: k.telefono ? mostrarTelefono(k.telefono) : "" })));
}

export interface Libres { horas: string[]; proximo: { dia: string; nombre: string } | null }
/** Las horas libres de un día y, si no queda ninguna, el próximo día con lugar. */
export async function horariosLibres(id: string, d: { servicioId: string; dia: string; recursoId?: string; excepto?: string }): Promise<Resultado<Libres>> {
  return hacer(id, async (c) => {
    const { zona } = await verNegocio(c);
    const f = { servicioId: String(d.servicioId), recursoId: d.recursoId ? String(d.recursoId) : undefined, excepto: d.excepto ? String(d.excepto) : undefined };
    const elDia = String(d.dia);
    const horas = [...new Set((await huecos(c, { ...f, desde: elDia, hasta: elDia, limite: 2000 })).map((h) => local(h.inicio, zona).slice(11)))];
    if (horas.length) return { horas, proximo: null };
    const hoy = dia(new Date(), zona), desde = elDia < hoy ? hoy : sumarDias(elDia, 1);
    const [h] = await huecos(c, { ...f, desde, hasta: sumarDias(desde, 62), limite: 1 });
    const cual = h && dia(h.inicio, zona);
    return { horas, proximo: cual ? { dia: cual, nombre: nombreDia(cual) } : null };
  });
}

export interface Guardado { dia: string; texto: string; /** Para mandarle al cliente, si se pidió la seña. */ enlace?: string }
const resumen = async (c: Ctx, t: Turno): Promise<Guardado> => {
  const l = local(t.inicio, (await verNegocio(c)).zona);
  return { dia: l.slice(0, 10), texto: `${t.contacto}, ${nombreDia(l.slice(0, 10))} a las ${l.slice(11)}` };
};
/** Un contacto nuevo se crea junto con el turno: si el turno no entra, tampoco queda el contacto. Con seña, el enlace se pide después de guardar. */
export async function sacarTurno(id: string, d: FormData): Promise<Resultado<Guardado>> {
  const conSena = d.get("sena") === "si";
  const r = await cambiar(id, async (c) => {
    const servicioId = texto(d, "servicio"), contacto = texto(d, "contacto"), nombre = texto(d, "nombre");
    if (!servicioId) throw falta("Elegí el servicio.");
    if (!contacto && !nombre) throw falta("Elegí para quién es el turno.");
    const inicio = await instante(c, texto(d, "dia"), texto(d, "hora"));
    const contactoId = contacto || (await crearContacto(c, { nombre, telefono: texto(d, "telefono") })).id;
    const t = await (conSena ? reservarConSena : reservar)(c, { servicioId, contactoId, inicio, recursoId: texto(d, "recurso") || undefined, origen: "persona", aunqueNoEsteLibre: d.get("igual") === "si" });
    return { ...(await resumen(c, t)), turnoId: t.id, nuevo: contacto ? null : contactoId };
  });
  if (!r.ok) return r;
  const { turnoId, nuevo, ...g } = r.valor;
  if (!conSena) return { ok: true, valor: g };
  try {
    const t = await pedirEnlace(id, turnoId, async (c) => { await cambiarEstadoTurno(c, turnoId, "cancelado"); if (nuevo) await borrarContacto(c, nuevo); });
    return { ok: true, valor: { ...g, enlace: t.sena?.enlace ?? undefined } };
  } catch (e) {
    if (e instanceof ErrorNegocio) return { ok: false, error: `No se guardó el turno. ${e.message}` };
    throw e;
  }
}
export async function moverTurno(id: string, turnoId: string, d: FormData): Promise<Resultado<Guardado>> {
  return cambiar(id, async (c) => resumen(c, await reprogramar(c, turnoId, await instante(c, texto(d, "dia"), texto(d, "hora")), { recursoId: texto(d, "recurso") || undefined, aunqueNoEsteLibre: d.get("igual") === "si" })));
}
/** `visto`: el turno como estaba en la pantalla, que puede haber quedado vieja. */
export async function marcarTurno(id: string, turnoId: string, estado: Turno["estado"], visto: Visto): Promise<Resultado<void>> {
  const r = await cambiar(id, async (c) => { await cambiarEstadoTurno(c, turnoId, estado, visto); });
  if (!r.ok) { if (seVuelveAMostrar(r)) revalidatePath(`/n/${id}/agenda`); return r; }
  if (visto.estado === "retenido") after(() => cerrarEnlace(id, turnoId));
  return { ok: true, valor: undefined };
}
export async function cobradaAMano(id: string, turnoId: string): Promise<Resultado<void>> {
  const r = await cambiar(id, async (c) => { await cobrarAMano(c, turnoId); });
  if (r.ok) after(() => cerrarEnlace(id, turnoId));
  return r;
}

export async function agregarTarea(id: string, d: FormData): Promise<Resultado<void>> {
  return cambiar(id, async (c) => {
    const [elDia, hora = ""] = texto(d, "vence").split("T");
    await crearTarea(c, { texto: texto(d, "texto"), vence: await instante(c, elDia, hora.slice(0, 5)), contactoId: texto(d, "contacto") || null, origen: "persona" });
  });
}
export async function marcarHecha(id: string, tareaId: string, hecha: boolean): Promise<Resultado<void>> {
  return cambiar(id, (c) => marcarTarea(c, tareaId, hecha === true));
}
