"use client";
export default function Fallo({ reset }: { error: Error; reset: () => void }) {
  return <main className="angosto"><h1>Algo falló</h1><p>No es algo que hayas hecho vos. Lo que ya estaba guardado sigue guardado.</p><button className="primario" onClick={reset}>Probar de nuevo</button></main>;
}
