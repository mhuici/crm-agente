# CRM con agente

CRM de ventas para negocios chicos, con un agente de IA que carga contactos, mueve el embudo, agenda y contesta consultas. Está pensado para quien se lo implementa a varios clientes desde una sola cuenta.

**Estado:** demo. No hay base de datos, usuarios ni WhatsApp conectado. No cargar datos reales de clientes.

## Qué hay

| Archivo | Para qué |
|---|---|
| `demo/index.html` | La demo completa, en un solo archivo. Se abre con doble clic. |
| `demo/probar.js` | Pruebas automáticas de la demo, en compu y celular. |
| `CLAUDE.md` | Lo que Claude necesita saber para trabajar en este proyecto. |

El agente responde solo cuando la demo está abierta como página de Claude (artifact). Abierta como archivo, el resto funciona igual.

## Cómo trabajar

1. Abrí este repo en Claude Code.
2. Pedí el cambio con tus palabras, por ejemplo: "agregá una plantilla para peluquerías".
3. Pedile que corra las pruebas y que suba el cambio en una rama, para que la otra persona lo revise.

Las pruebas se corren así:

```bash
npm install
```

```bash
npx playwright install chromium
```

```bash
npm test
```
