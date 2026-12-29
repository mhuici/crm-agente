# CRM con agente

CRM para negocios chicos que viven de turnos, con dos agentes de IA: uno contesta el WhatsApp de los clientes y reserva; el otro hace lo que le pedís a quien usa el CRM. Está pensado para quien se lo implementa a varios clientes desde una sola cuenta.

**Estado:** la versión real está en la rama `app`. Está construida y probada con servicios de mentira. **Todavía no se publicó ni se probó con WhatsApp, Mercado Pago ni Claude de verdad**: no cargar datos reales de clientes hasta hacerlo.

## Qué hace

- **Atiende por WhatsApp.** Contesta con lo que cargaste, ofrece horarios libres y reserva. Si no sabe algo, frena y te avisa: no inventa precios, descuentos ni horarios.
- **Cobra la seña** por Mercado Pago dentro del chat y confirma el turno cuando entra la plata. Va directo a la cuenta del negocio.
- **Aprende de lo que no supo.** Te muestra la pregunta, le enseñás la respuesta y la usa desde el mensaje siguiente. Antes de prenderlo se le toma un examen con los datos de ese negocio.
- **Avisa al celular** cuando alguien espera a una persona.
- **Hace lo que le pedís:** "agendá para mañana llamar a Ana", "¿a quién tengo que llamar hoy?". Todo queda en Historial y se puede deshacer.
- **Resume la semana** para el dueño, en turnos y en plata, listo para mandar.
- **Para quien implementa:** todos los negocios en una portada, con lo que necesita atención y cuánto gasta la IA de cada uno. Un negocio nuevo se arma copiando otro, sin sus contactos, chats ni precios.

## Guías

| Para | Dónde |
|---|---|
| Publicarlo, y cuánto sale | [docs/publicar.md](docs/publicar.md) |
| Conectar WhatsApp | [docs/whatsapp.md](docs/whatsapp.md) |
| Cobrar señas | [docs/cobros.md](docs/cobros.md) |
| Recibir avisos en el celular | [docs/avisos.md](docs/avisos.md) |
| Probar cómo contesta el agente | [docs/evaluacion-agente.md](docs/evaluacion-agente.md) |
| Que tu propio Claude maneje el CRM | [docs/claude-maneja-el-crm.md](docs/claude-maneja-el-crm.md) |

## Qué hay

| Carpeta | Para qué |
|---|---|
| `src/` | La versión real: pantallas, operaciones y agentes. |
| `base/` | El modelo de datos y cómo crearlo. |
| `pruebas/` | Pruebas automáticas. |
| `demo/index.html` | La demo, en un solo archivo. Se abre con doble clic; el agente responde solo si está abierta como página de Claude. |
| `probador/` | Una página de Claude para probar el agente con la cuenta de cada uno, sin clave. Se arma con `npm run probador`. |
| `CLAUDE.md` | Lo que Claude necesita saber para trabajar en este proyecto. |

## Cómo trabajar

1. Abrí este repo en Claude Code, en la rama `app`.
2. Pedí el cambio con tus palabras, por ejemplo: "que en la agenda se vea el teléfono".
3. Pedile que corra las pruebas y que suba el cambio en una rama, para que la otra persona lo revise.

## Verlo en una computadora

Hace falta Node 22 o más nuevo y Postgres 16.

```bash
npm install
```

```bash
npm run base:local
```

```bash
npm run dev
```

Queda en `http://localhost:3000`. Registrate y, para poder crear negocios:

```bash
node --env-file=.env.local base/implementador.mjs tu-correo@ejemplo.com
```

Sin una clave de Claude anda todo menos los agentes. Va en `.env.local`, en `ANTHROPIC_API_KEY`; nunca en el repo.
