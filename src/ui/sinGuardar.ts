import { useEffect } from "react";

/** Mientras haya algo sin guardar, pregunta antes de irse por un enlace o cerrar la pestaña. */
export function useSinGuardar(hay: boolean) {
  useEffect(() => {
    if (!hay) return;
    const alCerrar = (e: BeforeUnloadEvent) => e.preventDefault();
    const alTocar = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || a.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey || a.pathname === location.pathname) return;
      if (!window.confirm("Hay cambios sin guardar. Si te vas ahora se pierden. ¿Salir igual?")) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", alCerrar);
    window.addEventListener("click", alTocar, true);
    return () => { window.removeEventListener("beforeunload", alCerrar); window.removeEventListener("click", alTocar, true); };
  }, [hay]);
}
