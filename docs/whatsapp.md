# Conectar WhatsApp

Con esto los mensajes que llegan al WhatsApp del negocio aparecen en **Chats** y los contesta el agente o una persona. Se usa la API oficial de Meta, la empresa dueña de WhatsApp. Precios y límites leídos en la documentación de Meta y de Vercel el 29/12/2026: volvé a mirarlos antes de pasar un presupuesto.

## Antes de empezar

- **Un número que no esté en uso en WhatsApp**, ni en el común ni en WhatsApp Business. Puede ser una línea nueva o un fijo que reciba llamadas o SMS para el código. Si querés usar uno que ya tiene WhatsApp, primero hay que borrar esa cuenta desde el teléfono, y **los chats viejos no pasan al CRM**.
- Ese número deja de usarse desde la app del teléfono: se atiende desde el CRM.
- Una cuenta de Facebook para entrar a Meta, los datos legales del negocio y una tarjeta.
- El CRM ya publicado, con su dirección `https://`. En una computadora, sin publicar, Meta no puede mandarle nada.

## 1. Preparar el servidor (una sola vez)

En las variables de entorno del CRM:

| Variable | Qué va |
| --- | --- |
| `WHATSAPP_VERIFY_TOKEN` | Una palabra larga inventada por vos. La vas a escribir igual en Meta. |
| `WHATSAPP_APP_SECRET` | Sale de Meta: la app, Configuración, Básica, “Clave secreta de la app”. |
| `CRON_SECRET` | Otra palabra larga inventada, de 16 letras o más. Protege la tarea que corre sola. |

Después de cambiarlas hay que volver a publicar el CRM.

## 2. Crear la app en Meta (una sola vez)

