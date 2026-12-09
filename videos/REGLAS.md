# Reglas de producción · videos del CRM

Validadas por el propietario con el piloto del video 10 (07/12/2026). Si una regla cambia, se cambia acá primero.

## Formato

- **Celular:** 9:16, 1080 × 1920, 30 fps. Captura: 412 × 750 px CSS a DPR 3 (Galaxy S24 Ultra).
- **Escritorio:** 16:9, 1920 × 1080, 30 fps.
- El celular se dibuja en edición: marco de titanio, barra de estado Android (10:30), barra de Chrome con `crm.hospeda.com.ar` y navegación de tres botones.
- **Portada:** unos 3 s, con la píldora del capítulo, el título y Hospedín. Hospedín aparece solo en la portada.
- **Cierre:** unos 3,5 s, con la frase final y el logo.
- Sin voz en off. Lleva música de fondo y un clic en cada toque. Mezcla final a -14 LUFS, true peak -1,5 dB.

## Carteles

- Una frase corta por cartel, como mucho dos, con voseo y tono directo. Las palabras exactas salen del guion (`guiones/vNN.md`).
- Los nombres de la interfaz van entre «», tal cual aparecen en pantalla.
- **Estilo:** barra oscura `rgba(15,23,42,.93)`, bordes redondeados, texto blanco en negrita de 44 px sobre el lienzo de 1080 px de ancho. Va arriba de la pantalla del celular, no afuera.
- **Ubicación:** abajo si el bloque encuadrado queda en la mitad de arriba; arriba si queda en la de abajo. Nunca tapa lo que nombra; por ejemplo, el cartel que manda a «Mis tareas» va arriba porque la barra inferior está abajo.
- **Duración:** `max(2600, min(4200, 1400 + caracteres × 38))` ms. La acción espera a que se termine de leer.
- Entra y sale con un fundido de 0,3 s.
- Después de «Guardar», el cartel se oculta y el resultado se ve limpio. Recién después un cartel cuenta el resultado.
- Antes de ir a otra página, un cartel dice para qué vamos. Al llegar, otro corto señala la fila que importa.
- Arriba va una píldora con el capítulo, en `#fde68a`.

## Cámara

- Una sola cámara continua. Nunca salta de un punto a otro.
- Cada paso encuadra el bloque completo del que habla: la pregunta con sus opciones, la fila de la lista, el resultado. No encuadra un botón suelto.
- Zoom máximo de 1,55×, con margen. Si el bloque ocupa todo el ancho, no hay zoom.
- Los movimientos usan ease-in-out cúbico y duran entre 0,8 y 1,3 s según la distancia y el cambio de zoom. En los trayectos largos, la cámara se aleja a mitad de camino.
- Después de un toque que cambia la pantalla (se abre un formulario, se guarda), la cámara vuelve enseguida a la página entera. No queda acercada sobre algo que ya no está.
- Si el próximo toque cae fuera de lo que se ve, la cámara se mueve antes a la fila completa de ese toque.
- **Cambio de página:** queda fija la última imagen y la nueva aparece con un fundido de 0,3 s. Sin placas ni barridos de marca.

## Toques

- Un dedo (círculo blanco) viaja hasta cada toque en 0,5 a 1 s. El grabador espera 1,2 s antes de cada toque para dar tiempo.
- El control que se va a tocar lleva un anillo naranja (`#f59e0b`). Al tocar, el dedo se hunde y deja una onda naranja.
- Si el próximo toque viene enseguida, el dedo pasa de uno al otro. Si no, desaparece 1,4 s después.
- El texto se tipea a la vista, con 70 ms por tecla.

## Ritmo de cada paso

Cartel → la cámara va al bloque → el dedo toca → el resultado queda en pantalla un segundo.

## Grabación

- Se graba el CRM real, local, contra una base de demo descartable. Nunca producción.
- La captura arranca recién con la página cargada: el video nunca empieza en blanco.
- Se bloquean WhatsApp, Instagram y Brevo externos.
- Cada paso queda registrado con su caja en coordenadas de la página. El montaje sale de ese registro: regrabar recalcula todo.
- No se encuadra como región algo que se cierra al tocarlo (un calendario, un menú): se encuadra el campo que lo abre.
- Las fechas que se eligen a mano se calculan desde hoy. Si caen en otro mes, el guion tiene que pasar de mes en el calendario.

## Antes de mandar un render

- `check-motion` no muestra saltos de cámara ni de dedo.
- Hojas de cuadros cada 0,2 s alrededor de cada transición: ningún cartel tapa lo que nombra y ningún zoom corta lo que se explica.
- Un cuadro por segundo de todo el video: cada paso tiene su cartel.
- La base de demo terminó en el estado final del guion.
- El sonido lo valida el propietario.
