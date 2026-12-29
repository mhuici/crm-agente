import { expect, it } from "vitest";
import { empezar, rendir, verExamen } from "@/lib/ia/examen";
import { charlas, correrCharla, negocioDelDocumento } from "./charlas";

// No termina en .test.ts a propósito: solo la corre atencion-real.mjs, porque gasta.
const examen = process.env.CHARLAS === "examen", pedidas = (process.env.CHARLAS ?? "").split(",").filter(Boolean).map(Number);
it.runIf(examen)("El examen de la pantalla", async () => {
  const a = await negocioDelDocumento();
  await rendir(a.abrir, await a.abrir(empezar));
  const { ultimo } = await a.abrir(verExamen);
  for (const x of ultimo!.casos) console.log(`\n${x.nota.toUpperCase()} ${x.clave}${x.porque ? `: ${x.porque}` : ""}\n${x.charla.map((m) => `  ${m.de === "cliente" ? "Cliente" : "Agente"}: ${m.texto}`).join("\n")}\n  Se espera: ${x.espera}`);
  expect(ultimo!.bien).toBe(ultimo!.total);
});
it.each(charlas.filter((c) => !examen && (!pedidas.length || pedidas.includes(c.n))))("$titulo", async (ch) => {
  const r = await correrCharla(ch);
  console.log(`\n${r.escrito}`);
  expect(ch.termina).toContain(r.termina);
  expect(r.mal, "lo que dijo, corregido como en el examen").toBeNull();
  expect(r.turnos, "turnos reservados al terminar").toBe(ch.turnos);
});
