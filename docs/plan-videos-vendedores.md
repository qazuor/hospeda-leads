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
| 6 | Dos caminos para registrar un contacto | D | Introducción: script automático o carga manual. Si no está registrado, para el CRM no pasó |
| 7 | Mandar mensajes desde el CRM y la Bandeja | D | Primer WhatsApp, con modelo y material. Abrir WhatsApp no cuenta como contacto |
| 8 | Camino automático: instalar el script de WhatsApp | D | Configuración |
| 9 | Camino automático: el panel en WhatsApp Web | D | Laura responde y Sofía registra el chat con el script. El negocio pasa a Contactado |
| 10 | Camino manual: Registrar comunicación | **M** | Sofía lo visita en persona y lo registra desde el celular con «Le interesa». Queda una tarea agendada |
| 11 | Mis tareas y calendario | D+M | Aparece esa tarea y Sofía la pospone |
| 12 | Los estados del negocio | D | Se muestran con los negocios secundarios |
| 13 | La venta | D | Llamada de seguimiento. Sofía marca «Vendido», que queda por confirmar, y Martín confirma |
| 14 | Material y «Para tus redes» | D | Herramienta |
| 15 | Ganancias y Mis estadísticas | D | La comisión de El Ceibo, primero en prueba y después cobrada. Las estadísticas muestran los contactos y la venta de los videos anteriores |
| 16 | Configuración y problemas comunes | D | Cierre |

El video 10 se tiene que entender solo: no da por hecho que el chat ya se registró con el script. Además de la visita en persona y la llamada, muestra el caso «hablé por WhatsApp desde el celular».

Administración queda fuera de la serie: no es para vendedores.

### Dos recorridos

Son los mismos videos en distinto orden:

- **Escritorio, con script:** del 1 al 16.
- **Celular, sin script:** 1M → 2M → 10 → 11M → 3 → 4 → 5 → 6 → 7 → 12 → 13 → 14 → 15 → 16. No incluye el 8 ni el 9.

Para quien trabaja desde el celular, registrar la comunicación a mano es el único camino. Por eso el 10 va tercero en ese recorrido.

## Formato

- **Escritorio:** 16:9, 1920 × 1080. **Celular:** 9:16, con el marco y las medidas del dispositivo de referencia de los videos de Hospeda (Galaxy S24 Ultra, ver `marketing/videos/REGLAS.md` en el repo de Hospeda).
- **Portada** de cada video con el título, el número de capítulo y Hospedín. **Hospedín aparece solo en la portada**, no dentro del video.
- **Sin voz en off:** textos explicativos en pantalla y música de fondo.
- Resaltado de cada click, botón y campo a medida que se usa. Zoom y paneo donde ayuden a leer, con movimientos suaves (ease senoidal, sin tirones). Las cargas de página se cortan.
- Audio normalizado a -14 LUFS, igual que en los videos de Hospeda.

### Estilo de los textos

Tienen que ser como los del video anterior a la spec 111 (worktree `hospeda-crm-seller-video`, `scripts/seller-video/chapters/*.ts` y `lib/overlay.ts`):

- Una frase corta por cartel, con voseo y tono directo: «Antes de crear, buscalo: por nombre, ciudad o teléfono.»
- Los nombres de la interfaz van entre «», tal cual aparecen en pantalla.
- Cada cartel explica la consecuencia y avisa de las trampas: «Recién al tocar «Enviar email» sale el correo.», «Ojo: …».
- Un cartel por vez, entre 2,6 y 4,2 segundos según el largo. La acción espera a que se termine de leer.
- El cartel es una barra oscura redondeada abajo, y sube arriba cuando la acción ocurre en la parte de abajo de la pantalla. Arriba va una píldora con el capítulo. Se ve un cursor con una onda en cada click y un anillo naranja que resalta el control, con el resto de la pantalla atenuado.

## Cómo se produce

- **Dónde vive:** una carpeta `videos/` en este repo, con su propio `package.json`. Se copia y se adapta el pipeline de `marketing/videos` del repo de Hospeda (Playwright + Remotion). Los archivos pesados (Hospedín, audio, tomas y renders) quedan fuera del repo, en `$HOSPEDA_MARKETING_ASSETS_DIR`, y se comparten con Hospeda.
- **Grabación:** Playwright graba el CRM real, construido desde `origin/main`. Registra cada acción con su caja en pantalla. Los carteles, el cursor, el resaltado y el zoom se dibujan después en Remotion, no quedan pegados en la toma: así el zoom no agranda los carteles. Regrabar recalcula el montaje solo.
- **Datos:** una base PostgreSQL de demo, local y descartable. Nunca producción. Ningún email sale de verdad: Brevo queda simulado.
- **Continuidad:** cada video arranca desde un checkpoint de la base, el estado en que la dejó el video anterior. Así cualquier video se puede regrabar solo sin romper la historia.
- **Ganancias:** se cargan eventos sintéticos de Hospeda a nombre de El Ceibo y pasan por el procesador real (`hospedaProcessor`), con los fixtures de `scripts/lib/hospedaFixtures`. No se insertan filas sueltas en el ledger: así los totales y los estados quedan coherentes.
- **WhatsApp Web e Instagram:** se usan páginas que los simulan, con el script real corriendo encima, igual que en el intento anterior. No aparecen números ni chats reales. El link `wa.me` se bloquea para que no abra el WhatsApp real.

## Antecedente

El 05/11/2026 se armó un grabador en el worktree `hospeda-crm-seller-video` (rama `chore/seller-video`, sin commitear). Sacaba un solo video de 13:48, con ffmpeg. Graba gestiones, así que sus capítulos ya no sirven. Se reutilizan los mocks (WhatsApp, Instagram, Tampermonkey, Brevo), los checkpoints de base y lo aprendido. Por ejemplo, `tsx` agrega `__name` a las funciones que se serializan, y la redirección de `wa.me` se escapa al WhatsApp real si no se la contesta con HTML.

## Pendientes antes de los guiones

Para verificar en el código:

1. Qué pasa si el vendedor registra un chat con el script y además lo carga a mano: si el CRM lo detecta o queda duplicado. Define qué enseñan los videos 9 y 10.
2. Qué ve hoy un vendedor en «Ganancias» con la integración con Hospeda apagada en producción. Define si el video 15 sale ya o como «próximamente».
3. Cómo mover las fechas de la base de demo para que la historia transcurra en varios días (la tarea «en 3 días») y en varios meses (los pagos).

Para que valide el propietario:

1. La portada: una propuesta visual con Hospedín y el título.
2. La música: si se reutiliza la sintetizada para Hospeda o se genera una propia.
3. Un guion de muestra, para validar el tono antes de escribir los 16.
