import css from "./ajustes.module.css";

/** "Quedó guardado", al lado de lo que se guardó. Está siempre en la página para que el lector de pantalla lo diga cuando aparece. */
export const Dicho = ({ children }: { children?: string | false }) => <span role="status" className={children ? "bien" : css.lector}>{children}</span>;
