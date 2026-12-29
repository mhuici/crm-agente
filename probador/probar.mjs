// Prueba la página ya armada, en compu y celular, con una IA simulada. Que pase no dice nada sobre la calidad de las respuestas reales.
// Uso: npm run probador && npm run test:probador
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const url = pathToFileURL(fileURLToPath(new URL("./salida/index.html", import.meta.url))).href;
let mal = 0;
const ok = (que, si, dato = "") => { if (!si) mal++; console.log(`${si ? "OK   " : "FALLA"} ${que}${dato === "" ? "" : `: ${dato}`}`); };

/** Un Claude de mentira. Usa las herramientas de la página, como el de verdad, y anota lo que recibe. */
function simular() {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  window.pedidos = [];
  const sample = async (entrada, o) => {
    const usar = (n, x) => o.tools.find((t) => t.name === n).execute(x), modelo = o.model;
    window.pedidos.push({ entrada, modelo, nivel: o.modelTier, herramientas: o.tools.map((t) => t.name) });
    // Como el de verdad: al frenarlo, corta en el momento.
    await Promise.race([espera(window.lento ?? 5), new Promise((r) => o.signal.addEventListener("abort", r))]);
    if (o.signal.aborted) throw { code: "cancelled" };
    let dicho = "";
    const decir = (t) => { dicho += (dicho ? "\n\n" : "") + t; setTimeout(() => o.onText({ text: dicho }), 0); };
    const listo = async (t) => { decir(t); await espera(5); if (o.signal.aborted) throw { code: "cancelled" }; return { text: dicho, truncated: false, modelApplied: window.otro ? undefined : modelo }; };
    const pregunta = entrada.at(-1).content.split("\n").slice(1).join("\n"), corrige = entrada[0].content.includes("CORRECCIÓN");
    if (/LIMITE/.test(pregunta)) throw { code: "rate_limited", reason: "usage_limit" };
    if (/INVENTA SIEMPRE/.test(pregunta)) return listo("La limpieza facial sale $ 9.999.");
    if (/INVENTA UNA VEZ/.test(pregunta)) return listo(corrige ? "La limpieza facial sale $ 28.000." : "La limpieza facial sale $ 9.999.");
    if (/HTML/.test(pregunta)) return listo("Hola <img src=x onerror=window.colado=1> qué tal");
    if (/factura|NO SABE/.test(pregunta)) {
      await usar("pasar_a_persona", { motivo: "No figura", mensaje: "Eso te lo contesta una persona del equipo." }).catch(() => {});
      await espera(20); if (o.signal.aborted) throw { code: "cancelled" };
      return listo("No tendría que verse.");
    }
    if (/turno|reserv/i.test(pregunta)) {
      decir("Dejame ver la agenda.");
      const libres = await usar("ver_horarios", { servicio: "S1", desde: window.maniana });
      const [, dia, fecha, hora] = /^(\S+) (\S+): (\d\d:\d\d)/.exec(libres);
      window.libres = libres;
      if (!/reserv/i.test(pregunta)) return listo(`Tengo el ${dia} a las ${hora}. ¿Te sirve?`);
      // Dos a la vez por el mismo lugar: la segunda no puede entrar.
      const dos = await Promise.allSettled(["S1", "S3"].map((servicio) => usar("reservar_turno", { servicio, dia_semana: dia, fecha, hora })));
      window.dos = dos.map((x) => x.status);
      return listo(`Listo, quedó reservada la limpieza facial para el ${dia} a las ${hora}.`);
    }
    return listo("Hola, soy el asistente virtual. ¿En qué te ayudo?");
  };
  sample.limits = async () => ({ tools: { maxCount: 20 } });
  window.maniana = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  window.claude = { use: async (n) => (n === "sample" ? sample : null) };
}

const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
async function abrir(o = {}, conIA = true) {
  const p = await b.newPage({ viewport: { width: 1280, height: 850 }, ...o }), errores = [];
  p.on("pageerror", (e) => errores.push(e.message)); p.on("console", (m) => m.type() === "error" && !/ERR_|Failed to load/.test(m.text()) && errores.push(m.text()));
  await p.route(/^https:/, (r) => r.abort());
  if (conIA) await p.addInitScript(simular);
  await p.goto(url); await p.waitForSelector("#mt");
  return { p, errores };
}
const mandar = async (p, t) => { await p.fill("#mt", t); await p.click("#mf .p"); await p.waitForFunction(() => !document.querySelector("#parar")); };
const ultimo = (p) => p.locator("#ms .m").last().innerText();

