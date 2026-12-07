# Plan de videos de capacitación para vendedores

Plan acordado con el propietario el 07/12/2026. Solo planificación: todavía no hay guiones ni grabaciones.

Fuente de lo que hace hoy el CRM: la ayuda de la aplicación (`src/content/user-guide.json`). `guia-capacitacion-vendedores.md` y `guia-de-uso.md` siguen hablando de gestiones, que se quitaron con la spec 111. No usarlas como fuente de los guiones.

## Objetivo

Una serie de videos cortos, uno por tarea, para que un vendedor aprenda a usar el CRM. Cada video se entiende solo, pero todos cuentan **una misma historia**: lo que pasa en un video deja el CRM en el estado con el que arranca el siguiente. La ganancia que se ve en el video de Ganancias sale de la venta que se ve en el video de la venta.

## La historia

Todos los nombres son inventados. La ciudad es real (Litoral).

- **Vendedora:** Sofía. **Admin:** Martín.
- **Negocio protagonista:** «Casa de Campo El Ceibo», con Laura como dueña. Es el mismo negocio que publica su alojamiento en el video A1 de Hospeda. Así la historia sigue entre los dos productos: Sofía le vende, Laura publica, empieza la prueba, paga y Sofía cobra su comisión.
- **Negocios secundarios**, para los casos que El Ceibo no recorre:
  - uno que no está interesado y después se retoma;
  - uno con «No contactar»;
  - uno que no existe;
  - uno derivado al admin.

## Los videos

Orden de la historia. D = escritorio, M = celular, D+M = una versión de cada uno.

| # | Video | Disp. | Qué le pasa a El Ceibo |
|---|---|---|---|
| 1 | Bienvenida y recorrido | D+M | Todavía nada. En el celular, el menú cambia: barra inferior y «Más» |
| 2 | Tu rutina diaria: Inicio y Ctrl+K | D+M | Todavía nada. El 2M termina con una placa que lleva al video 10 |
| 3 | Agregar un negocio, con el aviso de duplicados | D | Sofía carga El Ceibo |
| 4 | La ficha del negocio | D | Suma a Laura y una nota |
| 5 | Mis negocios: buscar, filtrar y vistas | D | Lo encuentra entre los demás |
| 6 | Guardar lo que se dijo y anotar qué pasó | D | Introducción. El script guarda los mensajes del chat de WhatsApp Web. «Registrar comunicación» anota el resultado, y es lo único que cambia el estado y agenda la próxima tarea. Una llamada, una visita o un WhatsApp desde el celular se registran solo a mano. El resultado se registra una sola vez por conversación |
| 7 | Mandar mensajes desde el CRM y la Bandeja | D | Primer WhatsApp, con modelo y material. Abrir WhatsApp no cuenta como contacto |
| 8 | Camino automático: instalar el script de WhatsApp | D | Configuración |
| 9 | Camino automático: el panel en WhatsApp Web | D | Laura responde y Sofía guarda los mensajes con el script. Después toca «Registrar comunicación» en el panel, que abre la ficha con WhatsApp ya elegido, y anota «Hablamos». Recién ahí el negocio pasa a Contactado |
| 10 | Camino manual: Registrar comunicación | **M** | Sofía lo visita en persona y lo registra desde el celular con «Le interesa». Queda una tarea agendada |
| 11 | Mis tareas y calendario | D+M | Aparece esa tarea y Sofía la pospone |
| 12 | Los estados del negocio | D | Se muestran con los negocios secundarios |
| 13 | La venta | D | Llamada de seguimiento. Sofía marca «Vendido», que queda por confirmar, y Martín confirma. Laura publica en Hospeda (video A1). Martín vincula su cuenta de Hospeda con El Ceibo, y sin ese vínculo no se genera ninguna ganancia |
| 14 | Material y «Para tus redes» | D | Herramienta |
| 15 | Ganancias y Mis estadísticas | D | Las ganancias de El Ceibo mes a mes: «Venta inicial · pago 1» y «pago 2», el saldo ganado y cobrado, y el avance del bono por cantidad. La prueba no genera ganancia y el vendedor no la ve. Se graba ya y se publica recién cuando «Mis ganancias» esté activo en producción. Las estadísticas muestran los contactos y la venta de los videos anteriores |
| 16 | Configuración y problemas comunes | D | Cierre |

