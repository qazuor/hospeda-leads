# Guiones de los videos para vendedores

Plan y reglas: `docs/plan-videos-vendedores.md`. Plantilla aprobada: `v10.md`. Cada guion arranca en el estado final del anterior (recorrido de escritorio) y lo declara como checkpoint.

| # | Archivo | Título | Disp. | Duración aprox. |
|---|---|---|---|---|
| 1 | `v01.md` | Bienvenida y recorrido | D + M (1M) | 1:45 cada versión |
| 2 | `v02.md` | Tu rutina diaria: Inicio y Ctrl+K | D + M (2M) | 2:00 cada versión |
| 3 | `v03.md` | Agregar un negocio, con el aviso de duplicados | D | 2:00 |
| 4 | `v04.md` | La ficha del negocio | D | 2:15 |
| 5 | `v05.md` | Mis negocios: buscar, filtrar y vistas | D | 2:30 |
| 6 | `v06.md` | Guardar lo que se dijo y anotar qué pasó | D | 1:45 |
| 7 | `v07.md` | Mandar mensajes desde el CRM y la Bandeja | D | 2:45 |
| 8 | `v08.md` | Camino automático: instalar el script de WhatsApp | D | 2:15 |
| 9 | `v09.md` | Camino automático: el panel en WhatsApp Web | D | 2:30 |
| 10 | `v10.md` | Registrar una comunicación desde el celular | M | 2:00 |
| 11 | `v11.md` | Mis tareas y calendario | D + M (11M) | 2:00 cada versión |
| 12 | `v12.md` | Los estados del negocio | D | 3:00 |
| 13 | `v13.md` | La venta | D | 3:00 |
| 14 | `v14.md` | Material y «Para tus redes» | D | 2:00 |
| 15 | `v15.md` | Ganancias y Mis estadísticas | D | 2:30 |
| 16 | `v16.md` | Configuración y problemas comunes | D | 2:15 |

## Etiquetas sin verificar

- `v07.md` #13: que la fila del mensaje en «Historia» muestre «WhatsApp abierto · envío no confirmado» (la etiqueta existe en `src/helpers/messageLabels.ts`; falta confirmar dónde se ve).
- `v07.md` #20: el nombre con que aparece el modelo «Envío de la información · Alojamientos» en la base demo y que se ofrezca para un negocio de rubro «Alojamiento».
- `v08.md` #8: el botón de confirmar de la pestaña simulada de Tampermonkey («Instalar»).

## Datos de la demo que suman los guiones

Además de `demo/seed-v10.ts`:

- «Casa Ceibo» en Concordia, de otra persona y con otro teléfono (v03: 95% parecido, otra ciudad, solo avisa). Confirmar que la búsqueda la lista.
- Un email sin leer de Cabañas Brisa del Palmar, con su aviso (v02 y v07), y el email del negocio.
- Materiales: «Presentación corta · Alojamientos», «Cómo completar tu ficha», uno de «Uso interno» y una pieza de «Para tus redes» (v07, v14).
- Email de Laura Benítez (v14).
- Complejo Las Glicinas con un «No le interesa» de hace 3 meses y su «Retomar» para hoy (v12).
- El cliente de Hospeda de Laura, en prueba, por vincular (v13), y sus pagos sintéticos más un pago a Sofía (v15).
- Script de WhatsApp instalado en el navegador de grabación desde el v08 (ver la nota de abajo).

## Nota para grabar en escritorio

En la computadora, el CRM entero queda bloqueado sin el script instalado y conectado (`src/components/UserscriptRequirement.tsx`), y los botones de WhatsApp e Instagram también (`src/helpers/userscriptGate.ts`). Playwright saltea solo el bloqueo de pantalla completa (`navigator.webdriver`), no el de los botones. Por eso, en el recorrido de escritorio el video 8 va segundo: 1 → 8 → 2 → 3 … El 8 arranca en esa pantalla de bloqueo (la grabación pone `navigator.webdriver` en falso para mostrarla), y del 2 en adelante se graba con el script instalado.
