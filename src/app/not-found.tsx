import Link from "next/link";
export default function NoEsta() {
  return <main className="angosto"><h1>No encontramos esa página</h1><p>Puede que ya no exista o que tu cuenta no tenga acceso.</p><Link href="/">Ir a tus negocios</Link></main>;
}
