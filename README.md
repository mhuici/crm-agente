# CRM con agente

CRM de ventas para negocios chicos, con un agente de IA que carga contactos, mueve el embudo, agenda y contesta consultas. Está pensado para quien se lo implementa a varios clientes desde una sola cuenta.

**Estado:** la versión real está en construcción en la rama `app`. Ya tiene base de datos, usuarios y permisos por negocio. No cargar datos reales de clientes todavía.

## Qué hay

| Archivo | Para qué |
|---|---|
| `demo/index.html` | La demo completa, en un solo archivo. Se abre con doble clic. |
| `demo/probar.js` | Pruebas automáticas de la demo, en compu y celular. |
| `base/` | El modelo de datos de la versión real y cómo crearlo. |
| `src/` | La versión real: pantallas, operaciones y agentes. |
| `pruebas/` | Pruebas automáticas de la versión real. |
| `CLAUDE.md` | Lo que Claude necesita saber para trabajar en este proyecto. |

El agente responde solo cuando la demo está abierta como página de Claude (artifact). Abierta como archivo, el resto funciona igual.

## Cómo trabajar

1. Abrí este repo en Claude Code.
2. Pedí el cambio con tus palabras, por ejemplo: "agregá una plantilla para peluquerías".
3. Pedile que corra las pruebas y que suba el cambio en una rama, para que la otra persona lo revise.

Las pruebas de la demo se corren así:

```bash
npm install
```

```bash
npx playwright install chromium
```

```bash
npm run test:demo
```