El video 10 se tiene que entender solo: no da por hecho que el chat ya se registró con el script. Además de la visita en persona y la llamada, muestra el caso «hablé por WhatsApp desde el celular».

Administración queda fuera de la serie: no es para vendedores.

### Dos recorridos

Son los mismos videos en distinto orden:

- **Escritorio, con script:** 1 → 8 → 2 → 3 → 4 → 5 → 6 → 7 → 9 → 10 → … → 16. La instalación del script va segunda porque, sin el script, el CRM queda bloqueado en la computadora desde el primer ingreso.
- **Celular, sin script:** 1M → 2M → 10 → 11M → 3 → 4 → 5 → 6 → 7 → 12 → 13 → 14 → 15 → 16. No incluye el 8 ni el 9.

Para quien trabaja desde el celular, registrar la comunicación a mano es el único camino. Por eso el 10 va tercero en ese recorrido.

## Formato

- **Escritorio:** 16:9, 1920 × 1080. **Celular:** 9:16, con el marco y las medidas del dispositivo de referencia de los videos de Hospeda (Galaxy S24 Ultra, ver `marketing/videos/REGLAS.md` en el repo de Hospeda).
- **Portada** de cada video con el título, el número de capítulo y Hospedín. **Hospedín aparece solo en la portada**, no dentro del video.
- **Sin voz en off:** textos explicativos en pantalla y música de fondo.
- Resaltado de cada click, botón y campo a medida que se usa, con un dedo que viaja hasta cada toque. Una sola cámara continua que encuadra el bloque que se explica, con movimientos suaves. Los cambios de página se funden.
- Las reglas de detalle, validadas con el piloto del video 10, están en `videos/REGLAS.md`. Los guiones, en `videos/guiones/`.
- Audio normalizado a -14 LUFS, igual que en los videos de Hospeda.

### Estilo de los textos

Tienen que ser como los del video anterior a la spec 111 (worktree `hospeda-crm-seller-video`, `scripts/seller-video/chapters/*.ts` y `lib/overlay.ts`):

- Una frase corta por cartel, con voseo y tono directo: «Antes de crear, buscalo: por nombre, ciudad o teléfono.»
- Los nombres de la interfaz van entre «», tal cual aparecen en pantalla.
- Cada cartel explica la consecuencia y avisa de las trampas: «Recién al tocar «Enviar email» sale el correo.», «Ojo: …».
- Un cartel por vez, entre 2,6 y 4,2 segundos según el largo. La acción espera a que se termine de leer.
- El cartel es una barra oscura redondeada y grande, encima de la pantalla y pegada a la acción. Va abajo, y sube arriba cuando lo que nombra está en la parte de abajo: nunca lo tapa. Arriba va una píldora con el capítulo. Un dedo viaja hasta cada toque, deja una onda y un anillo naranja resalta el control.
- Antes de ir a otra página, un cartel dice para qué. Después de guardar, el cartel se oculta y otro cuenta el resultado.

## Cómo se produce

- **Dónde vive:** una carpeta `videos/` en este repo, con su propio `package.json`. Se copia y se adapta el pipeline de `marketing/videos` del repo de Hospeda (Playwright + Remotion). Los archivos pesados (Hospedín, audio, tomas y renders) quedan fuera del repo, en `$HOSPEDA_MARKETING_ASSETS_DIR`, y se comparten con Hospeda.
- **Grabación:** Playwright graba el CRM real, construido desde `origin/main`. Registra cada acción con su caja en pantalla. Los carteles, el cursor, el resaltado y el zoom se dibujan después en Remotion, no quedan pegados en la toma: así el zoom no agranda los carteles. Regrabar recalcula el montaje solo.
- **Datos:** una base PostgreSQL de demo, local y descartable. Nunca producción. Ningún email sale de verdad: Brevo queda simulado.
- **Continuidad:** cada video arranca desde un checkpoint de la base, el estado en que la dejó el video anterior. Así cualquier video se puede regrabar solo sin romper la historia.
- **Ganancias:**
  - Se cargan eventos sintéticos de Hospeda a nombre de El Ceibo con `storeHospedaEvent` y se procesan con `kickHospedaProcessor`. Así pasan por el procesador real, igual que en `scripts/test-hospeda-earnings.ts`, con los fixtures de `scripts/lib/hospedaFixtures`. No se insertan filas sueltas en el ledger: así los totales quedan coherentes.
  - Solo hace falta `HOSPEDA_EARNINGS_START_DATE`, con una fecha anterior al primer pago. La integración (`HOSPEDA_INTEGRATION_ENABLED`, webhook, pull) queda apagada.
  - Las ganancias aparecen recién cuando un admin confirma el vínculo entre el cliente de Hospeda y el negocio.
  - El vendedor tiene que ingresar con el mismo email que figura como vendedor en el ledger.
  - En producción esa variable no está cargada. Hoy el vendedor ve en «Mis ganancias»: «Las ganancias reales todavía no están activadas. Mientras tanto, usá el simulador…».
