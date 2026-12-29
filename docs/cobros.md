# Cobrar la seña con Mercado Pago

Con esto el agente ofrece el horario, guarda el lugar, manda el enlace de pago por WhatsApp y confirma el turno solo cuando entra la plata. La plata va directo a la cuenta de Mercado Pago del negocio: el CRM no la toca, no se queda con nada y no la puede devolver. Los pasos de Mercado Pago se leyeron en su documentación el 29/12/2026; si una pantalla cambió, el nombre de lo que buscás debería ser parecido.

## Antes de empezar

- La cuenta de Mercado Pago **del negocio**, de Argentina. Entrá con esa cuenta y no con la tuya: la plata va a donde estén hechas las claves.
- El CRM ya publicado, con su dirección `https://`. En una computadora, sin publicar, Mercado Pago no puede avisar que alguien pagó.
- Mercado Pago cobra una comisión por cada pago. Depende del plazo y del medio: fijate en la cuenta del negocio antes de decidir cuánto pedir de seña.

## 1. Crear la aplicación en Mercado Pago

1. Entrá a [mercadopago.com.ar/developers](https://www.mercadopago.com.ar/developers) con la cuenta del negocio y abrí **Tus integraciones**.
2. Tocá **Crear aplicación**. Ponele un nombre, por ejemplo “Turnos”. Cuando pregunte, es un cobro **online** con **Checkout Pro**; si pide elegir una API, la de **Preferencias**.
3. Adentro de la aplicación, buscá **Producción, Credenciales de producción**. Pide el rubro y una página web (puede ser la del CRM). Aceptá las condiciones y tocá **Activar**.
4. Copiá el **Access Token**. Empieza con `APP_USR-`. La *Public Key* no sirve para esto.

## 2. Avisos de pago

Es lo que hace que el turno se confirme en el momento.

1. En el CRM, **Ajustes, Cobros**, tocá **Copiar dirección**. Cada negocio tiene la suya.
2. En la aplicación de Mercado Pago, andá a **Webhooks, Configurar notificaciones**, y pegala como **URL de producción**.
3. Marcá los eventos **Pagos** y **Contracargos**, y guardá.
4. Al guardar aparece la **clave secreta**. Copiala.

## 3. Conectar

1. En **Ajustes, Cobros**, pegá el Access Token y la clave secreta, y tocá **Comprobar y conectar**. El CRM le pregunta a Mercado Pago de quién es la cuenta antes de guardar.
2. Fijate que el nombre que aparece sea el del negocio.
3. Elegí **cuánto se guarda el lugar**. Viene en 1 hora. Nunca se guarda más allá de la hora del turno.
4. En **Ajustes, Servicios y horarios**, ponele la seña a cada servicio que la lleve. Los que no tengan se reservan como siempre.

Las dos claves se guardan cifradas y no se vuelven a mostrar. Quien tenga el Access Token puede operar con esa cuenta: no lo mandes por WhatsApp ni por correo.

## 4. Probarlo antes de usarlo con clientes

1. En **Ajustes, Agente**, probá pedir un turno en el chat de prueba. Ahí todo es simulado: no se reserva ni se cobra nada.
2. Después hacé una prueba de verdad: ponele una seña baja a un servicio, escribile al número del negocio desde otro teléfono, reservá y pagá con una cuenta distinta de la que cobra.
3. Tiene que llegar el mensaje de confirmación y el turno tiene que pasar a **Reservado** en la Agenda. Si pagaste y no pasa nada en un minuto, mirá “Qué puede fallar”.
4. Cancelá el turno, devolvé el pago desde Mercado Pago y volvé a poner la seña que va.

## Cómo funciona

- **El agente** dice el monto, manda el enlace y avisa hasta cuándo se guarda el lugar. No dice que el turno está confirmado hasta que entró la plata. Si la persona vuelve a escribir, le pasa el mismo enlace.
- **Medios de pago.** Se puede pagar con tarjeta o con dinero en cuenta. Rapipago y Pago Fácil están sacados a propósito: tardan en acreditarse y el lugar vencería antes.
- **Cuando paga**, el turno queda reservado, al cliente le llega la confirmación con el día y la hora, y en su ficha queda una nota.
- **Si pasaron más de 24 horas** desde su último mensaje, WhatsApp no deja escribirle: el turno se confirma igual y te queda una tarea para avisarle.
- **Si no paga a tiempo**, el lugar se puede ofrecer a otra persona. Antes de soltarlo del todo, el CRM le pregunta a Mercado Pago si el pago entró.
- **Si paga tarde** y el lugar sigue libre, se confirma igual. Si ya lo ocupó otra persona, al cliente se le dice que se recibió el pago y que lo va a contactar alguien del equipo. La charla pasa a vos, con una tarea: ofrecele otro horario o devolvele la plata.
- **Si entra otro monto**, el turno no se confirma solo y queda una tarea para que lo mires.
- **Si hay una devolución, un reclamo o un contracargo** (el banco le saca la plata al negocio porque el cliente desconoció el pago), la seña queda marcada y te llega una tarea. El turno no se cancela solo.

## En la Agenda

El turno que espera la seña se ve en amarillo y dice hasta cuándo se guarda. Tocándolo podés:

| Botón | Qué hace |
| --- | --- |
| Copiar el enlace de pago | Para mandárselo vos |
| Cobrada a mano | Te pagó en efectivo o por transferencia. El turno queda reservado y el enlace deja de servir |
| Confirmar sin seña | Queda reservado y no se cobra |
| Reprogramar | Lo mueve sin perder la seña, paga o por pagar |
| Soltar el lugar | Lo cancela y el enlace deja de servir |

Cuando sacás un turno a mano, podés marcar **Pedir la seña** y copiar el enlace. Si no la marcás, se reserva como siempre.

Cancelar un turno con la seña paga **no devuelve la plata**. Se devuelve desde Mercado Pago, buscando el pago en la actividad de la cuenta. Hay 180 días desde que se cobró. El agente nunca cancela solo un turno con la seña paga: se lo pasa a una persona.

## Desconectar o cambiar de cuenta

- Si las claves cambiaron pero la cuenta es la misma, usá **Cambiar las claves**.
- Para pasar a otra cuenta, primero desconectá la que está.
- Al desconectar se borran las claves. Los turnos que esperaban la seña quedan **reservados sin cobrar**, con una tarea por cada uno para que mires en Mercado Pago si pagaron. Desde ahí el agente reserva sin pedir seña.
- Lo que se paga después de desconectar no se ve en el CRM. Conviene hacerlo cuando no hay nadie esperando.

## Qué puede fallar

| Qué ves | Qué pasa | Qué hacer |
| --- | --- | --- |
| “Mercado Pago no reconoce ese Access Token” | Se copió incompleto, es la Public Key o es el de otra aplicación | Copialo de nuevo desde Credenciales de producción |
| Pagaron y el turno sigue esperando | No está cargada la dirección de los avisos, falta marcar **Pagos**, o la clave secreta no es la de esa aplicación | Repasá el punto 2. En Vercel, los registros de `/api/mercadopago` muestran 401 si la clave secreta no coincide. Mientras tanto el pago no se pierde: cuando vence la espera, el CRM le pregunta a Mercado Pago y confirma |
| El agente pasa la charla a una persona con “no se pudo hacer el enlace” | Mercado Pago no contestó, o las claves dejaron de servir | El lugar quedó libre: contestale y reservale vos. Si se repite, cambiá las claves |
| “Revisar la seña” en un turno | Pagó menos, o en más de una parte y falta una | Mirá el pago en Mercado Pago. Con **Cobrada a mano** o **Confirmar sin seña** queda reservado |
| “Puede que haya pagado dos veces” | Entraron dos pagos por la misma seña | Devolvé uno desde Mercado Pago |

## Lo que todavía no hace

- No devuelve plata, ni descuenta la seña del total: eso lo lleva el negocio.
- El agente que recibe tus pedidos (“Pedile algo al agente”) reserva sin seña. Para pedirla, usá la Agenda.
- Una sola cuenta de Mercado Pago por negocio, y solo en pesos.
- Se cobra con una clave por negocio, que carga quien lo administra. Conectar la cuenta con un botón, sin copiar claves, necesita un trámite aparte con Mercado Pago.