1. Entrá a [developers.facebook.com](https://developers.facebook.com), creá una app y agregale WhatsApp.
2. En la configuración de WhatsApp de la app, pegá la **dirección para los avisos** (Callback URL). Está en el CRM, en **Ajustes, WhatsApp**: termina en `/api/whatsapp`.
3. En **Verify token** escribí lo mismo que pusiste en `WHATSAPP_VERIFY_TOKEN` y guardá. Si Meta dice que no pudo verificar, es que no coinciden o que el CRM no se volvió a publicar.
4. En la lista de campos, suscribite a **messages**. Es el paso que más se olvida: sin esto no entra ningún mensaje.
5. Pasá la app a modo **Live**.

## 3. Conectar un número

1. En la app, WhatsApp, agregá el número y poné el código que llega por SMS o llamada.
2. Copiá el **Phone number ID** y el **WhatsApp Business Account ID**. Son números largos; ninguno de los dos es el teléfono.
3. En la configuración del negocio de Meta, Usuarios del sistema, creá uno. Dale acceso a la app y a la cuenta de WhatsApp, y generá una clave con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`. La clave que Meta muestra de entrada, en la pantalla de prueba, vence a las pocas horas: no sirve para esto.
4. Cargá un medio de pago en la cuenta de WhatsApp.
5. En el CRM, **Ajustes, WhatsApp**, pegá los tres datos. Si el número es nuevo, elegí además un **PIN de 6 números** y anotalo: Meta lo pide si alguna vez lo movés.
6. Tocá **Comprobar y conectar**. El CRM lo prueba contra Meta antes de guardar y, si algo está mal, te dice qué.
7. Mandale un mensaje desde tu teléfono. Tiene que aparecer en **Chats** en unos segundos.

La clave se guarda cifrada y no se vuelve a mostrar. Si la perdés, se genera otra en Meta.

**Si la cuenta de WhatsApp es de otra empresa** (por ejemplo, de un cliente al que le instalás el CRM), Meta pide que te registres como proveedor (*Tech Provider*) y que apruebe tu app. Lleva tiempo: averigualo antes de prometer una fecha. El CRM trabaja con una sola app de Meta para todos los números.

## Cómo funciona

- **Las 24 horas.** Después de cada mensaje del cliente hay 24 horas para escribirle libremente. Pasado ese tiempo, WhatsApp solo deja mandar una **plantilla**: un texto que Meta aprobó antes. Cuando la persona contesta, se abren otras 24 horas.
- **Plantillas.** Se crean en el administrador de WhatsApp de Meta. El CRM puede completar solo las que no llevan datos o llevan uno, el nombre. No usa las que tienen imagen arriba o botones con datos.
- **El agente** espera unos segundos por si la persona sigue escribiendo, y contesta todo junto. Si no sabe, si falla o si el mensaje no sale, frena y la charla aparece primera en Chats con el motivo.
- **Si escribís vos**, la charla pasa a vos y el agente no se mete hasta que toques **Devolver al agente**.
- **BAJA.** Quien responde BAJA (o STOP) deja de recibir los mensajes automáticos y se le confirma. Si después pregunta algo, se le contesta igual. Con ALTA los vuelve a recibir. Conviene que las plantillas de difusión terminen con “Respondé BAJA para no recibir más”.
- **Seguimientos.** Cuando un contacto lleva los días elegidos en una etapa, el CRM crea una tarea o le escribe, una sola vez por cada paso por esa etapa. Escribe de 9 a 20 y nunca en medio de una charla. Si no puede mandarlo, deja la tarea con el porqué. Se puede escribir `{nombre}` en el texto.

Meta exige que la persona haya aceptado que le escribas, y que quien habla con un asistente automático pueda pasar a una persona.

## Qué cuesta

Lo cobra Meta, por mensaje entregado, a la tarjeta de la cuenta de WhatsApp. A números de Argentina, en dólares:

| Mensaje | Precio |
| --- | --- |
| Respuestas dentro de las 24 horas | 1.000 gratis por mes por número; después, 0,026 cada una |
| Plantilla de aviso (utilidad) | 0,026 |
| Plantilla de promoción (marketing) | 0,0618 |

- Los 1.000 gratis no se acumulan. **Sin un medio de pago cargado, al pasarlos Meta deja de entregar.**
- Cada globo cuenta: una respuesta en tres mensajes son tres. El agente contesta en uno solo.
- Recibir mensajes no se cobra.
- Al principio se le puede escribir primero, con plantillas, a 250 personas distintas cada 24 horas, sumando todos los números de la misma cuenta de Meta. Verificando el negocio, y si Meta lo aprueba, sube a 2.000.
- Aparte está lo que cobra la IA por cada respuesta del agente.

## La tarea que corre sola

El servidor revisa cada 15 minutos si quedó algo sin contestar y hace los seguimientos. Está en `vercel.json`. Las respuestas normales no dependen de esto: salen apenas entra el mensaje.

| Plan de Vercel | Cada cuánto puede correr |
| --- | --- |
| Hobby (gratis) | Como mucho cada 15 minutos, y puede arrancar hasta 15 minutos después. 5.000 corridas por mes; así como está usa unas 3.000. |
| Pro | Hasta cada minuto. |

Esos límites son de *Vercel Schedules*, que todavía está en beta: pueden cambiar. En Pro se puede poner `*/5 * * * *` para retomar antes lo que se cortó; cada corrida despierta la base de datos, así que también gasta más. En Hobby, un horario más seguido que cada 15 minutos no se acepta. En las versiones de prueba (*previews*) la tarea queda apagada.

## Qué puede fallar

| Qué ves | Qué pasa | Qué hacer |
| --- | --- | --- |
| No entra ningún mensaje | Falta suscribir **messages**, la app no está en Live, o `WHATSAPP_APP_SECRET` no es el de esa app | Repasá el punto 2. En Vercel, los registros de `/api/whatsapp` muestran 401 si la clave secreta no coincide y 503 si falta. |
| “La clave venció o ya no sirve” | Se cargó la clave de prueba, o alguien la anuló | Generá otra con el usuario del sistema y cargala en Ajustes, WhatsApp, Cambiar la clave. |
| “Esa clave es de otra app de Meta” | La clave salió de una app distinta de la que recibe los avisos | Generala eligiendo la misma app. |
| “Falta registrar el número” | Es nuevo y nunca se usó con la API | Elegí un PIN de 6 números y volvé a probar. Meta permite 10 intentos cada 3 días. |
| “El PIN no coincide” | Ese número ya tenía uno | Usá el de antes o cambialo en el administrador de WhatsApp. |
| “Falta un medio de pago” | Se terminaron los gratis, o rechazaron la tarjeta | Cargá otra en Meta. |
| “WhatsApp no confirmó si salió” | Se cortó la conexión justo al mandar | No se reenvía solo, para no mandarlo dos veces. Si le llegó, el aviso cambia a “Entregado”; si no, escribile de nuevo. |
| “No se pudo entregar” | El número no tiene WhatsApp, o tiene una versión muy vieja | Llamalo. |
| “WhatsApp está frenando los envíos” | Se mandó mucho en poco tiempo, o varias personas bloquearon o denunciaron al negocio | Esperá, y mandá solo a quien lo pidió. |

## Lo que todavía no hace

- Los audios, fotos y archivos se ven y se bajan desde el CRM, pero el agente no los entiende, y a los 7 días WhatsApp los borra. Está explicado en [avisos.md](avisos.md).
- No manda fotos ni archivos.
- No importa los chats de antes de conectar el número.
- Un solo número por negocio.