- **Fechas:**
  - El CRM no tiene un reloj que se pueda falsear. Usa tres a la vez: Node, el `now()` de Postgres y el reloj del navegador. Falsear uno solo los descoordina.
  - Todo se graba con la hora real. Entre un checkpoint y el siguiente, un script SQL corre hacia atrás, en una sola transacción, las fechas de tareas, actividades, journal, notas, mensajes, ventas y negocios. Así la tarea «en 3 días» puede aparecer vencida en el video siguiente.
  - `due_date` y `due_at` se corren juntas, para que coincidan en el mismo día de Argentina.
  - Los pagos de Hospeda se cargan directamente con `occurredAt` en meses pasados, relativos al mes actual.
  - Las sesiones vencen a los 7 días, así que cada video arranca con un login nuevo.
  - La lista de tablas y columnas del script de fechas se verifica contra el esquema antes de usarla, y se mantiene cuando se agregan columnas.
- **WhatsApp Web e Instagram:** se usan páginas que los simulan, con el script real corriendo encima, igual que en el intento anterior. No aparecen números ni chats reales. El link `wa.me` se bloquea para que no abra el WhatsApp real.

## Antecedente

El 05/11/2026 se armó un grabador en el worktree `hospeda-crm-seller-video` (rama `chore/seller-video`, sin commitear). Sacaba un solo video de 13:48, con ffmpeg. Graba gestiones, así que sus capítulos ya no sirven. Se reutilizan los mocks (WhatsApp, Instagram, Tampermonkey, Brevo), los checkpoints de base y lo aprendido. Por ejemplo, `tsx` agrega `__name` a las funciones que se serializan, y la redirección de `wa.me` se escapa al WhatsApp real si no se la contesta con HTML.

## Lo que se verificó en el código (07/12/2026)

1. **Script y carga manual.**
   - El script guarda solo los mensajes, sin duplicarlos: deduplica por el id de WhatsApp. Deja una actividad sin resultado.
   - El script no cambia el estado del negocio ni crea tareas.
   - El resultado se registra únicamente con «Registrar comunicación». Un envío sin resultado queda en «Anotá cómo salió» hasta 7 días.
   - No hay control cruzado. Si el vendedor carga a mano la misma conversación que ya guardó el script, quedan dos entradas en la historia y el CRM no avisa.
   - Mientras el negocio está en «Nuevo», el script no guarda los envíos del vendedor: ahí hace falta «Registrar comunicación».
   - Un WhatsApp preparado desde el CRM y enviado con el script no se duplica.
2. **Ganancias.** La pestaña «Mis ganancias» se ve siempre. Lo único que la activa es `HOSPEDA_EARNINGS_START_DATE`, que en producción no está cargada. Decisión: el video 15 se graba ya y se publica cuando se active.
3. **Fechas.** Ver «Fechas» en «Cómo se produce».

## Decisiones de los guiones

- **Estado «Nuevo»:** en el video 7, Sofía manda el primer WhatsApp con el modelo «Verificación del negocio», el único que se puede mandar desde el CRM mientras el negocio está en «Nuevo». En el video 9, el script vincula ese envío preparado y, al registrar «Hablamos», El Ceibo pasa a «Contactado». En el recorrido de celular, el paso de «Nuevo» a «Contactado» se ve en el video 10, con un «Hablamos» registrado a mano.
- **Piloto validado (07/12/2026):** el video 10 validó el tono de los carteles, la portada y el montaje. La música es provisoria: la sintetizada para Hospeda.
