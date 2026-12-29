import s from "./contactos.module.css";

export interface Opcion { id: string; nombre: string }
/** Los datos de una persona. `inicial` va por nombre de campo, igual que llegan al guardar. */
export function CamposContacto({ inicial = {}, etapas, campos }: { inicial?: Record<string, string>; etapas: Opcion[]; campos: Opcion[] }) {
  return (
    <div className={s.campos}>
      <label>Nombre<input name="nombre" required maxLength={120} autoComplete="off" defaultValue={inicial.nombre} /></label>
      <label>Teléfono<input name="telefono" type="tel" autoComplete="off" placeholder="11 5555-1234" defaultValue={inicial.telefono} /></label>
      <label>Correo<input name="correo" type="email" maxLength={200} autoComplete="off" defaultValue={inicial.correo} /></label>
      <label>Valor en pesos<input name="valor" inputMode="decimal" autoComplete="off" placeholder="38.000" defaultValue={inicial.valor} /></label>
      <label>Etapa<select key={inicial.etapa} name="etapa" defaultValue={inicial.etapa}>{etapas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
      {campos.map((c) => <label key={c.id}>{c.nombre}<input name={`dato:${c.id}`} maxLength={500} autoComplete="off" defaultValue={inicial[`dato:${c.id}`]} /></label>)}
    </div>
  );
}
