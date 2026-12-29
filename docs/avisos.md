# Avisos en el celular y en la computadora

El CRM te puede avisar cuando un cliente necesita a una persona, aunque lo tengas cerrado. No hay que instalar ninguna aplicación.

## Cuándo avisa

- **El agente frenó.** No sabía algo, o el cliente pidió hablar con alguien.
- **Te escribieron.** Un cliente mandó un mensaje en una charla que lleva una persona, o con el agente apagado. Avisa por el primero sin leer, no por cada uno.
- **Alguien sigue esperando.** Pasó media hora y nadie lo miró ni contestó. Es un solo recordatorio, entre las 9 y las 21 del negocio; si son varios, los junta. Puede llegar un rato después de la media hora: el CRM lo revisa cada 15 minutos.

El aviso dice de qué negocio es y que alguien espera. No dice quién es ni qué escribió, porque se ve con el teléfono bloqueado. Al tocarlo se abre esa charla.

Además, la solapa **Chats** muestra cuántas charlas esperan a una persona. El mismo número aparece en la pestaña del navegador.

## Cómo prenderlos

Se hace una vez en cada aparato, desde **Tus negocios, Avisos**.

### Android

1. Abrí el CRM con Chrome y entrá con tu cuenta.
2. Entrá en **Avisos** y tocá **Prender avisos en este aparato**.
3. Cuando el teléfono pregunte, tocá **Permitir**.
4. Tocá **Mandarme uno de prueba**.

### iPhone y iPad

Hace falta iOS 16.4 o más nuevo. Apple solo permite estos avisos si el CRM está agregado a la pantalla de inicio.

1. Abrí el CRM con **Safari**.
2. Tocá **Compartir** y después **Agregar a Inicio**. Si no aparece, bajá hasta **Editar acciones** y agregalo.
3. Si ves **Abrir como app web**, dejalo activado. Tocá **Agregar**.
4. Cerrá Safari y abrí el CRM **desde el ícono nuevo**. Te va a pedir que entres otra vez.
5. Entrá en **Avisos**, tocá **Prender avisos en este aparato** y después **Permitir**.
6. Tocá **Mandarme uno de prueba**.

### Computadora

1. Abrí el CRM con Chrome, Edge, Firefox o Safari (en Mac, desde macOS 13).
2. Entrá en **Avisos**, tocá **Prender avisos en este aparato** y después **Permitir**.
3. Tocá **Mandarme uno de prueba**.

En una ventana de incógnito no funcionan.

## Elegir y apagar

En la misma pantalla marcás de qué negocios querés que te avise ese aparato. **Apagar en este aparato** los saca todos.

Si tocás **Salir**, ese aparato deja de avisar. Si te sacan de un negocio, dejás de recibir sus avisos en el momento.

## Si no llegan

| Qué pasa | Qué hacer |
| --- | --- |
| La pantalla dice que están bloqueados | En algún momento se tocó “No permitir”. En Chrome o Edge: el ícono a la izquierda de la dirección, permisos del sitio, notificaciones. En iPhone: Ajustes, Notificaciones, CRM. Después volvé a cargar la página. |
| Mandás el de prueba y no aparece | Fijate que no esté en “No molestar” ni en un modo de concentración, y que el navegador tenga permiso para notificar en los ajustes del aparato. |
| Llegan tarde en Android | El ahorro de batería los demora. Sacale la restricción al navegador. |
| En la computadora no llega nada | El navegador tiene que estar abierto, aunque sea sin el CRM a la vista. |
| Llegaban y dejaron de llegar | El navegador a veces los da de baja solo. Volvé a prenderlos en **Avisos**. En Chats, arriba de la lista, dice si ese aparato avisa. |
| Dice que no están configurados en el servidor | Falta el paso que sigue. Lo hace quien instaló el CRM. |

## Para quien instala el CRM

Hace falta una sola clave, que se genera una vez:

```bash
npm run clave:avisos
```

Eso escribe un renglón que empieza con `AVISOS_CLAVE=`. Cargalo como variable de entorno del servidor (en Vercel: Settings, Environment Variables) y volvé a publicar. Es secreta: no va en el repo ni en un chat.

- Sin esa clave, el resto del CRM anda igual y la pantalla de Avisos lo aclara.
- Si la cambiás, todos tienen que prender los avisos de nuevo.
- La dirección del CRM tiene que empezar con `https://`.
- Los avisos viajan cifrados y los entregan Google, Apple, Mozilla o Microsoft, según el navegador. No tienen costo.

# Audios, fotos y archivos en Chats

El audio se escucha, la foto se ve y se agranda al tocarla, el video se reproduce y los documentos se bajan.

- **WhatsApp los guarda 7 días.** El CRM no se queda con una copia: después de ese tiempo dice que el archivo ya no está. Si uno te importa, bajalo antes.
- El límite es de 100 MB por archivo.
- En iPhone, los audios de WhatsApp se escuchan desde iOS 18.4. En uno más viejo, usá **Bajar**.
- Un archivo de un tipo poco habitual se baja con una advertencia y nunca se abre dentro del CRM. Abrilo solo si lo estabas esperando.
- Los que llegaron antes de esta versión no se pueden abrir.

# Respuestas rápidas

Son textos cortos que el equipo repite, como la dirección o los horarios. Aparecen arriba del casillero: al tocar una se escribe sola, y la mandás vos. Donde diga `{nombre}` pone el nombre del cliente. Las crea y las cambia quien administra el negocio, desde la misma charla. Entran hasta 30.
