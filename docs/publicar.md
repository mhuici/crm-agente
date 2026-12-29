# Publicar el CRM

Hasta que no esté publicado, WhatsApp y Mercado Pago no le pueden avisar nada. Esta guía es para hacerlo una vez; después, agregar un cliente es crear un negocio adentro, sin publicar de nuevo.

Se puede hacer con Claude al lado: pedile “seguí docs/publicar.md conmigo”. **Las claves se pegan en Vercel, nunca en el chat ni en el repo.**

> Todavía no se publicó ninguna vez. Los pasos salen de la documentación de cada servicio, leída el 29/12/2026, y de correrlo en una computadora. La primera vez conviene hacerlo sin apuro y con un negocio de prueba.

## Qué cuentas hacen falta

| Servicio | Para qué | Cuánto sale |
| --- | --- | --- |
| [Neon](https://neon.com) | Donde se guardan los datos. | Gratis hasta cierto uso. El plan pago no tiene mínimo: con pocos clientes, calculá entre USD 5 y 20 por mes. |
| [Vercel](https://vercel.com) | Donde corre el CRM. | USD 20 por mes. El gratis es [solo para uso personal o no comercial](https://vercel.com/legal/terms). |
| [Claude](https://platform.claude.com) | La inteligencia de los dos agentes. | Por uso. Depende del modelo: mirá más abajo. |
| Meta | WhatsApp. | Por mensaje. Está en [whatsapp.md](whatsapp.md). |
| Un dominio propio (opcional) | Que la dirección sea tuya. | Lo que cobre quien lo venda. |

Abrí todas a nombre de quien va a cobrar el abono, con un correo que no se pierda.

**Datos de personas reales:** pasá Neon al plan pago antes de cargarlos. El gratis solo deja volver atrás 6 horas; el pago, hasta 7 días (hay que elegirlo: viene en 1).

## 1. La base de datos

1. En Neon, creá un proyecto. Región **São Paulo** (`aws-sa-east-1`): no se puede cambiar después. Postgres 16 o más nuevo.
2. Copiá la dirección de conexión **directa** (la que no dice `-pooler`). Esa es `DATABASE_URL_ADMIN`.
3. Inventá dos claves largas, de 20 letras y números o más, sin símbolos. Con ellas se arman las otras dos direcciones, cambiando usuario y clave y agregando `-pooler` después del primer tramo del servidor:
   - `DATABASE_URL`: usuario `crm_app`.
   - `DATABASE_URL_AUTH`: usuario `crm_auth`.

   Esos usuarios los crea el paso siguiente.
4. En una computadora con el repo, guardá las tres en un archivo `.env.produccion` (no se sube: está en la lista de ignorados) y corré:

```bash
node --env-file=.env.produccion base/migrar.mjs
```

Tiene que terminar en “Base al día”. Cada vez que el CRM traiga cambios en la base, se corre de nuevo **antes** de publicar.

## 2. El CRM

1. En Vercel, creá un proyecto desde el repo de GitHub.
2. En **Settings, Environment Variables**, cargá las de [`.env.example`](../.env.example), que dice para qué es cada una y cómo inventar las que son al azar. `DATABASE_URL_ADMIN` **no** va: el CRM no la usa y es la única que puede tocar todo. Marcalas solo para **Production**: si no, las versiones de prueba que Vercel arma con cada rama usarían los datos de verdad.
3. `BETTER_AUTH_URL` es la dirección pública, con `https://` y sin barra al final.
4. Guardá `CLAVE_CIFRADO` en un lugar seguro. Con ella se cifran las claves de WhatsApp y de Mercado Pago de cada negocio: si se pierde, hay que volver a cargarlas todas.
5. `AVISOS_CLAVE` hace falta para los avisos al celular: se genera con `npm run clave:avisos`. Está explicado en [avisos.md](avisos.md).
6. Publicá. El archivo `vercel.json` ya pide que corra en São Paulo y programa la tarea de cada 15 minutos.

## 3. Entrar por primera vez

1. Abrí la dirección y registrate.
2. Tu cuenta todavía no puede crear negocios. Habilitala, en la computadora:

```bash
node --env-file=.env.produccion base/implementador.mjs tu-correo@ejemplo.com
```

3. Volvé a entrar y creá el primer negocio. Después seguí con [whatsapp.md](whatsapp.md).

Cualquiera puede registrarse, pero sin una invitación no ve nada.

## 4. Antes de dárselo a un cliente

- Mandá mensajes de prueba desde otro teléfono y fijate que contesta, reserva y frena cuando tiene que frenar. Hay 25 charlas para probar en [evaluacion-agente.md](evaluacion-agente.md).
- Creá una cuenta como la del dueño, con una invitación, y mirá qué ve.
- En Neon, probá una vez volver la base a una hora atrás **en una copia**. Una copia de seguridad que nunca se probó no cuenta.
- Poné un límite de gasto en Claude y en Vercel.
- El cliente tiene que saber que sus datos se guardan en Neon y pasan por Claude, Meta y Vercel. Que lo diga el contrato: lo tiene que mirar alguien que sepa de protección de datos personales.

## Cuánto sale la inteligencia

Estimado con respuestas de tamaño normal, para un cliente con 2.000 respuestas por mes:

| `MODELO_ATENCION` | Por mes |
| --- | --- |
| El más capaz (`claude-opus-5-6`, el que viene puesto) | USD 60 |
| Intermedio (`claude-sonnet-5-6`) | USD 30 |
| El más barato (`claude-haiku-5-5`) | USD 1,50 |

Es una cuenta, no una medición. Antes de elegir uno más barato, corré las 25 charlas con los dos y compará qué contesta cada uno.

## Si algo no anda

- **Entra pero no deja iniciar sesión:** `BETTER_AUTH_URL` no es exactamente la dirección que figura en el navegador.
- **“Falta DATABASE_URL”:** después de cargar o cambiar una variable hay que volver a publicar.
- **Los mensajes no entran:** casi siempre es el paso de suscribirse a *messages*, en [whatsapp.md](whatsapp.md).
- **El agente no contesta:** en Ajustes, Agente, se ve si está prendido y si falta la clave de Claude. Si la clave está mal, no hay saldo o el modelo no existe, el motivo aparece en la charla. El modelo que viene puesto exige que Anthropic guarde los pedidos 30 días: con una cuenta configurada para no guardar nada, los rechaza.
- **Alguien se olvidó la contraseña:** agregá a `.env.produccion` la línea `BETTER_AUTH_URL=` con la dirección del CRM y corré, con el correo de esa persona:

```bash
node --env-file=.env.produccion base/nueva-clave.mjs correo@ejemplo.com
```

  Imprime un enlace que vale 2 horas y sirve una vez. Mandáselo solo a esa persona, después de comprobar que es quien dice ser: quien lo abre entra con su cuenta.
