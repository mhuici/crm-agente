// Corre los recorridos de pantalla contra la versión compilada (npm run build), con la IA y WhatsApp de mentira.
// Uso: npm run test:pantalla [nombre...]
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { claveAvisos } from "../../base/clave-avisos.mjs";

// Los servicios de mentira usan los puertos que siguen al del CRM: así se puede correr en dos copias del proyecto a la vez.
const PUERTO = process.env.PUERTO ?? "3190", [PUERTO_IA, PUERTO_WHATSAPP, PUERTO_COBROS, PUERTO_AVISOS] = [1, 2, 3, 4].map((n) => String(+PUERTO + n)), BASE = `http://localhost:${PUERTO}`, modo = process.env.MODO ?? "start";
const env = { ...process.env, PUERTO_IA, PUERTO_WHATSAPP, PUERTO_COBROS, PUERTO_AVISOS, BETTER_AUTH_URL: BASE, BASE_URL: BASE, NEXT_TELEMETRY_DISABLED: "1", ANTHROPIC_API_KEY: "prueba", ANTHROPIC_BASE_URL: `http://127.0.0.1:${PUERTO_IA}`,
  WHATSAPP_API_URL: `http://127.0.0.1:${PUERTO_WHATSAPP}`, WHATSAPP_APP_SECRET: "secreto-de-prueba", WHATSAPP_VERIFY_TOKEN: "verificar", MERCADOPAGO_API_URL: `http://127.0.0.1:${PUERTO_COBROS}`,
  AVISOS_CLAVE: claveAvisos(), AVISOS_PRUEBA_URL: `http://127.0.0.1:${PUERTO_AVISOS}` };
const elegidas = process.argv.slice(2);
const pruebas = readdirSync(import.meta.dirname).filter((f) => f.endsWith(".mjs") && !["ayuda.mjs", "todas.mjs"].includes(f) && (!elegidas.length || elegidas.includes(f.slice(0, -4))));

const servidor = spawn("node_modules/.bin/next", [modo, "-p", PUERTO], { env, stdio: ["ignore", "ignore", "pipe"], detached: true });
let errores = ""; servidor.stderr.on("data", (x) => (errores += x));
const cerrar = () => { try { process.kill(-servidor.pid); } catch { /* ya estaba cerrado */ } };
process.on("exit", cerrar);
for (let i = 0; ; i++) { try { await fetch(`${BASE}/entrar`); break; } catch { if (i > 60) throw new Error(`El servidor no arrancó.\n${errores}`); await new Promise((r) => setTimeout(r, 500)); } }

let mal = 0;
const correr = async (f) => {
  const inicio = Date.now(); let salida = "";
  const codigo = await new Promise((r) => { const p = spawn("node", [`pruebas/pantalla/${f}`], { env }); p.stdout.on("data", (x) => (salida += x)); p.stderr.on("data", (x) => (salida += x)); p.on("close", r); });
  if (codigo) mal++;
  console.log(`${codigo ? "MAL " : "bien"} ${f.slice(0, -4)} (${Math.round((Date.now() - inicio) / 1000)} s): ${codigo ? `\n${salida}` : salida.trim().split("\n").at(-1)}`);
};
// Las que levantan un servicio de mentira usan los mismos puertos: van una después de la otra. El resto, de a dos.
const conIA = (f) => /createServer|-fals[ao]\.mjs/.test(readFileSync(`${import.meta.dirname}/${f}`, "utf8"));
const cola = pruebas.filter((f) => !conIA(f)).sort((a, b) => (b === "whatsapp.mjs") - (a === "whatsapp.mjs"));
const seguir = async (lista) => { for (let f; (f = lista.shift()); ) await correr(f); };
await Promise.all([seguir(pruebas.filter(conIA)), seguir(cola), seguir(cola)]);
if (errores.trim()) console.log(`\nLo que anotó el servidor:\n${errores.slice(-3000)}`);
process.exit(mal ? 1 : 0);
