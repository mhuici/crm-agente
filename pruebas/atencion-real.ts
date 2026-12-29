import { expect, it } from "vitest";
import { charlas, correrCharla } from "./charlas";

// No termina en .test.ts a propósito: solo la corre atencion-real.mjs, porque gasta.
const pedidas = (process.env.CHARLAS ?? "").split(",").filter(Boolean).map(Number);
it.each(charlas.filter((c) => !pedidas.length || pedidas.includes(c.n)))("$titulo", async (ch) => {
  const r = await correrCharla(ch);
  console.log(`\n${r.escrito}`);
  expect(ch.termina).toContain(r.termina);
  expect(r.turnos, "turnos reservados al terminar").toBe(ch.turnos);
});