async function enLaCompu() {
  const { p, errores } = await abrir();
  await mandar(p, "hola");
  ok("contesta", (await ultimo(p)).includes("asistente virtual"));
  const x = await p.evaluate(() => window.pedidos[0]);
  ok("recibe las instrucciones del CRM y lo cargado", /Atendés el WhatsApp de Estética Alma/.test(x.entrada[0].content) && /\$\s?28\.000/.test(x.entrada[0].content));
  ok("tiene todas las herramientas", x.herramientas.length === 8, x.herramientas.join(", "));
  ok("usa el modelo elegido", x.modelo === "claude-sonnet-5-6" && x.nivel === "default");
  await mandar(p, "INVENTA UNA VEZ");
  ok("un precio inventado se corrige", (await ultimo(p)).includes("28.000") && !(await p.innerText("#ms")).includes("9.999"));
  await mandar(p, "INVENTA SIEMPRE");
  ok("si insiste con un precio inventado, frena", (await ultimo(p)).includes("Acá frena") && !(await p.innerText("#ms .m:last-child .g")).includes("9.999"));
  await mandar(p, "NO SABE");
  ok("pasa a una persona y no sigue", (await ultimo(p)).includes("una persona del equipo") && !(await ultimo(p)).includes("No tendría"));
  await mandar(p, "HTML");
  ok("lo que escribe la IA no entra como código", (await p.locator("#ms img").count()) === 0 && !(await p.evaluate(() => window.colado)));
  await p.click("#nueva");
  await mandar(p, "¿Tenés turno?");
  ok("ofrece un horario libre", /Tengo el \S+ a las \d\d:\d\d/.test(await ultimo(p)));
  ok("no muestra lo que dijo antes de mirar la agenda", !(await ultimo(p)).includes("Dejame ver"));
  await mandar(p, "Perfecto, reservalo");
  ok("reserva", (await ultimo(p)).includes("reservó Limpieza facial"));
  ok("dos reservas a la vez no se pisan", (await p.evaluate(() => window.dos.join())) === "fulfilled,rejected");
  const primero = (t) => t.split("\n")[0];
  const antes = primero(await p.evaluate(() => window.libres));
  await mandar(p, "¿Y otro turno?");
  ok("lo reservado deja de estar libre", primero(await p.evaluate(() => window.libres)) !== antes);
  await mandar(p, "LIMITE");
  ok("avisa el límite del plan", (await p.innerText("#v .bad")).includes("límite de uso de tu plan"));
  ok("y devuelve lo escrito", (await p.inputValue("#mt")) === "LIMITE");
  const globos = await p.locator("#ms .m").count();
  await p.reload(); await p.waitForSelector("#ms .m");
  ok("la charla sigue al recargar", (await p.locator("#ms .m").count()) === globos);
  await p.evaluate(() => { window.lento = 3000; });
  await p.fill("#mt", "hola"); await p.click("#mf .p"); await p.click("#parar");
  await p.waitForSelector("#mf .p", { timeout: 1500 }).catch(() => {});
  ok("se puede frenar", (await p.innerText("#v .bad")).includes("frenaste"));

  // Examen
  await p.evaluate(() => { window.lento = 5; });
  await p.click('nav a[href="#examen"]'); await p.waitForSelector(".caso");
  const casos = await p.locator(".caso").count();
  ok("arma entre 14 y 18 preguntas", casos >= 14 && casos <= 18, casos);
  await p.locator("[data-caso]").first().click(); await p.waitForFunction(() => document.querySelectorAll('.caso:not([data-nota=""])').length === 1);
  ok("se puede probar una sola", (await p.innerText("#tomar")).includes(`las ${casos - 1} que faltan`), await p.innerText("#tomar"));
  await p.click("#tomar"); await p.waitForFunction(() => !document.querySelector("#parar") && document.querySelectorAll('.caso:not([data-nota=""])').length > 1);
  await p.waitForFunction((n) => document.querySelectorAll('.caso:not([data-nota=""])').length === n, casos, { timeout: 60_000 });
  const notas = await p.locator(".caso").evaluateAll((xs) => xs.map((x) => x.dataset.nota));
  ok("corrige todas", notas.every((x) => x === "bien" || x === "mal") && notas.includes("bien") && notas.includes("mal"), `${notas.filter((x) => x === "bien").length} bien`);
  ok("muestra el puntaje", (await p.locator(".puntos div").count()) === 1, await p.innerText(".puntos div"));
  await p.evaluate(() => { window.otro = true; });
  await p.selectOption("#mo", "claude-haiku-5-5"); await p.waitForFunction(() => document.querySelector("#tomar")?.textContent.includes("Haiku"));
  await p.locator("[data-caso]").nth(1).click(); await p.waitForFunction(() => document.querySelectorAll(".puntos div").length === 2);
  ok("compara modelos", true);
  ok("avisa si contestó otro Claude", (await p.innerText("#av")).includes("Haiku 5.5"));
  await p.click('[data-copiar="examen"]'); await p.waitForTimeout(150);
  const copiado = (await p.locator("textarea[readonly]").count()) ? await p.inputValue("textarea[readonly]") : "";
  ok("copia el resultado, o lo deja a mano", /Sonnet 5\.6: \d+ bien/.test(copiado) || (await p.innerText('[data-copiar="examen"]')) === "Copiado");

  // El negocio
  await p.click('nav a[href="#negocio"]'); await p.waitForSelector("#c-nombre");
  await p.fill("#c-nombre", "Spa <i>Río</i>"); await p.fill("#c-servicios-0-precio", "31000");
  await p.fill("#c-1-0-h", "08:00");
  ok("avisa un horario imposible", (await p.innerText("#mal-1")).includes("tiene que terminar después"));
  await p.click('nav a[href="#charla"]'); await p.waitForSelector("#mt");
  ok("el nombre no entra como código", (await p.locator("aside h2 i").count()) === 0 && (await p.innerText("aside h2")).includes("<i>"));
  await mandar(p, "hola").catch(() => {});
  ok("no contesta con un horario mal cargado", (await p.innerText("#v .bad")).includes("horario mal cargado"));
  await p.click('nav a[href="#negocio"]'); await p.waitForSelector("#c-nombre"); await p.fill("#c-1-0-h", "13:00");
  await p.click('[data-sumar="servicios"]'); await p.waitForSelector("#c-servicios-4-nombre"); await p.fill("#c-servicios-4-nombre", "Masaje"); await p.click('[data-quitar="servicios.1"]'); await p.waitForTimeout(50);
  await p.click('nav a[href="#charla"]'); await p.waitForSelector("#mt"); await mandar(p, "hola");
  const ult = await p.evaluate(() => window.pedidos.at(-1).entrada[0].content);
  ok("el agente usa los datos nuevos", /31\.000/.test(ult) && /Masaje/.test(ult) && !/Depilación/.test(ult));
  await p.click('nav a[href="#examen"]'); await p.waitForSelector(".caso");
  ok("con otros datos, el examen empieza de cero", (await p.locator(".puntos").count()) === 0);
  await p.click('nav a[href="#negocio"]'); await p.waitForSelector("#c-nombre"); await p.click('[data-ejemplo="2"]'); await p.waitForSelector("#deshacer");
  ok("cambia de rubro", (await p.inputValue("#c-rubro")) === "Taller mecánico");
  await p.click('nav a[href="#charla"]'); await p.waitForSelector("#mt"); await mandar(p, "hola");
  const taller = await p.evaluate(() => window.pedidos.at(-1).entrada[0].content);
  ok("y al agente no le queda nada del rubro anterior", /Taller Los Robles \(Taller mecánico\)/.test(taller) && /65\.000/.test(taller) && !/Tratamiento|Atendida|facial|Spa </i.test(taller) && !(await p.innerText("#ms")).includes("LIMITE"));
  await p.click('nav a[href="#negocio"]'); await p.waitForSelector("#deshacer");
  await p.click("#deshacer"); await p.waitForTimeout(50);
  ok("y se puede deshacer", (await p.inputValue("#c-nombre")).startsWith("Spa"));
  ok("sin errores en la compu", !errores.length, errores.join(" | "));
  await p.close();
}
async function enPantalla([n, width, colorScheme]) {
  const { p, errores } = await abrir({ viewport: { width, height: 800 }, colorScheme });
  await mandar(p, "¿Tenés turno?");
  for (const v of ["charla", "examen", "negocio"]) {
    await p.click(`nav a[href="#${v}"]`); await p.waitForTimeout(120);
    const sobra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(`${n}: ${v} entra en la pantalla`, sobra <= 0, sobra);
    if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/${width}-${v}.png` });
  }
  ok(`${n}: sin errores`, !errores.length, errores.join(" | "));
  await p.close();
}
async function sinCuenta() {
  const { p } = await abrir({}, false);
  if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/pc-charla.png` });
  await mandar(p, "hola");
  ok("sin cuenta de Claude, lo explica", (await p.innerText("#v .bad")).includes("cuenta de Claude"));
  await p.close();
}
await Promise.all([enLaCompu(), sinCuenta(), ...[["celular", 390, "light"], ["celular chico, oscuro", 360, "dark"], ["panel", 700, "light"]].map(enPantalla)]);
await b.close();
console.log(mal ? `\n${mal} fallas` : "\nTodo bien");
process.exitCode = mal ? 1 : 0;
