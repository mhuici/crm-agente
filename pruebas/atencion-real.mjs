// Corre las charlas de docs/evaluacion-agente.md con la IA de verdad: node pruebas/atencion-real.mjs [números | examen]
import { startVitest } from "vitest/node";

try { process.loadEnvFile(new URL("../.env.local", import.meta.url)); } catch { /* también puede venir del entorno */ }
if (!process.env.ANTHROPIC_API_KEY) {
  console.log("No se corrió nada: falta ANTHROPIC_API_KEY. Cargala en .env.local y volvé a probar. Gasta de esa cuenta.");
  process.exit(1);
}
process.env.CHARLAS = process.argv.slice(2).join(",");
const v = await startVitest("test", [], { watch: false, include: ["pruebas/atencion-real.ts"], reporters: ["default"], disableConsoleIntercept: true, testTimeout: 300_000 });
await v.close();
