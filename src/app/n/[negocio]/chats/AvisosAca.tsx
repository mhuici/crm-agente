"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { verAvisos } from "@/app/avisos/acciones";
import { suscripcionDeAca } from "@/app/avisos/aparato";
import s from "./chats.module.css";

/** Si este aparato no avisa de este negocio, lo ofrece. También cuando se apagó solo: el navegador puede dar de baja los avisos sin decir nada. */
export function AvisosAca({ negocio, clave }: { negocio: string; clave: string }) {
  const [prendidos, setPrendidos] = useState<boolean | null>(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const x = await suscripcionDeAca(clave), si = !!x && (await verAvisos(x.endpoint)).includes(negocio);
      if (vivo) setPrendidos(si);
    })().catch(() => {});
    return () => { vivo = false; };
  }, [negocio, clave]);
  return <Link href="/avisos" className={s.avisos}>{prendidos === null ? "Avisos" : prendidos ? "Avisos prendidos en este aparato" : "Que me avise este aparato"}</Link>;
}
