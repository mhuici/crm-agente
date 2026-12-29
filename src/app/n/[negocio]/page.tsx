import { redirect } from "next/navigation";

export default async function Negocio({ params }: PageProps<"/n/[negocio]">) {
  redirect(`/n/${(await params).negocio}/resumen`);
}
