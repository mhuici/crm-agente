// Arma la página de prueba en probador/salida: el agente de src/lib/ia, sin servidor ni base. Se publica como artifact en Claude.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const aca = dirname(fileURLToPath(import.meta.url)), raiz = resolve(aca, ".."), nav = (x) => resolve(aca, "navegador", x), salida = resolve(aca, "salida");
/** Lo que en el CRM usa el servidor, y con qué se reemplaza en el navegador. */
const CAMBIOS = { "src/lib/base": nav("vacio.ts"), "src/lib/dominio/agenda": nav("agenda.ts"), "src/lib/dominio/cobros": nav("cobros.ts"), "src/lib/ia/atencion": nav("atencion.ts"), "src/lib/ia/nucleo": nav("nucleo.ts") };
const SERVIDOR = new Set(["server-only", "node:crypto", "@anthropic-ai/sdk"]);

const r = await rolldown({
  input: resolve(aca, "pagina.ts"), platform: "browser",
  transform: { define: { "process.env": "{}" } },
  onLog(nivel, x, sigue) { if (nivel === "warn") throw new Error(x.message); sigue(nivel, x); },
  plugins: [{
    name: "sin-servidor",
    resolveId(que, desde) {
      if (SERVIDOR.has(que)) return nav("vacio.ts");
      if (!desde || !que.startsWith(".")) return null;
      const cual = relative(raiz, resolve(dirname(desde), que)).replaceAll("\\", "/");
      // Los reemplazos sí pueden usar el original.
      return desde.startsWith(nav("")) ? null : CAMBIOS[cual] ?? null;
    },
  }],
});
await r.write({ file: resolve(salida, "agente.js"), format: "iife", minify: false });
await r.close();
mkdirSync(salida, { recursive: true });
copyFileSync(resolve(aca, "pagina.html"), resolve(salida, "index.html"));
console.log("Lista en probador/salida");
