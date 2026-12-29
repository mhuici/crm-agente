import type { CasoRendido, Examen } from "@/lib/ia/examen";
import css from "./agente.module.css";

const NOTAS = { bien: "Bien", mal: "Mal", no_se_pudo: "Sin probar" } as const;
export const puntaje = (x: Examen) => `Contestó bien ${x.bien} de ${x.total}`;

/** Una charla del examen: qué se le preguntó, qué contestó y qué tenía que pasar. */
export function Resultado({ caso: x, children }: { caso: CasoRendido; children?: React.ReactNode }) {
  return (
    <li className={css.caso} data-nota={x.nota}>
      <p className={css.nota}>{NOTAS[x.nota]}</p>
      <div className={css.burbujas}>
        {x.charla.map((m, i) => <p key={i} className={`${css.globo} ${m.de === "cliente" ? css.pregunta : ""}`}><span className={css.quien}>{m.de === "cliente" ? "Cliente" : "Agente"}</span>{m.texto}</p>)}
        {x.nota !== "no_se_pudo" && x.freno !== undefined && <p className="chico">Frenó y le avisó al equipo.</p>}
      </div>
      {x.porque && <p><strong>{x.nota === "mal" ? "Por qué está mal:" : "Qué pasó:"}</strong> {x.porque}</p>}
      <p className="chico">Lo que tenía que pasar: {x.espera}</p>
      {children}
    </li>
  );
}
