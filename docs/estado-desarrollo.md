## Vincular clientes de Hospeda con más datos y responsables activos en el filtro — 26/12/2026

Rama `feat/hospeda-link-business-info`, PR a `staging`. Sin migración.

- «Clientes de Hospeda»: cada negocio candidato muestra estado, teléfono, WhatsApp, email, dirección, personas, rubro y responsable antes de elegirlo, y «Ver ficha» lo abre en otra pestaña. Los datos se leen en el momento (`businesses` en el detalle del vínculo), no de la sugerencia guardada.
- Lista de negocios (básica y avanzada): el filtro «Responsable» ofrece solo usuarios activos que aceptaron la invitación (`responsibleFilterUsers`). `/_api/settings` ahora informa también a los vendedores quién está inactivo (`deactivatedAt`) y no les manda los invitados pendientes. Un usuario inactivo sigue apareciendo solo si el filtro aplicado ya lo usa.
- Validación local: typecheck, build, Vitest puntual y `test:hospeda-linking` y `test:user-admin` contra Postgres descartable. Suite completa: en CI.

## Registro: un usuario invitado siempre necesita su enlace — 26/12/2026

Rama `fix/register-requires-invite`, PR a `staging`. Sin migración. Con la invitación vencida, cualquiera que supiera el email podía registrarse sin el enlace y quedarse con la cuenta y su rol. Ahora `register_with_password` rechaza (403) a todo usuario existente que no traiga un enlace vigente; un administrador lo reenvía desde Ajustes. Validación local: typecheck y `test:user-admin` contra Postgres descartable. Suite completa: en CI.

## Audios de WhatsApp transcriptos al reproducirlos — 25/12/2026

Rama `feat/whatsapp-audio-transcripts`, PR a `staging`. Script 2.4.0. Sin migración. Regla en `decisiones.md`.

- Servidor: `messageTranscript.ts` completa el mensaje registrado; lo llaman `/_api/userscript/transcribe` (devuelve `applied`) y `/register` cuando el mensaje ya existía.
- Script: `playedTranscripts.ts` escucha las reproducciones y `previewAudio.ts` ya no le asigna al audio anterior el que WhatsApp reproduce solo.
- Validación local: typecheck, build, Vitest del script y de las tarjetas, `test:message-media` y `test:userscript` contra Postgres descartable. Suite completa: en CI. Falta probarlo en WhatsApp Web real.

## Diálogo de contacto: modelos primero — 24/12/2026

#478, en producción desde el 25/12/2026 (#479). Los vendedores no veían los mensajes modelo: «Escribir un mensaje nuevo» quedaba antes de la lista. Sin cambios de servidor ni de datos.

- `ContactTemplateList.tsx`: el primer modelo se destaca como «Sugerido para este negocio» (`suggestedTemplateId`: el primero de la lista, salvo que sea de otro propósito) y los demás van debajo en filas compactas. El buscador aparece desde 7 modelos.
- «Escribir desde cero» pasa al pie, siempre visible. «Otra redacción» pasa al borrador y solo aparece si cambiaría el texto (`canRewordTemplate`); arma un borrador nuevo, igual que cambiar de modelo.
- Validación local: typecheck, build, Vitest puntual y `message-template-policy.e2e.ts` a 1280 y 390 px. Suite completa: en CI.

## Estados Contactado, En conversación y Aceptó — 24/12/2026

- Migración 090: estado `in_conversation`, conversión de datos y trigger que pasa Nuevo a Contactado con un envío confirmado.
- «Vendido» pasa a «Aceptó»; las estadísticas cuentan como venta solo lo que llegó a Cliente (`saleStage.ts`).
- Reglas y motivos en `decisiones.md`. Test nuevo de la migración: `npm run test:business-status-path-migration` (dentro de `test:spec111`).
- En producción desde el 24/12/2026 (#475 y #474, promovidos en #476). La migración 090 convirtió 12 negocios: 6 Contactado pasaron a En conversación y 6 Nuevo a Contactado.

## Redistribución: los nuevos ya contactados no se mueven — 23/12/2026

Rama `feat/reassignment-keep-contacted`, PR a `staging`. Regla en `decisiones.md`. Sin migración. Validación local: typecheck, build, Vitest puntual y `test:business-reassignment` contra Postgres descartable. Suite completa: en CI.

## Tabla de usuarios por grupos de datos — 23/12/2026

Rama `feat/users-table-columns`, PR a `staging`. La tabla de «Ajustes del CRM» → «Usuarios» pasa a seis columnas: Usuario (nombre real y visible), Contacto real (email y WhatsApp), Contacto Hospeda (email y WhatsApp asignados), Rol (rol y verticales), Estado y Acciones. Vive en `src/components/UsersTable.tsx`; angosta, cada fila pasa a tarjeta. Sin cambios de servidor ni de datos.

- «WhatsApp real» es `users.phone`, el mismo dato que la persona carga como «Teléfono» en su perfil. En «Editar usuario», «Nombre completo» y «Teléfono» se llaman ahora «Nombre real» y «WhatsApp real».
- Validación local: typecheck, build, `UsersTable.spec.tsx` y revisión visual con datos ficticios a 1440, 1024 y 390 px. Suite completa: en CI.

## Verticales por vendedor — 23/12/2026

Rama `feat/seller-verticals`, PR a `staging`. El admin asigna a cada usuario las verticales que vende y el vendedor recibe solo los mensajes modelo y el material de esas verticales, más los generales (reglas en `decisiones.md`). Migración 089 (`users.sales_verticals`, vacía por defecto: todo sigue igual hasta asignarlas).

- Validación local: typecheck, build, Vitest puntual y, contra Postgres descartable, `test:seller-verticals` (nuevo, en CI), `test:user-admin`, `test:sales-material` y sus variantes, `test:communication`, `test:instagram`, `test:inbound`, `test:permissions` y `test:mcp`. Suite completa y navegador: en CI.
- Siguiente: tras el deploy, asignar las verticales de cada vendedor y revisar que no quede material ni modelos específicos cargados sin vertical, porque los ven todos.

## Vendedores ven todos los negocios, script 2.2.x, tarea con nota y mensajes en cualquier estado — 19/12/2026

Pedidos del propietario del 18–19/12. Todo en `staging` con CI verde; promoción a `main` pedida por el propietario (sin smoke en staging).

- #455 (promovido con #456 el 19/12, en producción): el vendedor ve y abre cualquier negocio no archivado; el ajeno se abre en solo lectura con «A cargo de …» y «Reclamar este negocio» (pedido al admin). Ve quién es el responsable (opción A). La búsqueda Ctrl+K y Tareas siguen la misma regla. Fila «Nota» habilitada en su propio «No contactar» (`canAddNote`).
- #457: «Nueva tarea» con «Nota (opcional)» en el mismo formulario; la nota se guarda en la misma transacción y no se repite en un reintento.
- #458: script 2.2.0. Listas de modelos y material con scroll propio en tablet y pantallas bajas; aviso claro de por qué un chat no registra solo, «Activar» en un toque y confirmación «Se registraron N mensajes». Con el script instalado, «Enviar» abre WhatsApp Web (`web.whatsapp.com/send`) en vez de `wa.me`, que en Android abre la app.
- #459: todos los propósitos (salvo verificación, retirada) en cualquier estado; migración 088 apaga las 3 plantillas de verificación; registro automático también en Nuevo; una respuesta recibida pasa Nuevo → Contactado (solo el responsable, un admin o los procesos de email/Instagram; anular el registro lo revierte si no queda otra respuesta). Script 2.2.1.
- Validación local: typecheck, Vitest puntual por archivo y scripts de integración afectados uno por uno contra Postgres descartable (`test-commercial`, `test-work`, `test-search`, `test-business-list-defaults`, `test-business-requests`, `test-permissions`, `test-business-history`, `test-business-status`, `test-userscript`, `test-communication`, `test-communication-locks`, `test-instagram-open-chat`, `test-inbox`, catálogo v1/v3/v4, `test-sales-material-templates`). Navegador: solo en CI.
- Tablet Android, configuración manual: Chrome en «Sitio de escritorio» para web.whatsapp.com y, en Ajustes → Apps → WhatsApp → «Abrir de forma predeterminada», desactivar «Abrir vínculos compatibles».

## Spec 115 — en producción y smoke — 09/12/2026

Promoción pedida por el propietario (no hay deploy de staging, así que el smoke se hizo en producción). #449 (`staging` → `main`, incluye además #439–#442 de videos) mergeado con CI verde en `b88fc121`; Coolify desplegó `1b8f3003` y aplicó la migración 087 al arrancar. Back-merge #450 a `staging`.

- Antes del merge: backup de la base de producción en el VPS (`~/backups/hospeda-crm/promote-448-pre-20261209-0355.dump`, 80 tablas con datos). Producción estaba en 086.
- Coolify: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (claves nuevas, no rotarlas) y `NOTICE_DELIVERY_ENABLED=1`. `NOTICE_DELIVERY_HOSTS` usa el valor por defecto.
- Smoke con el vendedor de prueba `qazuor+testcrm` y tareas asignadas por el admin, verificado en la app y en la base:
  - Android Chrome, Chrome y Firefox en Linux: activar, recibir con el CRM cerrado (10–23 s, barrido de 30 s), tocar abre Mis tareas y marca leído. Chrome y Firefox recibieron el mismo aviso a la vez.
  - Cerrar sesión borra la suscripción (Android y Chrome; en Chrome también la del navegador y el dueño guardado).
  - Mail de respaldo: aviso sin leer creado 15:12, enviado 17:16 por Brevo (barrido de mail). Resumen de las 8 enviado el 09/12 (1 enviado, 0 fallidos). El aviso diario creado al abrir el CRM no se mandó como notificación (D11).
  - No probado: Safari en Mac e iPhone instalado (el propietario no tiene esos dispositivos).
- Hallazgo menor: Cloudflare reescribe el `Cache-Control` de `sw.js` a `max-age=14400` (el origen manda `no-cache`). No bloquea: la búsqueda de actualización del worker no usa la caché HTTP. Opcional: regla de Cloudflare para no tocarlo.

## Spec 115 — fase 5: cierre — 08/12/2026

Rama `feat/spec-115-close` (T-017 a T-020). T-017 y T-019 ya habían entrado con las fases 1 a 3 (`test:notice-delivery` en CI, `NOTICE_DELIVERY_HOSTS`, `.env.example`, `COOLIFY_DEPLOY.md`, `buildAppEnv`). Se suma `tests/browser/notice-channels.e2e.ts` (Configuración muestra las tres columnas, guarda un «Mail» que sobrevive a la recarga y «En el CRM» apagado deshabilita los otros dos), decisiones estables en `decisiones.md` y el pendiente cerrado.

- Validación local: el test nuevo pasa dos veces seguidas contra el build de producción y Postgres descartable (restaura lo que cambia).
- Queda: smoke manual de §7.4 antes de promover a `main`; en producción, claves VAPID y `NOTICE_DELIVERY_ENABLED=1`.

## Spec 115 — fase 4: PWA, service worker y Configuración → Avisos — 08/12/2026

Rama `feat/spec-115-pwa` (T-013 a T-016). Manifest e íconos (dibujados desde el isotipo vectorial de Hospeda), `public/sw.js` (muestra la notificación; al tocarla marca leído con el sobre SuperJSON y abre el CRM por `postMessage` sin recargar), `pushClient.ts` (activar, desactivar, resincronizar en cada carga y al reingresar por sesión vencida, baja del navegador al cerrar sesión) y la tabla de tres columnas con el bloque de dispositivo.

- Validación local: typecheck, build, Vitest de `pushClient`, `serviceWorker` (sw.js cargado en `node:vm`), `useAuth`, `user-settings`, `AppLayout` y `staticAssets`; `test:notice-delivery` (incluye el pedido de leído que manda el worker). Revisión independiente con hallazgos corregidos.
- No probado: push real en navegador (headless no tiene servicio de push); va en el smoke manual de §7.4.
- Siguiente: fase 5 (Playwright de Configuración, decisiones estables, cierre del pendiente).

## Spec 115 — fase 3: mail de respaldo y resumen de las 8 — 08/12/2026

Rama `feat/spec-115-email` (T-010 a T-012). Con la compuerta D12, `BREVO_API_KEY` y `PUBLIC_APP_URL`, un aviso sin leer a las 2 horas (de noche, a las 8) sale por mail, y entre las 8:00 y las 11:59 cada vendedor recibe el resumen del día.

- `noticeEmail.ts`: envío por Brevo (15 s) y clasificación `sent/retryable/uncertain/failed`; hasta 3 intentos solo si el pedido no salió; lo incierto y los reclamos abandonados no se reenvían nunca. Cada aviso se vuelve a reclamar justo antes de mandarlo (leído en el medio → no sale); al apagar el servidor se liberan los reclamos no intentados.
- Decisión del propietario: un mail con más de 96 horas de atraso no se manda nunca. La limpieza corre aunque el mail esté apagado.
- `noticeDigest.ts`: pasada de las 8 (una por día; se repite en la ventana si algún usuario falló, sin mandar dos veces gracias a `crm_notice_digests`), avisos diarios con push (D11) y resumen con «Para hoy», «Vencidas» y «Avisos sin leer» de los tipos con mail prendido. Sin Brevo igual crea los diarios con push.
- Validación local: typecheck, build, unitarios de `noticeEmail`, `noticeDigest`, `noticePush` y `notices`; `test:notice-delivery` contra Postgres 17 descartable con los casos de §7.2 (más paralelo, leído en el medio, corte a mitad de lote, resumen rechazado, sin Brevo). Prueba de mutación: con el tope en 98 h el test falla. Sin mail real: Brevo se simula.
- Siguiente: fase 4 (PWA, service worker y Configuración → Avisos).

## Spec 115 — fase 2: avisos como notificación push — 08/12/2026

Rama `feat/spec-115-push` (T-006 a T-009). Con `NOTICE_DELIVERY_ENABLED=1`, el host de `PUBLIC_APP_URL` en `NOTICE_DELIVERY_HOSTS` y claves VAPID, el servidor manda cada aviso nuevo como notificación. Todavía no hay forma de activarlas desde la app: el service worker y la pantalla son la fase 4.

- `web-push` (tipos propios en `src/types/web-push.d.ts`). `noticePush.ts`: barrido cada 30 s con reclamo `FOR UPDATE SKIP LOCKED`, relectura antes de enviar, un intento por aviso, borrado de suscripciones 404/410 o con 10 fallos seguidos. Los pendientes de más de 10 minutos se marcan sin enviar en cada vuelta, aunque el push esté apagado.
- `noticeDelivery.ts`: control D12 compartido (la spec lo ubicaba en `noticeEmail.ts`).
- Endpoints `GET /_api/push/config`, `POST /_api/push/subscribe` y `/unsubscribe`. Solo se aceptan endpoints de FCM, Mozilla, Apple y WNS (SSRF); una sesión tiene una sola suscripción; cerrar sesión la borra (cascada).
- `npm run local` fuerza vacías `NOTICE_DELIVERY_ENABLED` y las claves VAPID. Variables nuevas en `docs/COOLIFY_DEPLOY.md` y `.env.example`.
- Validación local: typecheck, build, unitarios de `noticePush`, `noticeDelivery`, `pushEndpoint`, `push.schema`, `notices`, `scripts/local/lib.spec.ts` y rutas; `test:notice-delivery` (nuevo, en CI) contra Postgres 17 descartable; envío real con `web-push` contra un puerto cerrado (carga, VAPID, cifrado y clasificación del error). Sin envío a un dispositivo real: eso queda para el smoke de §7.4.
- Siguiente: fase 3 (mail y resumen de las 8). Antes, decidir el tope de antigüedad del barrido de mail (§9, T-011).

## Spec 115 — fase 1: datos y preferencias de avisos — 08/12/2026

Rama `feat/spec-115-notice-data` (T-001 a T-005 de la [spec 115](crm-roadmap/115-avisos-push-y-mail.md)). Todavía no manda nada: sin push, sin mail, sin resumen.

- Migración `087_notice_delivery.sql`: preferencias `notice_push_preferences` / `notice_email_preferences`, estado de entrega en `crm_notices` (con backfill `pushed_at = created_at`), `crm_push_subscriptions` (atada a la sesión, cascada) y `crm_notice_digests`. El trigger `crm_notices_live` ahora solo bumpea `work` en INSERT/DELETE o en un UPDATE de columnas visibles: marcar entregas no recarga a los clientes.
- `noticeSchedule.ts` (mail a las 2 h, de noche a las 8). `createNotice` guarda `email_due_at` en los no diarios y acepta `push`; `ensureDailyNotices` arranca con `push: false` (D11).
- `GET /_api/notices` devuelve `channels`; acción nueva `channel_preferences` (push: 10 tipos; mail: 8 no diarios + `daily_summary`). La pantalla de Configuración no cambia hasta la fase 4.
- Validación local: typecheck, build, unitarios de `noticeSchedule`, `notices`, `notices.schema` y `workDates`; `test:notices` contra Postgres 17 descartable (el test del trigger falla con el trigger viejo). Revisión adversarial sin bloqueantes; hallazgos para las fases 2 y 3 anotados en §9 de la spec.
- Siguiente: fase 2 (push). No promover la fase 1 a `main` sin resolver el tope del barrido de mail (§9, T-011).

## Videos de capacitación para vendedores — 08/12/2026

Rama `feat/seller-video-01`: grabadores de los 16 videos (`videos/record/record-v01…v16.mts`), seed de demo por checkpoint (`videos/demo/seed.ts`, 0 a 15) y los dobles locales que necesitan las tomas: Brevo simulado (`demo/brevo-mock.mjs`) y R2 simulado (`demo/r2-stub.mjs`). Cada video se grabó contra la base descartable `crm_video` (el seed se niega a correr con otro `DATABASE_URL`), se revisó con `check:motion` y las hojas de cuadros, y lo aprobó el propietario.

- El seed entrega los clientes de Hospeda por el procesador real de eventos. Para el video 15 procesa cada pago con el reloj del proceso del seed en el día del pago, así el ledger real anota «pago 1» y «pago 2» en sus meses (sin «Retroactivo»); el CRM de demo corre con `HOSPEDA_EARNINGS_START_DATE`.
- Validación: `tsc -p videos/tsconfig.json` y `npm run typecheck` en verde; seed repetido por checkpoint con el mismo resultado. `videos/` no entra en el build, el CI ni la imagen Docker del CRM.
- Siguiente: publicar los videos (el 15 cuando «Mis ganancias» esté activo en producción).

## Promoción #436 — 07/12/2026

`staging` → `main` con #436 (merge `16316553`), pedido por el propietario. Entró #432 (sucesiones), #433 (docs), #434 (test) y #435 (eventos históricos sin deadlock). Sin migraciones: producción ya estaba en la 086.

- Respaldo previo en el VPS: `~/backups/hospeda-crm/promote-435-pre-20261207-1504.dump` (`pg_restore -l` lo lee entero, 80 tablas con datos; sin restauración de prueba).
- Coolify redesplegó solo: contenedor con la imagen `16316553`, healthy, `/_api/health/ready` 200, log sin migraciones nuevas. Verificado por el agente en el VPS (solo lectura).
- La integración con Hospeda sigue apagada en producción (sin variables `HOSPEDA_*`).

## Spec 113 — smoke de la carga histórica de Hospeda y deadlock del procesador — 07/12/2026

Smoke con el CRM local (Postgres descartable) contra Hospeda staging (`a9f09ff80f`, con el PR 5 de Hospeda: carga histórica, outbox, retención), con una key rotada del cliente `crm` que Hospeda borró al terminar. Carga histórica corrida por Hospeda (run `82bd3ac2`).

- Primera pasada (sin carga histórica): 24 eventos en vivo, 0 sobres inválidos, sucesiones en la suscripción correcta.
- Segunda pasada (pull desde `lastSeq=24`): 441 eventos, 417 históricos nuevos con `historical=true` (88 `user.created`, 173 `listing.created`, 77 `subscription.created`, 43 `payment.credited`, 8 `plan_changed`, 15/12 trials, 1 `payment.released`), las 24 filas en vivo deduplicadas, 407 procesados. Sucesiones correctas; ganancias 0 (créditos anteriores a `HOSPEDA_EARNINGS_START_DATE`).
- Hallazgo, arreglado en `fix/hospeda-historical-unblock`: un reintegro en vivo de un crédito anterior a la captura esperaba ese crédito, que la carga histórica manda con seq mayor; el procesador (orden estricto por sujeto) lo dejaba detrás del reintegro para siempre (deadlock; 12 eventos de un partner trabados). Ahora un evento histórico solo espera a históricos anteriores de su sujeto (y a un `account.closed` en vivo pendiente), y un crédito nuevo da intentos nuevos a los reintegros, liberaciones y reversiones de su sujeto que lo esperaban, aunque se hubieran rendido.
- Validación: `test-hospeda-integration` (caso nuevo que falla sin el arreglo, más bordes: en vivo espera a histórico, `account.closed` pendiente frena históricos), `test-hospeda-linking`, `test-hospeda-earnings`, `test-hospeda-catalog-payouts`, unitarias de Hospeda, `tsc`, revisión con contexto fresco. Reprocesado sobre los eventos reales del smoke: 0 pendientes, reintegro y liberación aplicados.
- Sin probar con datos reales: push firmado, contracargos y «Para decidir».

## Spec 113 — smoke contra Hospeda staging y arreglo de sucesiones — 06/12/2026

Smoke con el CRM local (Postgres descartable) contra `https://staging-api.hospeda.com.ar`, con el cliente `crm` de staging (sin `webhookUrl`, solo pull). La key se pasó al proceso sin imprimirla ni guardarla; Hospeda borró el archivo al terminar.

- Feed: 14 eventos, todos validan contra `hospedaContract.ts`, sin campos extra. Paginación, 401 sin key o con key incorrecta, 400 con `limit>500` o `after<0`. Catálogo: 200 con ETag y 304 con `If-None-Match`.
- Pipeline: pull, proceso (14/14, 0 errores), vínculos sugeridos y confirmados. Checkout de sandbox del propietario (alojamiento básico mensual, $18.000): al confirmar el vínculo se generó `payment1` de $9.000 para el vendedor.
- Hallazgo, arreglado en #432 (en `staging`): una sucesión (cambio de ciclo, upgrade) conserva el `chainId`, y el CANCELLED de la suscripción vieja (o una sucesora pendiente o abandonada) pisaba al cliente. Ahora la suscripción actual es la raíz o el `toSubscriptionId` del último `plan_changed` por seq; el `plan_changed` adopta el último estado de la sucesora; la baja de la vieja con una sucesora más nueva viva (PENDING_AUTHORIZATION o ACTIVE) no marca al cliente como perdido. Semántica confirmada por Hospeda.
- También #421: User-Agent fijo `HospedaCRM/1.0` para feed y catálogo (Hospeda está detrás de Cloudflare).
- Validación de #432: `test-hospeda-integration` (casos nuevos que fallan sin el arreglo), `test-hospeda-linking`, `test-hospeda-earnings`, unitarias de processor y link rules, `tsc`, revisión con contexto fresco y CI verde.
- Sin probar con datos reales: push firmado, reintegros, contracargos, «Para decidir» y carga histórica (llega con el PR 5 de Hospeda: emite `user.created`, listings y suscripciones existentes con `historical=true`, solo por feed).
- Siguiente: promover #432 a `main` cuando lo pida el propietario; PR 5 de Hospeda; producción de Hospeda y cliente `crm` con `webhookUrl`; variables en Coolify y smoke del push.

## Promoción #429 y cierre de la spec 114 — 06/12/2026

`staging` → `main` con #429 (merge `40b7cb3c`), pedido por el propietario. Coolify redespliega solo. El despliegue no lo verificó el agente.

- Entró: #427 (el script ya no ofrece mensajes borrados; el log de errores de OpenAI guarda solo `type` y `code`) y #430 (docs). Sin migraciones.
- El propietario cargó `OPENAI_API_KEY` en Coolify antes de la promoción, así que la transcripción queda encendida con este despliegue.
- Spec 114 cerrada. Segunda pasada de la prueba manual: álbum recibido de 23 fotos correcto (sección 13 de la spec). El server local y la base desechable de la prueba se apagaron y borraron. El bucket R2 `hospeda-crm-dev` y su token quedan para próximas pruebas.

## Promoción a producción #428 — 06/12/2026

`staging` → `main` con #428 (merge `c82fd3b4`), pedido por el propietario. Coolify desplegó solo; el arranque aplicó las migraciones 079–086 y `/_api/health/ready` responde 200. Respaldo previo de la base en el VPS: `~/backups/hospeda-crm/pre-promote-428-20261206-1847.dump`.

- Entró: spec 113 (#407–#416), spec 114 con el script 2.1.0 (#417, #418, #420, #422–#426), #421 (user agent de Hospeda) y #419 (atajos de la ficha).
- Sin variables nuevas en Coolify: la integración con Hospeda, las ganancias reales y la transcripción de audios quedan apagadas.
- Smoke en producción pendiente del propietario (el CRM no tiene instancia de staging).

## Ficha de negocio — atajos «Cargar tarea» y «Cambiar responsable» — 06/12/2026

En producción desde el 06/12/2026 (#419, promovido con #428). Pedido del propietario: cambiar el responsable estaba escondido en «Editar».

- Header de la ficha (escritorio): botón «Cargar tarea» junto a «Agregar nota»; abre el mismo diálogo que «Nueva tarea» del panel Tareas. Deshabilitado con motivo si el negocio no es propio. En celular sigue en la pestaña Tareas.
- Admin: «Cambiar responsable» en «Más acciones» y botón «Cambiar» en la tarjeta Responsable (escritorio y celular). Diálogo propio que guarda solo el responsable vía `account_save`; el servidor ya valida el rol, mueve los negocios vinculados y las tareas pendientes. «Editar» conserva el campo.
- Validación: typecheck y `vitest run src/components/business` (101 tests, 5 nuevos).

## Spec 114 — media de WhatsApp en el historial — 06/12/2026

Cerrada el 06/12/2026. En producción desde el 06/12/2026 (#428, migraciones 084–086; #427 con #429). Transcripción encendida con #429. Spec: `docs/crm-roadmap/114-media-de-whatsapp-en-el-historial.md` (decisiones D1–D7).

- **#417:** spec.
- **#418, fase 1 (datos):** migración 084 (`crm_message_media`, `crm_message_media_uploads`, `crm_message_transcriptions`, `crm_sales_material_versions.dhash`), dHash puro, selección automática `pickMaterial`, `mediaInfo` tolerante en el registro del script, anular un auto-registro borra su media, la fusión de negocios mueve la media. Suite `test:message-media` en CI.
- **Fase 2 (material del vendedor):**
  - dHash al subir una imagen de material y botón de admin «Calcular huellas» para las existentes (lotes de 10 URL firmadas).
  - Tarjeta del material en la ficha y la Bandeja, con «Elegir / Cambiar / Quitar material» (`POST /_api/message_media/material`: escritura sobre el negocio, revisión con 409, auditoría «Material de un mensaje»).
  - Script: nombre del PDF, duración del audio (slider), álbum como «[álbum: N fotos]» sin material (D7), emoji y stickers ya no son imagen, citas ignoradas. La vista previa calcula la coincidencia con el mismo `pickMaterial` (el listado de materiales trae nombre de archivo y dHash) y ofrece «Cambiar». Versión del script sin subir (2.1.0 se publica en la fase 5).
  - CORS del bucket R2 de producción verificado: GET desde `crm.hospeda.com.ar` ya permitido.
- **Fase 3 (audio):**
  - `transcription.ts` (OpenAI `gpt-transcribe`, fetch nativo, 60 s) y `POST /_api/userscript/transcribe` (multipart ≤ 25 MB, lectura del negocio alcanza, 60 por hora y 2 en curso por usuario reservados antes de llamar al proveedor; migración 085 con `status` pending/succeeded/failed; solo un intento `succeeded` es prueba en el registro).
  - Script: captura el `blob:` de la nota de voz reproducida (WhatsApp usa un `Audio` fuera del DOM), transcribe en la vista previa con cola de 2, guarda el resultado aunque se cierre la vista previa, «Reintentar» manual.
  - Historial: «🎤 Audio 0:12 · transcripto».
  - Variables `OPENAI_API_KEY` y `OPENAI_TRANSCRIBE_MODEL` (Coolify, todavía sin cargar).
- **Fase 4 (copia de imágenes):**
  - `POST /_api/userscript/media_upload`: la imagen pasa por el CRM (no PUT directo a R2: el CORS del bucket y el `@connect` del script solo permiten el CRM). JPEG ≤ 2 MB validado por firma, 120 por hora y 2 en curso por usuario (tope global 6), clave `message-media/<negocio>/<uuid>.jpg`. Migración 086: índice de la cuenta por hora.
  - Barrido cada 6 h: borra de R2 las subidas vencidas (con 15 min de margen) y las descartadas por anulación.
  - `GET /_api/message_media/view`: 302 a una URL firmada de 5 min, con lectura del negocio.
  - Historial: miniatura y vista grande. Script: comprime (1280 px, calidad 0.8→0.5) solo las imágenes sin material, sube antes de registrar (cola de 2), «Reintentar» solo cuando puede servir; un CRM viejo se trata como «sin copia».
  - Pruebas: `test:message-media`, `test-userscript`, `test-userscript-material-file`, `test-inbox`, `test-sales-material`, typecheck, build y los specs unitarios tocados.
- **Fase 5 (cierre, sin el script 2.1.0):**
  - Playwright `tests/browser/message-media.e2e.ts`: tarjeta de material, miniatura con vista grande, etiqueta del audio y «Cambiar material» con carga, error y reintento.
  - Arreglo: el error al elegir material se mostraba detrás del modal del selector (en la tarjeta y en el redactor). Ahora `SalesMaterialPicker` recibe `error` y lo muestra adentro.
  - Docs: artículo «Fotos, documentos y audios del chat» en la guía, decisiones D1–D7 en `decisiones.md`. Las variables ya estaban en `COOLIFY_DEPLOY.md`.
  - El script 2.1.0 (versión y notas) va en un PR aparte que se mergea después de la prueba manual en WhatsApp real: subir `USERSCRIPT_VERSION` hace que el CRM desplegado les pida actualizar a todos los vendedores.

## Spec 113 — ganancias reales desde Hospeda — 05/12/2026

En producción desde el 06/12/2026 (promovida con #428, migraciones 079–083), apagada: faltan las variables `HOSPEDA_*` en Coolify y la API de producción de Hospeda todavía no expone `/api/v1/integrations/*` (responde 404). Specs: `docs/crm-roadmap/113-ganancias-reales.md` (decisiones del propietario I1–I8, R1–R7, P1–P15) y `docs/crm-roadmap/113-contrato-hospeda.md` (contrato genérico de eventos; el propietario se lo pasó al agente de Hospeda el 04/12).

- **#407:** specs.
- **#408, recepción:**
  - Migración 079: bandeja `hospeda_events`, proyecciones de usuarios, fichas, clientes, pagos y vínculos, y el estado «En prueba».
  - Webhook firmado `POST /_api/integrations/hospeda/events` y pull de recuperación cada 5 min.
  - Procesador ordenado por sujeto, con guardas por `occurred_at`.
  - Diagnóstico del admin, con reprocesar y saltear.
- **#409, vínculos:**
  - Sugerencias de vínculo y la pantalla `/admin/hospeda` («Clientes de Hospeda»).
  - Confirmar el vínculo con atribución (solo vendedores activos, P11), base y ficha completa.
  - Estado del negocio derivado de todos sus vínculos: cliente > en prueba > interesado; nunca baja de Cliente.
  - Transiciones en vivo con origen `hospeda` y tarea `trial_ended`.
  - Pruebas vencidas hace más de 30 días: sin cambio de estado (P10).
  - `resolveSaleFromHospedaLink` para la venta pendiente.
  - Migración 080: `process_note`.
- **#410, ganancias:**
  - Migración 081: libro `seller_earnings` append-only.
  - Motor puro `earningsReal.ts`, con un reconciliador que solo escribe diferencias.
  - Pestañas «Para decidir» (devoluciones, complementos, subas y vueltas) y «Ganancias» con «Recalcular».
  - «Mis ganancias» en `/earnings/mine`.
  - Simulador alineado con las reglas reales: redondeo y bono por cantidad según P3.
- **#411, catálogo y pagos:**
  - Migración 082: catálogo de Hospeda con ETag (cada 6 h y ante `catalog.changed`), usado por el simulador y la guía, con respaldo de precios fijos.
  - `seller_payouts`: el admin anota y anula pagos; el saldo cuenta lo ganado hasta el mes actual menos los pagos no anulados.
  - Arreglo de la prueba inestable `test:hospeda-linking`: colisión de `seq` entre suites.
- **#413, contracargo revertido (P15):**
  - Evento nuevo `payment.chargeback_reversed`.
  - Migración 083: `hospeda_chargeback_reversals`.
  - Si el admin había descontado el contracargo, el descuento se anula solo con renglones compensatorios; si estaba sin decidir, sale de «Para decidir»; nunca es una decisión nueva.
  - El procesador reintenta solo si falta el crédito o el contracargo; duplicados y diferencias terminan con una nota sin trabar al cliente.
- **#414:** `subscription.plan_changed.direction` es texto abierto (`upgrade`, `downgrade`, `cycle_change`, `plan_migration`); solo `upgrade` abre «¿Lo provocó el vendedor?».
- **#415:** devoluciones y contracargos de pagos sin período acreditado (`creditId`, `subscriptionId`, `chainId` y `sequence` nulos): se guardan sin efecto.
- **Coordinación con Hospeda (HOS-2780, sesión «contrato-crm»):** los 18 ejemplos de `docs/examples` (todos los eventos v1 y el catálogo) validan contra `hospedaContract.ts` sin diferencias. Hospeda tiene mergeados en su staging el outbox (#4941) y los traductores no-billing (#4944); faltan billing (PR 3), entrega, feed y clientes (PR 4) y admin y carga histórica (PR 5).
- **Decisión del propietario (05/12):** un usuario de Hospeda sin negocio en el CRM no se crea solo; el admin lo crea al confirmar con «No está en el CRM». Quien solo se registra o carga la ficha, sin prueba ni pago, no aparece en «Clientes de Hospeda».

**Validación:**
- Typecheck, build y Vitest de los archivos tocados.
- Suites nuevas `test:hospeda`, `test:hospeda-linking`, `test:hospeda-earnings` y `test:hospeda-catalog-payouts` en CI, más las suites afectadas (`test:commercial`, `test:analytics`, `test-mcp`, `test:notices`) en PostgreSQL descartable.
- CI verde en el head exacto de cada PR.
- Revisión independiente en cada entrega, y dos con sondas numéricas sobre el motor de ganancias.

**No se corrió:** suite unitaria completa local, navegador local y smoke manual de las pantallas nuevas.

**Apagado por defecto:**
- sin `HOSPEDA_INTEGRATION_ENABLED=1` y sus credenciales no se recibe nada;
- sin `HOSPEDA_EARNINGS_START_DATE` no se generan ganancias.

## Spec 112 — MCP de escritura para administradores — 03/12/2026

Ramificada en cinco PR a `staging`. Mergeados: #400 (spec), #401 (bloque A, dominio: `editAccount` y `saveContact` exportados, `via` en el journal), #402 (bloque B, scope `crm.write`, flag `CRM_MCP_WRITE_ENABLED`, el refresh con flag apagado quita `crm.write`, el consentimiento rechaza `crm.write` si el flag se apagó, línea «Escritura» en Configuración → ChatGPT) y #403 (bloque D, Historia «vía asistente»). En revisión: #404 (bloque C, las cuatro herramientas de escritura). Este PR (bloque E) documenta todo en `docs/crm-mcp.md`, `.env.example` y `docs/decisiones.md`; describe el comportamiento del #404, que todavía no está mergeado.

Nada de esto está en `main` ni en producción: con el flag sin definir el comportamiento es idéntico al actual. Esta tarea es solo documentación; no corrió código ni pruebas.

## Spec 111 — derivar en dos modos, reasignación con tareas, duplicados revisados y arreglos de revisión — 02/12/2026

Sobre `fix/spec-111-smoke2` (`ac1001ca`), sin commit todavía. Migraciones nuevas: 077 (`crm_accounts.referral_mode`, las derivaciones existentes pasan a «Pedir ayuda» con el vendedor de responsable) y 078 (`crm_business_not_duplicates`).

- «Derivar al admin» con dos modos («Pedir ayuda al admin» y «Pasárselo al admin»), cierre, devolución y cambio de modo desde «Para revisar» y la ficha, aviso `referral_changed` al vendedor. El dueño es siempre `assigned_user_email`; la venta cuenta para el responsable.
- Reasignar (ficha, edición masiva, redistribución, pedidos aprobados) mueve todas las tareas pendientes del responsable anterior.
- Duplicados recuerda «No son duplicados» (acción del admin y aprobación de «Es otro negocio»). «Contacto reciente» también cuenta las comunicaciones registradas.
- Revisión de `ac1001ca`: restaurar de la Papelera reabre las tareas que canceló; el 403 de la ficha trae el `requestKind` esperado (No contactar no ofrece pedido; `REQUEST_KIND_CHANGED` y `DO_NOT_CONTACT` sin «Reintentar»); raíz del observer y posición de la lista dentro del contenedor de la tabla; rechazar una venta guarda la fecha original del paso; «Agregar negocio» limpia el teléfono fijo en una búsqueda nueva; Historia completa la página antes del límite; e2e del alto de la tabla sin condicional.
- Pruebas que corrieron: unitarias por archivo y suites de integración de a una sobre bases descartables (detalle en el reporte del agente). Faltan: CI completo y las suites de navegador no afectadas.

## Spec 111 — rediseño sin gestiones, Fase 6 y borrador de Fase 7 — 02/12/2026

Rama `feat/spec-111-redesign` (PR borrador #389 a `staging`). Fase 6: guía de uso reescrita para el flujo nuevo (Inicio, Mis negocios, ficha, «Registrar comunicación», estados, Mis tareas, Bandeja, Material con «Para tus redes», Ganancias, Configuración, Administración, script 2.0.0) y `docs/guia-de-uso.md` regenerada; vocabulario y guardas (`vocabularyGuard`, `pluralGuard`, `userGuideLabels`) sin gestiones ni etapas; código muerto borrado (componentes y helpers de gestiones, `businessManagement.ts`, `schema.extensions.d.ts`, `businessHistory.schema.ts`, `/_api/inbox/search` sin llamadores, línea de tiempo de la ficha reducida a las etiquetas de estado que usa la Bandeja); `communicationService.ts` partido (seguimientos en `communicationFollowUps.ts`, sin cambio de comportamiento); scripts legacy borrados (`import-data`, `migrate-floot-snapshot`, `recover-business-metadata`, `audit-management-cleanup`, preflights y `test-business-recovery`). Pruebas de navegador: borradas las de pantallas retiradas y las que dependían de gestiones; nuevas `register-communication`, `add-business-duplicates`, `tasks-postpone` y `admin-review-queue` (no corridas localmente; las valida CI).

Fase 7 (borrador, nunca ejecutado contra producción): `scripts/lib/spec111Reset.mjs`, `scripts/spec111-reset-production-data.mjs` (dry run por defecto) y `docs/spec111-runbook-datos-produccion.md`. `npm run test:spec111` (migración + paso de datos) corre en CI después del seed. Validación: tsc 0, pruebas unitarias de los archivos tocados, `test:spec111` y `test-inbox.ts` en PostgreSQL descartable. Próximo paso: CI del PR, iterar las pruebas de navegador heredadas y revisión del propietario del runbook.

## Usuarios: dos tablas y borrado definitivo — 01/12/2026

Rama `feat/settings-users-split` (PR a `staging`). En Configuración, «Usuarios» (activos, invitación pendiente y sin verificar) y «Usuarios inactivos» por separado, con columnas alineadas en laptop y celular. Borrado definitivo solo para inactivos, solo admin, nunca uno mismo, y solo si nada referencia al usuario (negocios, gestiones, tareas o historial con FK): si algo lo bloquea, el botón explica qué reasignar. El servidor recalcula los bloqueos con la fila bloqueada y una violación de FK responde 409. Validado: `test:user-admin` en PostgreSQL descartable, pruebas unitarias del motivo, typecheck y prueba en el navegador. La eliminación queda solo en el log del servidor (`user_deleted`): no hay journal a nivel usuario.

## Spec 110 — Simulador de ganancias y guía — 01/12/2026

MVP en `feat/earnings-simulator` (PR a `staging`). Páginas `/earnings/simulator` y `/earnings/guide`, enlazadas entre sí, en Herramientas, para todo usuario logueado. Todo en el cliente: sin endpoints, migraciones ni datos de negocios, y sin ningún dato de lo que cobra Hospeda (decisión D6). Motor puro `src/helpers/earningsSimulator.ts`, política en `earningsPolicy.ts`, presets en `earningsPresets.ts`. Los 15 ejemplos de la guía comercial coinciden mes a mes con el motor (`earningsSimulator.spec.ts`, 44 pruebas). Probado en el navegador a 1366 y 390 px contra la base local sintética: «Tramo máximo» de 1 y 3 meses da $3.082.900 y $9.248.700, sin scroll horizontal.

## Specs 106 y 107 en producción — 06/11/2026

Promoción `staging` → `main` con [#364](https://github.com/qazuor/hospeda-leads/pull/364) (merge `fd0b80b`), desplegada por Coolify: migraciones 064, 065 y 066 aplicadas, `/_api/health/ready` 200. Respaldo previo verificado en el VPS (`~/backups/hospeda-crm/pre-spec106-107-20261106-175056.dump` + sha256).

- Ensayo sobre una copia restaurada del respaldo: migraciones, carga de verticales y de grupos, y segunda corrida sin cambios.
- Producción, con aprobación del propietario: modo de prueba idéntico al ensayo y después `--apply`. Spec 106: 16 verticales en 14 negocios, 0 rechazos, 0 diferencias de copia de visualización. Spec 107: 5 grupos (#73+#184, #1486+#1556, #2065+#2070, #2296+#2315, #2875+#2881).
- Los scripts corrieron dentro del VPS (contenedor `node:22-alpine` en la red de Coolify, con el código de `staging`), porque la imagen de producción no incluye `src/` ni `tsx`. Log y archivos de entrada en `~/backups/hospeda-crm/` (`spec106-107-load-20261106.log`, `spec106-load-verticals-20261106.json`, `spec107-load-groups-20261106.json`).
- Decisiones del propietario confirmadas: una fusión conserva verticales desactivadas del catálogo; una gestión sin vertical usa las verticales del negocio para modelos y variables.

## Plantillas: link de planes por rubro — 06/11/2026

`{{link_planes}}` para Comer y salir y Experiencias apuntaba a la página de publicación (`/publicar/...`) aunque el texto dice «Los planes, para cuando termine la prueba». Ahora apunta a `/es/planes/comer-y-salir/` y `/es/planes/experiencias/`, como Alojamientos (`/es/planes/anfitriones/`); las tres responden 200. Producción no tiene variables guardadas en `app_settings`, así que el cambio aplica con el deploy, sin datos. Validación: test de regresión en `messageVariables.spec.ts` (falló antes del cambio), Vitest de `src/content` y `messageVariables` y typecheck PASS.

Mismo día, en producción con backup previo y aprobación del dueño: descripción para los 68 materiales activos y categorías por momento de la venta (1 · Para arrancar … 7 · Alta y ficha, más «Guías del vendedor» y «Uso del CRM»); «links varios» quedó desactivada. Las 10 referencias `{{material:…}}` de las plantillas apuntan a material activo.

## Spec 106, PR D — UI para varias verticales — 06/11/2026

Bloque 4 implementado localmente: ficha y alta rápida editan pares vertical/subtipo; la insignia de Vertical abre el editor desde lista y tarjetas con control optimista de concurrencia; ante 409 se recarga la lista actual y se pide guardarla explícitamente, mientras que los errores conservan el borrador y «Reintentar» conserva el payload fallido. La lista compacta muestra el par principal y «+N»; el detalle muestra pares completos. D6 preselecciona una vertical del negocio y envía la elegida. Se actualizaron specs, e2e y guía. Validación de ronda 6: `npm run typecheck` PASS; `npx vitest run src/components src/pages` PASS (888 tests); seis specs focalizadas PASS (42 tests). E2e, build e integración no ejecutados; el esquema de `leads_quick_POST` ya permite `classifications: []` y no se modificó.

## Spec 107, PR B — vinculación y reasignación manual — 06/11/2026

PR B completado localmente en `feat/spec-107-link-ui`: vincular/desvincular con permisos admin y locks por id; fusión de grupos, tope de 10, grupos unitarios; reasignación del grupo en `account_save`, inline y bulk; tareas «Volver a contactar» y journal por negocio; picker compartido con Bandeja, elección de vendedor con cantidades y aviso previo; miembros privados redactedos y archivados/en Papelera/fusionados atenuados. La vista previa bulk lista los agregados como vinculados.

Segunda revisión: la ficha conserva el vendedor original al guardar una derivación a Leandro sin cambios; un cambio explícito actualiza al dueño efectivo y al grupo. El quick edit expande y bloquea por id antes de su lock de fila; los cambios de membresía vuelven como 409; desvincular usa el grupo leído tras el lock. Los avisos y selectores usan vendedor efectivo y no anuncian negocios inactivos ni cambios sin miembros activos.

Tercera revisión: `linkAccounts` compara la membresía completa antes y después del lock, y calcula los vendedores desde filas bloqueadas. Los miembros activos sin responsable adoptan el vendedor existente; si todos carecen de uno, el diálogo exige elegir entre vendedores activos. El aviso del editor respeta el estado activo del negocio actual. Desactivar la derivación con un dueño nuevo propaga D4 al grupo activo con journal y recontacto; restaurar al dueño original no modifica al grupo. El helper de recontacto usa el vendedor efectivo también para negocios derivados.

Validación tercera ronda en la PostgreSQL descartable indicada por el prompt: con `npm run db:seed:test` antes de cada suite, `test:commercial`, `test:permissions` (613 checks), `test:pipeline`, `test:business-reassignment`, `test:user-admin` y `test:work` PASS. También pasan `npm run typecheck` y Vitest dirigido a `accountSellerGroups.spec.ts`, `sellerChoice.spec.ts`, `CommercialEditor.forms.spec.tsx` y `BusinessSellerGroupSection.spec.tsx` (21 tests). `test:pipeline` requirió corregir el fixture (negocio revisado y único usuario Leandro); la repetición con semilla fresca pasó. No se ejecutaron build, browser ni suite completa de Vitest. No se usó Git ni se creó commit o PR.

Fuera del alcance de PR B: bloques 5 y 6 de la spec (desactivación/fusión/Papelera como rutas integradas, runbook de los cinco pares y carga operativa) conservan su estado previo; no se cargaron datos reales.

## Spec 107, PR A — grupos de vendedor en la redistribución — 06/11/2026

Implementación local en `feat/spec-107-linked-businesses`: migración 064, helper y lecturas de grupos en ficha/MCP; planner de redistribución por unidades con bloqueo, fingerprint y journal; preview, integración y tests focalizados. Los vínculos se crean directamente solo en el fixture de integración; no se cargaron datos reales.

Validación local: `npm run typecheck` PASS; Vitest focalizado (`businessReassignment.spec.ts`, `accountSellerGroups.spec.ts`, `BusinessReassignment.spec.tsx`) PASS (22; la caracterización del planner actual corrió antes de modificarlo). Integración en PostgreSQL descartable migrada y sembrada: `test:business-reassignment`, `test:mcp`, `test:user-admin` y `test:commercial` PASS. No se corrieron build, navegador ni la suite completa (quedan para CI). Revisión independiente: 8 hallazgos corregidos (bloqueo y lectura en sentencias separadas, anclas con vendedor inactivo como conflicto, totales de la vista previa, derivados a Leandro fijos, sin receptores sin movimientos, visibilidad de miembros con `assertAccountViewable`, limpieza del test, permisos MCP para roles ya creados).

Próximo paso: PR B de la spec 107 (vincular y desvincular desde la ficha).

## Material de venta: buscador fijo y lista compacta — 05/11/2026

En `feat/sales-material-list-layout`: el buscador, los filtros y el selector Tarjetas/Lista quedan fijos bajo el header al hacer scroll (en teléfonos solo el buscador, para no tapar media pantalla). En modo lista cada fila usa el ancho: miniatura de 64 px (48 px en teléfono), texto al medio y «Abrir»/«⋯» a la derecha. Se quitó el círculo con las iniciales de la categoría de la portada dibujada. Validación local: typecheck, `SalesMaterialCard.spec.tsx` + `SalesMaterialPanel.spec.tsx` (24) y `tests/browser/material-screen.e2e.ts` contra PostgreSQL descartable (2/2, 1280 y 390 px), con capturas revisadas tras hacer scroll.

## Nota interna de materiales de venta — en producción tras #350 (05/11/2026)

#348: la migración 062 traslada `description` a `internal_note`; la nota se expone y busca solo para administradores. El formulario distingue «Descripción» pública y «Nota interna». La biblioteca ofrece tarjetas/lista y secciones de entregables y uso interno. `scripts/test-sales-material.ts` (con réplica de la 062) pasó en PostgreSQL descartable y en CI. Promovido a `main` en #350 junto con #344–#349, con respaldo previo `hospeda_crm-pre-promotion-20261105-221629.dump`.

# Estado del CRM — corte al 2 de noviembre de 2026

## Spec 107, PR C — fusión, desactivación y loader — 06/11/2026

Bloques 5 y 6 implementados localmente: la fusión mueve/retira membresías según §9, bloquea grupos incompatibles, incluye membresías completas en el token y registra journals por cuenta; Papelera/archivo conservan vínculos; la baja de usuario muestra advertencias de grupos sin cambiar la lógica de reasignación. El loader `scripts/load-seller-groups.mjs` es dry-run por defecto, aplica por par con `linkAccounts` y verifica solo lectura. La migración nueva 065 limpia grupos que quedan con cero o un miembro, también ante cascada por borrado físico.

Validación en la PostgreSQL descartable indicada por el prompt, con reseed antes de cada suite: `scripts/test-data-quality.ts`, `scripts/test-user-admin.ts`, `scripts/test-load-seller-groups.ts`, suite `test:commercial` (scripts constituyentes), `scripts/test-permissions.ts` (613), `scripts/test-business-reassignment.ts` y suite `test:work` (migración + API), todo PASS. `npm run typecheck` y Vitest dirigido a `accountSellerGroups.spec.ts` + `sellerChoice.spec.ts` (6) PASS. La migración se aplicó únicamente a la DB descartable. No se ejecutaron build ni navegador; no se cargaron datos reales.

Próximo paso: preparar el PR a `staging`; después queda únicamente el runbook de producción §14, que requiere ejecución del operador con aprobación explícita del propietario.

## Presencia de usuarios en el header — 05/11/2026

- Implementación local en `feat/online-users`: presencia separada por fuente CRM, WhatsApp e Instagram; clientes visibles envían heartbeat, el listado reciente es solo para admins y el popover muestra fuentes y hora. El corte es 120 segundos; el heartbeat no renueva la sesión. La migración nueva es `063_user_presence.sql` (062 está reservado por otra rama). Userscript actualizado a 1.8.6. Typecheck y 81 pruebas focalizadas pasan; queda ejecutar la integración `npm run test:presence` en PostgreSQL descartable.
- Se agregó `scripts/test-presence.ts` y el comando/etapa CI `test:presence`. La integración no se ejecutó localmente; requiere base descartable migrada y sembrada. WhatsApp userscript no informa actividad y queda como posible trabajo futuro.
- Próximo paso: ejecutar `npm run db:migrate`, `npm run db:seed:test` y `npm run test:presence` con `DATABASE_URL` apuntando a una base local descartable; luego correr CI. Validación local limitada a typecheck y specs focalizadas, pendiente al cierre de esta entrada.


## Portada automática de enlaces — 05/11/2026

- `fix/link-preview-cover` (PR a `staging`). Causa, verificada con el log de producción (`Link preview <host>: no_image`) y con las páginas reales:
  - hospeda.com.ar tiene `og:image` a ~96 KB, porque el `<head>` mide ~103 KB por el CSS y los scripts en línea. El escaneo cortaba en 64 KB y ahora llega a 512 KB. Sigue siendo lineal y frena en `</head>`.
  - Google Drive y Docs no publican `og:image` para ningún cliente. Ahora se usa la miniatura pública (`drive.google.com/thumbnail?id=…`). Solo funciona con archivos compartidos con «Cualquier persona con el enlace»; si no, se explica eso.
- Validación: `linkPreview.spec.ts` con 3 tests de regresión, que fallaban antes del cambio. También pasan `linkPreview.transport.spec.ts`, `salesMaterialService.spec.ts`, `salesMaterialAutoCover.spec.ts` (110) y `typecheck`. Prueba en vivo con el helper contra los enlaces de producción: hospeda.com.ar y dos archivos de Drive pasan de `no_image` a imagen.
- Próximo paso: después del deploy, usar «Portada → Generar desde el enlace» en los materiales de enlace sin portada.
## Varias líneas de WhatsApp por usuario — 05/11/2026

- `feat/user-whatsapp-lines` (PR a `staging`):
  - La migración 061 agrega `users.whatsapp_phones text[]`, con hasta 5 números de 8 a 15 dígitos y sin repetidos (CHECK con una función IMMUTABLE), y copia ahí el valor de `whatsapp_phone`.
  - `whatsapp_phone` queda deprecada y se borra en una migración posterior, para no romper el contenedor viejo durante el deploy.
  - En Ajustes, el diálogo del usuario edita la lista de números.
  - Script 1.8.5: el panel se activa con cualquiera de los números asignados.
  - El status agrega `whatsappAccounts` y mantiene `whatsappAccount` para los scripts viejos: el número si hay uno solo, `null` si hay cero o varios. `USERSCRIPT_MIN_VERSION` no cambia.
- Validación:
  - `npm run typecheck` PASS y 4 specs (44 tests) PASS.
  - En PostgreSQL 17 descartable: migraciones 001–061 aplicadas, `db:seed:test`, `scripts/test-user-admin.ts` PASS y `scripts/test-userscript.ts` PASS.
  - Prueba manual de la base: el backfill copia el número; el CHECK rechaza repetidos, números cortos y 6 números, y acepta 5.

## Reemplazar archivo o enlace de material — 05/11/2026

- `feat/material-edit-replace` (PR a `staging`): «Editar material» muestra el contenido vigente y permite crear una versión desde archivo o enlace. Se conserva el contenido histórico; los enlaces existentes resuelven la versión nueva. Archivados muestran el contenido en modo lectura. Si falla el reemplazo luego de guardar datos, el diálogo conserva el formulario y reintenta solo la versión.
- El servicio devuelve `{ok:true,revision}` en `update`, que incrementa la revisión; la versión usa esa revisión. No requirió cambios de servidor ni esquema.
- Validación final: `npx vitest run src/components/SalesMaterialForm.spec.tsx src/components/SalesMaterialCard.spec.tsx src/components/SalesMaterialPanel.spec.tsx` PASS (64, incluye reintento con datos editados tras un reemplazo fallido); `npm run typecheck` PASS. Navegador e integración quedan para CI.
- Próximo paso: merge a staging con CI verde; el cambio de origen (archivo ↔ enlace) queda pendiente.

## Etiquetas de chats siguen el scroll — 04/11/2026

- `fix/userscript-badges-follow-scroll` (PR a `staging`): las etiquetas de la lista de chats se reubican en cada frame durante el scroll (antes sólo al detenerse, por el escaneo con debounce) y se ocultan al salir del área de la lista. Userscript 1.8.4.
- Pruebas: regresión en `badges.spec.ts` (falla sin el arreglo), `npx vitest run userscript/src` (386) y `npm run typecheck` pasan.

## Userscript WhatsApp mismatch — 04/11/2026

- Corrección en `fix/userscript-mismatch-flicker` (PR a `staging`): el aviso de cuenta tiene un host propio; la UI del CRM se protege también desde `renderBanner`, y el aviso de actualización se quita mientras la cuenta está apagada. Versión 1.8.3; `USERSCRIPT_MIN_VERSION` permanece en 1.5.0.
- Regresión de ciclo de vida agregada primero: reproduce desaparición del aviso tras churn de DOM y eventos/timers; tras el arreglo cubre más de 31 minutos, menú de token, y confirma que sólo se llama el status probe. `npx vitest run userscript/src` (384 pruebas) y `npm run typecheck` pasan.
- Próximo paso: merge a `staging` con CI verde y promoción a `main` cuando el propietario lo pida.

## Administración de usuarios y línea de WhatsApp — 04/11/2026

- Trabajo local en `feat/user-admin-whatsapp-line`; sin PR. Incluye línea WhatsApp por usuario con fallback de entorno, roles, desactivación/reactivación, reset administrativo y ocultamiento de usuarios inactivos en selectores de asignación.
- Userscript actualizado a 1.8.2 para el aviso de número asignado. Migración nueva 059. Pass 4 cierra el journal de reasignación de tareas (trigger `crm_task_audit`), guardas de asignaciones automáticas del pipeline y cobertura/limpieza de `test-user-admin.ts`. Typecheck y specs focalizadas pasan; integraciones confirmadas por el coordinador, PR pendiente.

## Promoción a producción — 02/11/2026

- `staging` → `main` con el #334 (merge `2968e4a`): #332 (el script solo funciona con las cuentas de Hospeda), #333 (script 1.8.1) y #331 (docs). Pedida por el propietario. CI verde en el SHA exacto. Sin migraciones.
- **Respaldo previo:** `~/backups/crm/hospeda_crm-pre-promotion-20261102-160033.dump` en el VPS (4,0 MB, permisos 600). Verificado con `pg_restore --list`: 720 entradas, 62 tablas.
- **Despliegue:**
  - el auto-deploy de Coolify levantó el contenedor `2968e4a` (healthy);
  - `/_api/health`, `/_api/health/ready` y la SPA responden 200;
  - sin errores en los logs;
  - `/userscripts/hospeda-crm.user.js` publica `@version 1.8.1`;
  - el propietario cargó `WHATSAPP_ACCOUNT_PHONE` (13 dígitos) antes del deploy, e `INSTAGRAM_ACCOUNT_USERNAME` está presente. Se verificó solo que estén cargadas, sin leer su valor.
- **Pendiente del propietario:**
  - probar la 1.8.1 con el WhatsApp y el Instagram de Hospeda (funciona) y con otra cuenta (queda apagado, con aviso);
  - el smoke de la 1.8.0 (spec 105 §12.1), que sigue pendiente.

## Catálogo de mensajes v3 — 02/11/2026

- Implementado en `feat/message-catalog-v3`: registro y creación propia de ficha como recorrido comercial; armado por Hospeda queda como rescate si el cliente dice que no entiende cómo hacerlo. Catálogo fuente de 42 plantillas y variables por perfil; `ayuda_ficha` se retiró porque ya no tiene usos.
- Links reales del sitio en los mensajes y material de venta dentro de «Envío de la información» (por título). Migración `058_message_catalog_v3.sql` generada desde el código: reemplaza las 33 plantillas de la 036 por 42.
- Validación: `messageCatalog.spec.ts` (13) y `messageVariables.spec.ts` (15) PASS; specs de render, política, materiales, contexto y formato de chat PASS; `npm run typecheck` PASS; `test-message-catalog-migration.mjs` (036) y el nuevo `test-message-catalog-v3-migration.mjs` (058, incluido en `test:communication`) PASS en Postgres 17 descartable. Sin build ni suites completas locales.
- Próximo paso: PR a staging, CI verde, backup y promoción a main cuando el propietario lo pida; la migración se aplica en el deploy.

## Catálogo de mensajes v4 — 05/11/2026

- Migración 060: materiales por vertical en «Envío de la información»; requiere cinco títulos activos únicos cuando haya materiales activos. La migración falla con el título faltante o duplicado. Proveedores enlaza el directorio.
- Validado en PostgreSQL descartable: `test-message-catalog-v4-migration.mjs` (sin materiales, completo con un señuelo «Presentacion Alojamientos» activo, título faltante y título duplicado), los tests de catálogo 036 y 058 siguen pasando, y todas las migraciones aplican en una base nueva (48 plantillas). También pasan `messageCatalog.spec.ts`, `messageVariables.spec.ts` y `typecheck`.
- Orden de despliegue: primero se cargan en producción los cinco títulos exactos y después se despliega. Si falta alguno, la migración falla y el deploy no avanza.

## Guardia de cuentas del user script — 02/11/2026

- Implementación local: el status del script añade `whatsappAccount` (solo el número fijo configurado, normalizado a dígitos). WhatsApp lee `last-wid-md`; si hay cuenta ajena o número desconocido, se apagan panel, contexto, insignias y registro automático. La cuenta desconocida permanece silenciosa 15 s y luego muestra el aviso. La cuenta sin configurar mantiene el comportamiento anterior. Instagram se apaga ante mismatch y mantiene solo su aviso; el estado desconocido se mantiene silencioso. No se cambió `USERSCRIPT_VERSION`.
- La equivalencia telefónica reutiliza `samePhone`; el parser de WhatsApp tolera valor JSON, valor crudo, ausencia y errores de almacenamiento. Se documentó `WHATSAPP_ACCOUNT_PHONE` en Coolify, la guía y README; se exportó la guía. Decisión del propietario registrada abajo en `decisiones.md`; queda al propietario cargar la variable y revisar Instagram en Coolify.
- Validación focalizada: `userscript.spec.ts` 62 (incluye el guard del transporte, bloquea peticiones en mismatch/unknown y permite `fetchStatus`); `instagramApp/start.spec.ts` 29; `instagramApp/panel.spec.ts` 34; `instagramApp/state.spec.ts` 5; `whatsappAccount.spec.ts` 7; `userscriptInstagram.spec.ts` 14; `userGuideLabels.spec.ts` 11. `npm run typecheck` y `npm run build:userscript` PASS. No se corrieron suites completas, navegador ni integraciones.
- Límite de cobertura: el helper de configuración de servidor sí tiene spec; el handler HTTP `status` no tiene seam unitario, por lo que su forma aditiva se cubrió por typecheck/build. El guard común del transporte tiene spy test, pero no hay spec de arranque WhatsApp que cubra DOM, insignias y los temporizadores al cambiar sesión; queda el smoke manual.
- Mergeado en #332 y publicado en el script 1.8.1 (#333); en producción desde el 02/11 (#334).

## Promoción a producción — 01/11/2026

- `staging` → `main` con el #330 (merge `8cc457a`): specs 99–105, las decisiones del propietario del 31/10 y el 01/11, y el script 1.8.0. Pedida por el propietario. El CI salió verde en el SHA exacto.
- **Respaldo previo:** `pg_dump -Fc` de `hospeda_crm` (50 MB, 3532 negocios, 54 migraciones), en el VPS en `~/backups/crm/hospeda_crm-pre-promotion-20261101-044552.dump` (3,9 MB, permisos 600). Verificado con `pg_restore --list`: 711 entradas, datos de 61 tablas.
- **Despliegue:** el auto-deploy de Coolify levantó el contenedor nuevo (imagen `8cc457a`, healthy), con `/_api/health` 200 y la SPA 200. Se aplicaron las migraciones 056 y 057 (`schema_migrations` = 56; están `crm_sales_material_share_attempts` y `crm_sales_materials.verticals`), sin errores en el log del arranque.
- **Pendiente del propietario:**
  - smoke en producción de los flujos principales;
  - la 1.8.0 en la computadora de un vendedor (spec 105 §12.1). La prueba manual en staging no se hizo antes de promover.
- **No se ejecutó:** el runbook de catálogos y ciudades (operación de datos aparte).


## Spec 105, bloque 5 — release del user script 1.8.0 — 01/11/2026

Versión del script 1.8.0 (`USERSCRIPT_MIN_VERSION` sigue en 1.5.0; la barrera de la spec 96 exige igual la última versión en la computadora); `@connect` conserva el host CRM (D4: los bytes viajan por Hospeda). Guía y README describen adjuntos, el separador de verticales y los cambios del panel de Instagram. Falta el smoke manual del propietario según §12.1 en staging y producción, además de coordinar el aviso previo a vendedores porque todos deberán actualizar el mismo día. Validación de este bloque: pendiente de ejecutar.

## Spec 105, bloque 2 — adjunto del user script — 01/11/2026

- Implementado localmente sin cambiar `USERSCRIPT_VERSION`: plan D2/D3, descarga binaria autenticada por `GM_xmlhttpRequest`, preview/caption en WhatsApp, fallback B/C, progreso/cancelación y lectura de filas de documentos. D1 conserva `messageId` y `materials` que entrega el contexto del CRM; el mismo panel obtiene esos metadatos.
- Se añadió `userscript/fixtures/document-caption.html` y cobertura para plan, descarga, inyección y lectura de documento. Al descartar una vista previa WhatsApp puede mover el caption al composer Lexical: el script intenta restaurar el flujo de texto; `execCommand('delete')` no lo limpia en todos los casos, y puede requerir Ctrl+A/Delete real, que el userscript no puede simular de forma fiable.
- D1 también expone «Adjuntar archivo» en chats abiertos desde el CRM cuando el texto de la caja coincide exactamente con el intento y hay un material elegible; el vendedor conserva el control de Enviar. El descarte de la vista previa deja el caption que WhatsApp mueve al composer como borrador de texto. Si queda otro texto que requiera limpieza, el userscript no puede emitir Ctrl+A/Delete confiable: puede requerir teclado real.
- Validación final: `timeout 200 npx vitest run --maxWorkers=1 userscript/src/attach.spec.ts userscript/src/compose.spec.ts userscript/src/userscript.spec.ts userscript/src/autoRegister.spec.ts` PASS (113); `timeout 200 npm run typecheck` PASS; `timeout 200 npm run build:userscript` PASS. Smoke manual §12.1 pendiente, con número propio, antes del bloque 5.

## Spec 105, bloques 3 y 4 — user script — 01/11/2026

Implementación local de los arreglos de sincronización y diagnóstico de la spec 103 (caché de contexto de Instagram a 10 s, revalidación al volver visible, redibujo al cambiar de chat aun con foco en un control, prueba estable en dos ticks y `learn()` estable; WhatsApp invalida el contexto al volver visible), diagnóstico de insignias en Ajustes y copy «Sin responsable». `materialPicker` agrupa con `otherVertical` y permite expandir «De otras verticales (N)»; si no hay material superior, expande todo. El endpoint ya incluía ese campo; solo faltaba tiparlo opcional en el cliente para compatibilidad con respuestas anteriores.

Pruebas de regresión añadidas para plegado/desplegado, lista sin material superior, copy del responsable, los motivos de diagnóstico, refresco y estabilidad del chat. Validación: `npm run typecheck` PASS; `npx vitest run --maxWorkers=2 userscript/src/materials.spec.ts userscript/src/compose.spec.ts userscript/src/userscript.spec.ts userscript/src/instagramApp/panel.spec.ts userscript/src/instagramApp/state.spec.ts userscript/src/visibility.spec.ts` PASS (152 pruebas); `npx vitest run --maxWorkers=2 userscript/src/instagramApp/inboxBadges.spec.ts userscript/src/instagramApp/panel.spec.ts userscript/src/instagramApp/start.spec.ts -t 'conversation list|Ajustes has the conversation-list badges|refreshes context older than ten seconds|revalidates the open chat|stable for the second tick'` PASS (32 seleccionadas). Sin build, navegador ni suite completa; sin cambio de versión. Próximo paso: revisar el resultado e integrar estos bloques con la rama principal de spec 105 antes de publicar 1.8.0.

## Spec 101, bloques 3 y 4 — enlace corto con slug, límites duros y «Abrir directo» — rama `feat/spec-101-links` (sin PR todavía) — 31/10/2026

Decisiones del propietario del 31/10/2026 (D1–D4; D5 es la spec 105).

- **Enlace (D1, D2):** los enlaces nuevos son `/m/<slug>-<4 caracteres base62>`. El slug sale del título al crear el enlace y queda guardado (`crm_sales_material_shares.public_slug`, migración `056_sales_material_short_links.sql`); se exige al abrir, sin distinguir mayúsculas y normalizando tildes. Slug equivocado o ausente → el mismo 404 que un token desconocido. Riesgo aceptado documentado en `generateShortShareToken` (62^4 ≈ 2^23,8; base62 en lugar de base64url para que el token nunca tenga `-` ni `_`). Colisiones: `ON CONFLICT (token_hash) DO NOTHING` y hasta 8 tokens nuevos, sin abortar la transacción del que llama.
- **Enlaces viejos:** el token de 43 caracteres sin slug sigue funcionando para siempre (fila con `public_slug` NULL); con slug delante es desconocido. No se reescribe ningún enlace enviado.
- **Límites duros (D1):** 5 búsquedas desconocidas (token, slug o ruta) por cliente por hora, ventana deslizante, en `crm_sales_material_share_attempts` (solo sha256 de la clave, sin IP en claro). IPv4 entera, IPv6 por /64. Decisión del propietario «Los válidos siempre abren» (31/10/2026): primero se busca el enlace; uno válido (token + slug) responde como siempre (200, 302 o 410) aunque el cliente haya gastado su cupo, también para bots y HEAD. Solo los fallos (token desconocido, slug equivocado o ausente, segmento roto, subruta desconocida) gastan cupo: 404, o 429 (`Retry-After: 3600`) una vez superado. Riesgo aceptado: con 4 caracteres queda el oráculo 429 contra 200 (pasado el cupo, un escáner distingue aciertos de fallos); se mantiene la regla de la spec 89. Bloqueo consultivo por cliente sobre los fallos (`pg_advisory_xact_lock`) para que pedidos en paralelo no pasen el límite. Limpieza de filas viejas cada 10 minutos por proceso. La IP sigue saliendo de `clientIp` (`CRM_CLIENT_IP_HEADER`, por defecto `x-real-ip` de Traefik). Se mantiene el tope en memoria de 300 pedidos por minuto.
- **Abrir directo (D3, D4):** `crm_sales_materials.open_direct` (por defecto apagado), casilla «Abrir directo» en «Nuevo material» y «Editar material», solo admin también en el servidor. Se lee al abrir. Una persona (GET, no bot) suma el registro técnico como siempre y recibe 302 al archivo (prefirmado inline) o al destino https del admin (revalidado: https y sin credenciales; si no, página). Bots de vista previa y HEAD siguen recibiendo la página. `/file` y `/download` siguen sin redirigir a terceros.
- **Envío:** `shareTokenHashesInBody`/`shareUrlInBody` reconocen los dos formatos (el corto solo con el origen de `PUBLIC_APP_URL`); `dispatch` rechaza con 409 un enlace corto cuyo slug se modificó. El reconocimiento es tolerante en el origen del CRM (host en cualquier caja; slug con `_`, `.` o borrado, `/m/<4>`): antes esos enlaces no se reconocían y `claimDraftMaterials` los revocaba en silencio, mandando un enlace muerto (hallazgo de la revisión, con regresión). Con «Abrir directo», si falla la URL prefirmada la persona recibe la página normal en lugar de un 500.
- **Tests:** unit `salesMaterialShare.spec.ts` (token, slug, normalización, `parseShareSegment`, IPv6 /64, segmentos rotos), `salesMaterialMessage.spec.ts` (regresión: enlace corto en el cuerpo, ambigüedad de 43, slug intacto), `materialShare.spec.ts` (válido abre pasado el cupo, fallo → 429, /64, abrir directo, prefirmado que falla → página), `SalesMaterialForm.spec.tsx` (rojo antes del cambio), `materialShareRoutes.spec.ts`. Integraciones en el contenedor descartable: `test-sales-material-share.ts`, `test-sales-material-composer.ts`, `test-sales-material.ts`, `test-sales-material-templates.ts`, `test-userscript.ts`: PASS. E2E actualizados (`material-share`, `material-composer`, `material-templates`) y typecheck con tsconfig temporal; **no se corrió** `npm run test:browser` ni `npm run build` (regla de recursos). Guía: nota de «Abrir directo» y formato del enlace, `docs/guia-de-uso.md` exportada.
- Próximo paso: PR a `staging` y CI (suite de navegador incluida).
## Decisiones del propietario del 31/10/2026 — spec 96 §10.1 y spec 104 D2, D3, D6 — rama `fix/owner-decisions-small` (sin PR todavía) — 31/10/2026

- **Spec 96 §10.1 (respuesta nueva):** `response_create` e `inbound_register` aceptan `newReply: true` (opcional); `ResponseRecordDialog` lo manda cuando «¿Responde a un mensaje que mandaste?» queda en «No, es una respuesta nueva». Con `newReply` el servidor no atribuye la respuesta a ningún envío abierto (`attributeResponseToSend` y `resolveSendOutcomeFromResponse`), rechaza `linkedMessageId` junto con `newReply` (400) y en `inbound_register` no toma el envío guardado en la fila. Sin `newReply` (clientes viejos, «Pidió no ser contactado» desde «Anotar lo que pasó») sigue la atribución por gestión de siempre; una respuesta vinculada a un envío no cambia.
- **D2 (restricciones por canal):** `restrict` usa la regla D1 (`assertCanRecordDoNotContact` con mensaje propio «Solo el responsable del negocio, el de una de sus gestiones o un administrador puede registrar restricciones por canal.»): admin, responsable del negocio o de una de sus gestiones no borradas; en un negocio No contactar, solo admin (1C). `lift` sigue solo admin. `TechnicalRestrictions.tsx` muestra el formulario a quien puede agregar, «Levantar restricción» solo a admin y textos nuevos para el responsable y para el vendedor ajeno.
- **D3 (persona preseleccionada):** en una actividad nueva de «Anotar lo que pasó», si el negocio tiene una sola persona activa queda tildada una vez (se ve en «Revisá lo que se guardará» y se puede destildar; no reaparece). No aplica al editar, cuando el llamador ya pasa `contactIds` ni después de un envío (`messageId`), para no desvincular un «Pidió no ser contactado» del envío. La preselección no cuenta como cambio sin guardar.
- **D6 (rótulo del email):** `hospedaEmailLayout.tsx` arma «HOSPEDA · {VERTICAL}» en mayúsculas (solo «HOSPEDA» sin vertical); el perfil comercial deja de decidir el rótulo y `commercialProfile` sale de `buildHospedaEmailHtml` y de sus llamadores (`communicationService`, `emailReply`, `templates.tsx`); el email de prueba de Configuración ya no pasa «CRM Hospeda».
- Tests (regresión primero): `test-communication.ts` (respuesta nueva por `response_create` e `inbound_register` sin resolver, 400 con envío; D2: responsable 200, responsable de gestión 200, vendedor ajeno 403 con el mensaje, levantar 403, No contactar 403), `responseOutcome.spec.ts`, `ResponseRecordDialog.spec.tsx`, `TechnicalRestrictions.spec.tsx`, `WorkEditor.forms.spec.tsx`, `hospedaEmailLayout.spec.ts`.
- **Validación local:** `npm run typecheck`; vitest focalizado (`--maxWorkers=2`) de los archivos tocados y vecinos; tras `seed`, `test-communication` PASS. **No se corrió** la suite de unidad entera, `npm run build` ni `npm run test:browser` (límite de recursos del equipo; quedan para CI). Ningún E2E menciona los textos cambiados. Guía actualizada (`user-guide.json`, `docs/guia-de-uso.md` regenerada).

## Spec 104, bloque 3 — avisos y email — rama `fix/spec-104-toasts-email` (sin PR todavía) — 31/10/2026

La spec 104 sigue en revisión; los bloques 1 y 2 van en #316 y #317 (no están en esta rama). Bloque sin decisiones del propietario (hallazgos 36 y 38, sin D6).

- **Contraste (36):** `.toast` suma borde `--border-strong`, franja izquierda de 4 px con el color del tipo (`[data-type=success|error|warning|info]` → `--success`, `--error`, `--warning`, `--info`) y sombra `--shadow-lg`; mismos tokens en claro y oscuro. Las reglas nuevas quedan fuera de `@layer base` (`SonnerToaster.module.css`). Desvío: el diseño y el movimiento (`position`, `transform`, animación) siguen dentro de la capa, porque sacarlos le gana a las reglas de apilado de Sonner (`position:absolute`, `transform`) y rompe la pila de avisos.
- **Duración (36):** `TOAST_MS={success:4000,action:8000}` en `crmFeedback.ts`. `crmSuccess` usa 4000 sin destino y 8000 con destino; `InlineBusinessBadge`, `PersonalViewsDialog` (éxito, 4000), `TaskPostponeMenu`, archivar y Papelera (admin) en `BusinessRowActions` y «Cambio guardado» con «Deshacer» en `_index.tsx` (acción, 8000) pasan a la constante. Errores sin cambio; los avisos de advertencia de `SalesMaterialPanel` (10000) no son de éxito y quedan igual.
- **Capa de los paneles (36):** `CrmDrawer` (en `ui/CrmDialog.tsx`) envuelve el `Drawer` de Mantine y llama a `useDialogLayer(opened)`; lo usan `BusinessPreviewDrawer`, `ManagementPreviewDrawer` y el menú «Otras secciones» de `AppLayout`. Con cualquiera abierto el avisador pasa arriba al centro. El z-index del panel no cambia (lo que muestra encima, como tooltips, sigue igual). Con un diálogo abierto el avisador queda a 8 px del borde superior (`offset={top:8}`), por encima del encabezado.
- **Email (38):** el rótulo del encabezado pasa de `line-height:1.2` a `1.5` (`hospedaEmailLayout.tsx`) para que la tilde de «INVITACIÓN» no quede recortada. El texto del rótulo es D6 y no cambia. Paso 0 (capturas en Chrome, Firefox y Gmail) **no se hizo**: no había navegador en esta tarea.
- Tests (regresión primero, rojos antes del cambio): `crmFeedback.spec.ts` (nuevo: 4000 sin acción, 8000 con destino), `SonnerToaster.layer.spec.tsx` (vista previa de negocio y de gestión mueven el avisador arriba al centro; desplazamiento de 8 px con un diálogo abierto), `dialogWrappers.spec.ts` (nuevo, estático: ningún `Modal`/`Drawer` de `@mantine/core` fuera de `Dialog.tsx` y `CrmDialog.tsx`, lista de excepciones vacía), `hospedaEmailLayout.spec.ts` («INVITACIÓN» con tilde y `line-height` ≥ 1.4). Navegador: `actionable-toasts.e2e.ts` suma un caso con la API simulada (aviso sin acción que se va antes de 6 s; con la vista previa abierta, el aviso arriba al centro y sin tocar el pie del panel).
- **Validación local (31/10/2026):** `npm run typecheck`, `npx vitest run --maxWorkers=4` (266 archivos, 2403 pruebas) y `npm run build` en verde; typecheck del e2e tocado con un tsconfig temporal. **No se corrió** `npm run test:browser` ni integraciones (sin cambios de servidor). Guía sin cambios: no describe avisos.

## Spec 104, bloque 2 — formularios — rama `fix/spec-104-forms` (sin PR todavía) — 31/10/2026

Bloque sin decisiones del propietario (hallazgos 24 editor, 25 copy, 28, 29 copy, 31, 32, 33 y 37 prevención). El bloque 1 está en #316 (no está en esta rama); D2, D3, D4 y D5 quedan para el bloque 4.

- **Editor de trabajo (24, 31, 32, 33):** el resumen «Revisá lo que se guardará» dice «Ninguna persona elegida» con «Elegir personas» (abre «Participantes y notas» o «Revisar con quién hablamos» y lleva el foco a la lista) o «El negocio no tiene personas cargadas»; nada se preselecciona (D3). `WorkTarget.agenda` hace que «Agendar encuentro» y «Anotar encuentro realizado» abran con el primer tipo activo de agenda y lo listen primero. Una búsqueda asentada (2+ caracteres) con un solo negocio muestra debajo del buscador «Elegir H123 · Nombre · Ciudad» (un clic, o Enter en el buscador) y, si es No contactar, la marca «No contactar»; **no se elige solo** (desvío de la spec tras la revisión: elegir automáticamente desmontaba el buscador mientras se tipeaba y se perdían teclas). Enter en el buscador nunca envía el formulario. La consulta de búsqueda ya no depende del negocio elegido, así que elegirlo no vacía las opciones. El selector muestra «H123 · Nombre · Ciudad».
- **Hora en 24 h (33):** `CrmTimeInput` nuevo (`src/components/ui/`) sobre `TimePicker` de `@mantine/dates` 9.7.1 (`format="24h"`, confirmado con Context7 y la fuente instalada): horas y minutos en dos segmentos, nunca «03:00 PM». Reemplaza la hora de la tarea y «Fecha y hora real» pasa a «Fecha real» (`CrmDateInput`) + «Hora real» (`CrmTimeInput`), mismo valor `YYYY-MM-DDTHH:mm` hacia `argentinaInstant` (sin cambio de contrato). Fecha y hora en la misma fila (`.dateTimeRow` en `CrmLayout`; una columna en el celular) y el calendario abre `bottom-end` para no tapar la hora. `CrmDateInput` y `CrmTimeInput` usan `useInlineInvalid` (mensaje en castellano; `refresh` vuelve a leer el mensaje cuando cambia el límite, así «posterior a hoy…» desaparece al pasar a otro día); `invalidMessage` muestra límites de fecha y hora como «31/10/2026 14:05» y usa el mensaje propio de `setCustomValidity` («No puede ser posterior a hoy 14:05.»).
- **Valores fuera de la lista (25):** «{valor} · no está en la lista» y la ayuda «Este valor no está en la lista actual. Elegí uno de la lista para corregirlo.» (enlazada con `aria-describedby`; `NativeSelect` ahora suma la descripción del llamador a la de Mantine) en Cargo, Canal preferido, Vertical y los demás selectores del editor comercial. Mientras carga el catálogo, el valor guardado se muestra tal cual y no se marca.
- **Casillas (28):** las reglas `.form input` / `.rule input` de `Pipeline.module.css` y `.form input` de `Commercial.module.css` excluyen `[type=checkbox]` y `[type=radio]` (Mantine está en `@layer`, así que el fondo del formulario tapaba el tilde). Prueba estática `formCheckboxCss.spec.ts`. Las mismas reglas (y `.form :is(input,…)`) excluyen los segmentos de hora `.mantine-TimePicker-field` con `:not(:where(…))` (sin subir la especificidad), para que horas y minutos no dibujen un borde, padding, ancho 100 % y alto mínimo propios adentro del campo; prueba estática `formTimeSegmentCss.spec.ts`. No se verificó en el navegador.
- **Restricciones (29):** quien no es admin lee a quién avisar y que «Pidió no ser contactado» lo registra el responsable del negocio o de una de sus gestiones (regla D1 de `canRecordDoNotContact`); sin cambio de permisos (D2).
- **Ciudades (37):** `catalogCity.ts` (puro, `normalizeSearchText`, ñ ≠ n). `addCity` responde 409 «Ya existe «San José». Usá esa.» ante un duplicado normalizado activo y reactiva una coincidencia inactiva. Con duplicados ya guardados («San Jose» y «San José»), `findCityRow` prefiere una fila activa y, en el mismo estado, la escritura exacta: un nombre bien escrito nunca se reescribe a la variante (cliente y servidor). `addCity` devuelve `city` y Configuración avisa con la escritura del catálogo. `CityInput` (Autocomplete de Mantine sobre `settings.cities`) en `CommercialEditor` y `BusinessQuickCreate`; al guardar, una coincidencia normalizada exacta se guarda con la forma del catálogo y el aviso dice «Se guardó como «San José», la ciudad de la lista.». Los datos existentes siguen para D5.
- Tests (regresión primero, rojos antes del cambio): `WorkEditor.forms.spec.tsx`, `CrmTimeInput.spec.tsx` (incluye `CrmDateInput`), `useInlineInvalid.spec.ts`, `catalogCity.spec.ts`, `CommercialEditor.forms.spec.tsx`, `TechnicalRestrictions.spec.tsx`, `formCheckboxCss.spec.ts`; `formTimeSegmentCss.spec.ts`; `test-commercial.ts` suma `addCity` (409 con el nombre existente, reactivación, ñ ≠ n; rojo con el `addCity` anterior: `200 !== 409`) y duplicados existentes (exacto activo sin cambios, exacto inactivo reactivado, activa gana a inactiva exacta; rojo con el `find` anterior: `409 !== 200`). E2E actualizados (solo con typecheck, la suite de navegador no se corrió): `work.e2e.ts` («Fecha real» + segmentos de «Hora real» y «Minutos» en los dos registros, y la hora de la tarea comprobada como «15» + «00»), `session-expiry.e2e.ts` (clic en «Elegir H… · … · Colón»), `light-activity-log.e2e.ts` («Fecha real»; el campo requerido vacío ahora es la hora, porque la fecha de Mantine restaura su valor al salir). Revisados todos los `tests/browser`: no quedan «Fecha y hora real», «(histórico)» ni `fill('HH:MM')` de hora.
- Guía actualizada (`user-guide.json`, `docs/guia-de-uso.md` regenerada): negocio único con botón para elegirlo, hora de 24 h al lado de la fecha, «Agendar encuentro» con tipo de encuentro, «Elegir personas», valores fuera de la lista, ciudades de la lista y quién registra restricciones por canal.
- **Validación local (31/10/2026, tras la revisión):** `npm run typecheck`, `npx vitest run --maxWorkers=4` (272 archivos, 2437 pruebas) y `npm run build` pasaron; tras `seed`, `test-commercial`, `test-work` y `test-communication` PASS. Los tres E2E tocados pasan un typecheck temporal; la suite de navegador no se corrió.

## Spec 104, bloque 1 — ficha y vista de gestión — rama `fix/spec-104-business-view` (sin PR todavía) — 31/10/2026

La spec 104 está en revisión en #314 (no está en esta rama). Bloque sin decisiones del propietario: hallazgos 22, 23, 24 (encabezado y Gestiones), 26, 27 (copy y plurales) y 30. Sin migraciones ni cambios de permisos.

- **22 (columna izquierda):** dentro de `.businessAside`, `.businessFacts` pasa a una columna (etiqueta arriba, valor abajo) con `overflow-wrap:break-word`; el resto de los usos de `.businessFacts` no cambia (`Commercial.module.css`).
- **23 (enlaces):** helper puro `src/helpers/businessLinks.ts` (`BUSINESS_LINK_FIELDS`, `businessLinkHref`, `businessLinkFacts`): solo `http:`/`https:` (rechaza `javascript:`, `data:`, `mailto:` y otros), dominio sin esquema → `https://`, Instagram vía `instagramProfileUrl`. «Datos del negocio» suma el grupo «Enlaces» (sitio web, Google Maps, Instagram, Facebook, Airbnb, Booking, Turismo Entre Ríos) con `target="_blank" rel="noopener noreferrer"`, ícono, recorte con puntos suspensivos y el valor completo en `title`; un valor que no es URL queda como texto «(no es un enlace válido)»; los vacíos se suman a «Sin cargar». La vista previa del negocio enlaza Instagram y Web (`BusinessChannel` con `href` opcional). Abrir un enlace no registra nada y sigue visible con No contactar.
- **24 (personas):** el encabezado dice «Último contacto: todavía no hay ninguno registrado» (`BusinessLastContactLine`). Gestiones (`entity:'opportunity'`) lee `managementTableSource()` (`businessTable.ts`): `contact_name = coalesce(persona principal de la gestión, persona principal del negocio, leads.contact_name)`, sin personas borradas; la columna, el filtro de texto, las reglas avanzadas, el orden y la búsqueda libre usan la misma expresión. Mismo contrato (`contactName:string|null`), mismos permisos. Los 22 snapshots de SQL de Gestiones cambian solo en el `FROM`.
- **26 (Comunicación de la gestión):** `LeadDetailDialog` pasa `onContact`/`onSendMaterial` a `CommunicationPanel` (solo sin solo lectura y con el detalle cargado, misma clave de consulta que la sección compacta) y abre `BusinessContactDialog` con `initialLeadId` = la gestión y foco de vuelta al cerrar. Tras la revisión: los botones de canal solo se ofrecen si la gestión está abierta (regla compartida `isOpenManagement` en `contactChannels.ts`, la misma de `BusinessContactDialog`); si está cerrada se muestra «La gestión está cerrada. Para contactar, abrí el negocio.» y si el detalle o las etapas fallan, un `QueryErrorNotice` con «Reintentar». El estado de la lista dice «1 de 1 negocio cargado». Se quitaron las props muertas `onWhatsApp`/`onEmail` (y sus pasajes en `sale.tsx` y `_index.tsx`); `?contact=` sigue igual.
- **27 (textos):** «GESTIÓN CERRADA SIN VENTA» (`NextWork`). `plural()`/`pluralWord()` (nuevo, `vocabulary.ts`) en `OpportunityStart`, `BusinessTrashPanel`, `reactivation`, `trash`, `PipelineBoard` y, por la búsqueda del mismo patrón, `BusinessReassignment`, `TodayList`, `inbox` y `business-list`. Prueba estática `pluralGuard.spec.ts` (con tres excepciones justificadas). «Derivada a Leandro» no se tocó (D1).
- **30 (documentos):** el texto vacío dice «Usá «Agregar documento o recurso»…» solo a un admin sin solo lectura; el vendedor ve «Los documentos los carga un administrador; si falta alguno, pedíselo.».
- Tests (regresión primero, rojos antes del cambio): `test-commercial.ts` (Gestiones: persona de la gestión, del negocio, borrada no se usa, `contact_name` heredado, filtro de texto y regla avanzada), `businessLinks.spec.ts`, `BusinessSidebar.spec.tsx`, `BusinessChannel.spec.tsx`, `LeadDetailDialog.spec.tsx`, `NextWork.spec.tsx`, `ResourcesPanel.spec.tsx`, `pluralGuard.spec.ts`. E2E actualizado: `business-contact.e2e.ts` (texto del último contacto).
- Guía (`user-guide.json`, `docs/guia-de-uso.md` regenerada): enlaces y «Sin cargar» en «Cargar o completar un negocio», botones de canal en la gestión, documentos para vendedores.
- **Validación local (31/10/2026):** tras `seed`, `test-commercial`, `test-search`, `test-business-history`, `test-communication`, `test-permissions` y `test-usability` PASS. `npm run typecheck`, `npx vitest run --maxWorkers=4` (268 archivos / 2397 tests) y `npm run build` OK. El e2e tocado typecheckea; la suite de navegador no se corrió localmente.

## Spec 102, bloques 3, 4 y 5 — portada automática de enlaces, verticales y selector de categorías — rama `feat/spec-102-verticals-covers`, sin PR todavía — 31/10/2026

Implementa D1, D3–D6 del propietario (31/10/2026). D2 no pide cambios.
- **Bloque 4 (verticales, D3–D5).** Migración `057_sales_material_verticals.sql`: `crm_sales_materials.verticals text[] NOT NULL DEFAULT '{}'` (máx. 20). El material nunca tuvo vertical: no hay datos que migrar y vacío = «todas las verticales». `create`/`update` aceptan `verticals` (opcional): nombres exactos del catálogo activo; una inactiva que el material ya tenía se conserva. `GET /_api/sales_materials` devuelve el catálogo activo (`verticals`) y, con `forAccountId`/`forLeadId`, `contextVertical` y `verticalMatch` por material, ordenado propia → todas → otras (`salesMaterialRelevance.ts`, alias de `canonicalVertical`). La vertical se lee solo con permiso de lectura (gestión, si no el negocio; una gestión de otro negocio se ignora). Selector del vendedor («Enviar material», «Agregar material de venta»): arriba lo propio y lo de todas, «De otras verticales (N)» plegado; si arriba no queda nada, todo desplegado con aviso. Admin: «Verticales» en el formulario, insignias en la tarjeta, filtro «Vertical». User script: `materials` ordena igual y suma `otherVertical` (los scripts instalados ya respetan el orden).
- **Bloque 5 (categorías, D6).** `CreatableMultiSelect` (Mantine `Combobox` + `PillsInput`): busca sin tildes (ñ ≠ n), ofrece «Crear categoría «X»» sin coincidencia exacta, muestra «Creando categoría…», bloquea el doble intento y deja el error con lo escrito. Se quitó «Nueva categoría». `category_create` sigue solo admin.
- **Bloque 3 (portada de enlaces, D1).** `POST /_api/sales_materials/link_preview` (`{id,revision}`, solo admin, enlace activo, revisión vigente, 20 por minuto por admin) toma la URL **de la base** y devuelve los bytes de la imagen; el navegador la achica y la guarda por el camino normal (`saveLinkAutoCover` → `saveAutoCover`, `auto:true`: la manual siempre gana). Se usa al crear un enlace sin portada, en «Nueva versión» de un enlace con portada automática o sin portada, en «Generar portadas faltantes» y en «Generar desde el enlace» (diálogo «Portada»). `linkPreview.ts`: solo https/443, sin credenciales ni IP literal, DNS propio con todas las direcciones públicas (bloquea privadas, loopback, link-local, CGNAT, multicast, reservadas, documentación, IPv4 mapeada/compatible, NAT64, Teredo, 6to4, fuera de `2000::/3`), conexión fijada a la IP validada, redirecciones manuales (máx. 3) revalidadas, 8 s en total y 4 s de conexión, HTML ≤ 1 MB, imagen ≤ 5 MB con tipo y firma PNG/JPEG/WebP/GIF (sin SVG), sin cookies, UA fijo. El log registra solo host y resultado. Sin dependencias nuevas.
- Tests (regresión primero donde se pudo): unit `linkPreview.spec.ts` (66), `salesMaterialRelevance.spec.ts`, `CreatableMultiSelect.spec.tsx`, `SalesMaterialPicker.spec.tsx` (nuevos), `salesMaterialAutoCover.spec.ts`, `SalesMaterialForm.spec.tsx`, `SalesMaterialFilters.spec.tsx`, `salesMaterialGroups.spec.ts`; integración `test-sales-material-verticals.ts` (nueva, en CI) y `test-userscript.ts` (orden y `otherVertical`); e2e `material-screen.e2e.ts` (categoría creada desde el selector, vertical, portada de enlace con la vista previa simulada) y `material-composer.e2e.ts` («De otras verticales»). Guía actualizada.
- **Validación local (31/10/2026):** tras `migrate` y `seed`, `test-sales-material-verticals`, `test-sales-material`, `test-sales-material-share`, `test-sales-material-composer`, `test-sales-material-templates` y `test-userscript` PASS. `npm run typecheck` OK; vitest dirigido a los archivos tocados OK; los e2e tocados typechequean. **No se corrieron** la suite completa de vitest, `npm run build` ni la suite de navegador (quedan para CI). Smoke manual del transporte real: github.com y youtube.com dan imagen, example.com «sin imagen», http y localhost bloqueados.
- **Correcciones de revisión (31/10/2026).** (1) `extractPreviewImage` pasó de regex con repetición anidada (O(n²) con `<meta aaaa…` o `<meta<meta…`, bloqueaba el event loop y el timeout no lo corta) a un escáner lineal sobre los primeros 64 KB hasta `</head>`; test con páginas hostiles de 1 MB < 200 ms. (2) Entidades numéricas fuera de Unicode o surrogates quedan como texto (antes `RangeError`); solo se decodifican las etiquetas de imagen. (3) «Generar portadas faltantes»: un 429 del límite por minuto corta la tanda con aviso «esperá un minuto y tocá de nuevo…» y esos materiales no quedan como fallidos. (4) Mientras se crea una categoría, «Guardar» queda deshabilitado con «Creando categoría…». (5) Duplicados de categoría: cliente y servidor usan `salesMaterialCategoryKey` (= `cityKey`: sin tildes, mayúsculas ni espacios repetidos, ñ ≠ n) contra activas **y** desactivadas; una desactivada pide reactivarla en Configuración; creación serializada con advisory lock (sin índice único: los nombres ya guardados podrían chocar). (6) `createHttpsFetchPinned({port,ca})` (solo para tests) + `linkPreview.transport.spec.ts` con servidor TLS local y certificado efímero de `openssl` (se saltea si no hay `openssl`).

## Spec 102, bloques 1 y 2 — portada del PDF y portada manual de enlaces — rama `fix/spec-102-material-covers`, sin PR todavía — 31/10/2026

- **Bloque 1 (hallazgo 15d, PDF sin portada y sin ofrecer crearla).** `autoCoverPlan` (nuevo, `salesMaterialAutoCover.ts`) devuelve el formato o el motivo («Este PDF pesa más de 150 MB: …», «El navegador no puede leer este video.»); `autoCoverFormat` queda como atajo. Tope de PDF de 50 MB → **150 MB** (archivo elegido y archivo guardado). `autoCoverFailure` traduce el error real (contraseña, PDF ilegible, descarga, tiempo, chunk viejo → «Se actualizó el CRM: recargá la página y probá de nuevo.»); `saveAutoCover` lo devuelve, marca `reload`/`conflict` y escribe `console.warn('[portada automática]', id, error)`. Un chunk viejo no entra en `failedAutoCoverIds`.
- Aviso al guardar: el motivo va en el texto y `onSaved(message,{coverMaterialId})` hace que `SalesMaterialPanel` muestre un `toast.warning` con la acción **«Elegir portada»**, que abre «Portada» de ese material (lo busca en la lista y, si no está, lo vuelve a pedir).
- «Portada» suma **«Generar desde el archivo»** (archivo activo sin portada manual y con formato que admite portada; con «Generando portada…», bloqueo de doble clic, motivo junto al campo de imagen, toma la revisión nueva tras un 409, deshabilitado sin almacenamiento). Usa `saveMissingAutoCover({explicit:true})`, que ignora los fallos previos de la sesión y, sobre una portada quitada (`none`), manda `replaceRemoved:true`. Un PDF de más de 150 MB muestra el motivo en vez del botón.
- Servidor: `replaceRemoved` opcional en la acción `cover` (`salesMaterials.schema.ts`, `salesMaterialService.ts`): con `auto:true` reemplaza `none`; una portada manual sigue ganando; sin `auto` no cambia nada. Solo admin (`assertSalesMaterialAdmin`, sin cambios).
- pdf.js completo (`pdfThumbnail.ts`): `wasmUrl`, `iccUrl`, `cMapUrl` + `cMapPacked`, `standardFontDataUrl` en `/assets/pdfjs-<versión>/` (absolutas, las pide el worker). Plugin de Vite `src/server/pdfjsAssets.ts`: en dev sirve las carpetas `wasm/`, `iccs/`, `cmaps/`, `standard_fonts/` del paquete (confirmadas en 6.4.299) y en el build las copia con su nombre (3,4 MB, 200 archivos; caché inmutable por la carpeta versionada). Un archivo guardado se lee por rangos (`disableStream`, `disableAutoFetch`). Comprobado sobre el build: el fallback estático de producción sirve el wasm como `application/wasm` y el resto con 200.
- «Generar portadas faltantes» incluye ahora los PDF de hasta 150 MB.
- **Bloque 2 (portada manual de enlaces).** «Portada (opcional)» al crear un enlace y «Portada» en el menú de la tarjeta de un enlace. El servidor ya lo admitía; queda fijado por integración.
- **Causa del PDF del propietario sin confirmar:** el bloque cubre H1–H4 de la spec, pero falta que el propietario comparta el tamaño del PDF o el texto exacto del aviso para saber cuál fue.
- Tests: unit `salesMaterialAutoCover.spec.ts`, `pdfThumbnail.spec.ts`, `pdfjsAssets.spec.ts` (nuevo), `SalesMaterialForm.spec.tsx`, `SalesMaterialCard.spec.tsx`, `SalesMaterialPanel.cover.spec.tsx` (nuevo); integración `test-sales-material.ts` (`replaceRemoved`, portada de enlace, permisos) y `test-sales-material-share.ts` (página pública y `og:image` de un enlace con portada); e2e `material-screen.e2e.ts` (PDF CMYK con fuente estándar no embebida, PDF ilegible con «Elegir portada» y «Generar desde el archivo», enlace con portada) con fixtures sintéticas en `tests/browser/fixtures/pdf.ts`. Guía actualizada (`user-guide.json`, `docs/guia-de-uso.md`).
- **Correcciones de la revisión (31/10/2026):** (1) al cancelar por tiempo, pdf.js rechaza con sus propios errores (`RenderingCancelledException`, worker destruido) antes de nuestro chequeo; `renderPdfCover` y `renderPdfThumbnail` ahora relanzan el motivo del abort, así se ve «La portada tardó demasiado.» y no «No se pudo leer el PDF.». (2) «Elegir portada» del aviso no abre «Portada» si hay otra ventana abierta o el panel está ocupado («Generar portadas faltantes», archivar): avisa «Cerrá la ventana abierta…» / «Esperá a que termine la operación en curso…». (3) El e2e del PDF CMYK suma Symbol (pdf.js siempre lee `FoxitSymbol.pfb`, comprobado contra pdf.js 6.4.299) y exige al menos ese pedido a `/assets/pdfjs-` con 200. (4) Tras un 409, «Generar desde el archivo» reintenta con el material entero recién leído (revisión y `coverSource`), así una portada quitada mientras tanto se reemplaza y no se informa como manual. (5) «Generar desde el archivo» tiene «Cancelar»: aborta la descarga, el dibujo y la subida de la portada. (6) `TypeError: Load failed` (Safari) se informa como error de descarga. (7) El build ya no copia `quickjs-eval.*` (sandbox de scripting del visor, `getDocument` no lo usa) ni los `LICENSE*`; tampoco se sirven en dev.
- **Validación local (31/10/2026):** tras `seed`, `test-sales-material`, `test-sales-material-share`, `test-sales-material-composer` y `test-sales-material-templates` PASS. `npm run typecheck`, `npx vitest run --maxWorkers=4` (2374 tras las correcciones de la revisión) y `npm run build` OK. El e2e tocado typechequea; **la suite de navegador no se corrió en local** (queda para CI).

## Spec 103, bloques 5 y 6 (D1–D5) — «Mensajes sin asociar» por conversación — rama `feat/spec-103-unmatched-inbox` (sin PR todavía) — 31/10/2026

Implementa lo decidido por el propietario el 31/10/2026. Fuera de alcance: B4/script 1.8.0 (spec 105), D6 (espera el diagnóstico en producción) y D7 (espera el prototipo).

- **D1/D2.** Una tarjeta por conversación: un chat de Instagram (por IGSID) o todos los emails de un remitente, tildados por defecto; se asocian solo los tildados (`ids` en `POST /_api/inbound/assign`, con `movedCount` y `skipped`). Sugerencias puras en `src/helpers/inboundSuggestions.ts` (Instagram y email exactos, dominio no gratuito como «Posible», máx. 3, sin papelera ni fusionados) con «Asociar a H123» de un clic (su única gestión abierta y la persona de la coincidencia); «Otro negocio» abre la búsqueda manual (`InboundBusinessPicker.tsx`). Filtro «Canal» y total de conversaciones. Sin sugerencia por nombre (regla 4 de §7.2) ni número en la navegación.
- **D3.** «Descartar» con motivo fijo u «Otro» con texto; vista «Descartados» con «Restaurar». **Sin migración:** el estado es `status='dismissed'` con `account_id` nulo (ya admitido) y el motivo va en `crm_resource_journal` (`inbound_dismissed`/`inbound_restored`; `crm_communication_journal` exige negocio). Endpoints `POST /_api/inbound/unmatched/dismiss|restore`, solo admin.
- **D4.** Casilla tildada por defecto «Guardar @usuario/email en el negocio» (o en la persona elegida sin email), solo si el dato está vacío; el email solo con remitente verificado (DMARC pass en los `Authentication-Results` guardados: el remitente del sobre no se guarda, así que SPF solo no alcanza). El `UPDATE … WHERE` vacío evita pisar; chequeo de duplicado con No contactar; journal comercial `account_updated`/`contact_updated` con `source:'inbound_unmatched'`; si falla, no se asocia.
- **D5.** «Volver a buscar negocios» (`POST /_api/inbound/unmatched/rescan`): reglas automáticas de siempre (usuario de Instagram en un solo negocio; email verificado en un solo negocio vía `senderCandidates` + `chooseInboundMatch`), máx. 50 consultas a Meta y 15 s en total por clic; los chats con IGSID quedan nombrados por su usuario aunque no se asocien.
- **Correcciones de la revisión (31/10/2026).** (1) D5 tiene un plazo total de 15 s (Meta y base) y responde parcial con `unchecked` («quedan N por revisar, tocá de nuevo»); la pantalla espera 30 s (`RESCAN_CLIENT_TIMEOUT_MS`), así que nunca queda «incierto». Una sola búsqueda a la vez: `pg_try_advisory_lock` de sesión en una conexión reservada (`db.connection()`) que hace todo el trabajo y se libera en `finally` (o al morir la conexión); la segunda recibe 409 «Ya hay una búsqueda en curso». (2) El journal comercial de D4 guardaba `metadata` como string JSON (jsonb string, `metadata->>'source'` nulo): ahora va como objeto, igual que `commercial.ts`. (3) D4 toma el @usuario también de `crm_instagram_contacts` (lo que muestra la tarjeta). (4) D4 no ofrece ni acepta guardar un @usuario o email que ya tiene otro negocio vivo (la recepción exige exactamente uno); la tarjeta dice «Ese @usuario ya está en H456 · …» (la pantalla es solo admin, que ve todo). (5) D4 no tiene helper reutilizable del alta/edición (`updateBusinessFields` solo cubre ciudad, responsable y clasificación), así que aplica las mismas reglas explícitamente sin perder el `UPDATE … WHERE` atómico: Instagram como URL canónica + chequeo No contactar; email recortado, en minúsculas y validado con Zod + chequeo No contactar. (6) Historial global: `resource_inbound_dismissed`/`resource_inbound_restored` con etiqueta propia y área «Mensajes sin asociar». (7) `storedSenderVerified` ya no confía en filas guardadas por el Worker de 656ed9f (23/10, copias de `Authentication-Results` unidas con «, »): solo un único resultado cuyo authserv-id sea `mx.cloudflare.net` (constante que un test mantiene igual al `wrangler.toml`); el servidor no puede leer la variable del Worker. (8) `disabledReason` en «Otro negocio»/«Cancelar», texto del orden real, «Más de N» al tocar el límite de filas (`totalAtLeast`), `skipped` en el aviso de descarte, 400 para `view`/`channel` inválidos y los ecos de Instagram movidos por D5 van a la única gestión abierta como en el webhook.
- **Bug encontrado:** `assignPOST` leía el cuerpo con `request.json()` y la pantalla manda SuperJSON (`postJson`), así que asociar desde la pantalla fallaba con «Required». Corregido con `parseJsonOrSuperJson` (regresión en `parseBody.spec.ts` y en la integración).
- Tests: unit `inboundSuggestions.spec.ts` (nuevo), `parseBody.spec.ts` (nuevo), `InboundUnmatchedPanel.spec.tsx` (reescrito, 17), `userGuideLabels.spec.ts`, `routes.spec.ts`; integración `scripts/test-inbound-unmatched.ts` (nuevo, en `test:inbound`), `test-inbound-email-ui.ts`, `test-inbound-email.ts`, `test-inbound-email-reply.ts`, `test-inbox.ts` PASS contra PostgreSQL descartable. `test-instagram.ts` no corrió (TCP; lo corre CI). E2E nuevo `tests/browser/inbound-unmatched.e2e.ts` (con mocks de ruta) solo tipado, no corrido. `npm run build` y la suite completa no corrieron (regla de recursos).

## Spec 103, bloques 1, 2 y 3 — panel de WhatsApp, clave de integraciones y «Mensajes sin asociar» — rama `fix/spec-103-userscript-context-and-inbox` (sin PR todavía) — 31/10/2026

La spec 103 está en revisión en #312 (no está en esta rama). Bloques sin decisiones del propietario; solo servidor y CRM, **sin versión nueva del script** (el bloque 4, script 1.7.1, y los bloques 5–8 quedan afuera).

- **Bloque 1 (hallazgo 19):** `context?code=` / `?phone=` (`userscript.ts`) leía con SQL crudo sin alias y `CamelCasePlugin` renombraba las columnas, así que responsable, «No contactar» y archivado llegaban `undefined` al panel. Ahora usa alias entre comillas y un tipo de fila (`ContextAccountRow`) en lugar de `sql<any>`. `stage` lleva la etiqueta legible (`stageLabel`) y se agrega `stageKey` con la clave, en `context` de WhatsApp e Instagram y en los modelos de los dos paneles (helper `labeledStage` en `crmLabels.ts`): los scripts 1.7.0 instalados muestran «Contactado» sin actualizar. Revisados el resto de `userscript*.ts`: no hay otra consulta cruda que lea claves en snake_case. Efecto visible: desde el deploy, el panel deshabilita «Mandar un mensaje» en negocios con No contactar (antes no lo hacía); avisar a los vendedores.
- **Bloque 2 (hallazgo 18):** `encryptionKeyStatus` (`instagram.ts`, puro) distingue `missing` / `invalid` (con `hint:'hex'` si son 64 caracteres hexadecimales) / `ok`; `encryptionKey` acepta exactamente lo mismo que antes (comillas, base64url y sin `=` siguen siendo válidas). `GET /_api/integrations/instagram` suma `keyStatus`, `keyHint` y `tokenReadable` (sin la clave, su largo ni el token); `integrationPOST` responde 503 con «falta» o «no es válida»; la renovación diaria loguea `missing`/`invalid` por separado y, con una clave válida que no abre el token, guarda «La clave cambió: el token guardado no se puede leer.» sin llamar a Meta. Configuración → Instagram: «Conectado» solo con clave válida, token legible y sin vencer; «Vencido», «Con problemas» o «Sin conexión» en los demás casos; un solo aviso (falta / no válida con pista hexadecimal / la clave cambió). Corregidos `COOLIFY_DEPLOY.md` y `runbook-promocion-produccion.md` (decían que las comillas invalidaban la clave).
- **Bloque 3 (hallazgo 16, bugs):** cada tarjeta de «Mensajes sin asociar» es un `InboundUnmatchedCard` con su propia búsqueda, negocio, gestión, persona, envío y error; elegir un negocio en una tarjeta ya no habilita «Asociar» en otra. El selector muestra «H123 · Nombre · Ciudad» y solo gestiones abiertas (`openPreviewManagements`). `assignPOST` rechaza negocios fusionados, en la papelera o inexistentes con un texto legible (`assignableAccount`); un negocio archivado se acepta (Archivado bloquea salidas, no entradas, igual que el matching automático) además de las gestiones cerradas, y responde `accountCode` y, en un chat de Instagram, `movedCount`. Toast «Mensaje asociado a H123 · Nombre.» / «Chat asociado a H123 · Nombre: se movieron N mensajes.». Asociar sigue sin registrar respuesta, tarea ni etapa (queda «Por revisar»).
- Tests (regresión primero, rojos antes del cambio): `test-userscript.ts` (context por código y teléfono con responsable, No contactar, archivado y etapa «Contactado»/`main:contacted`; Instagram y modelos de los dos paneles), `test-instagram.ts` (clave hexadecimal, faltante y rotada; renovación con la clave rotada; ninguna respuesta lleva la clave; `movedCount`), `test-inbound-email-ui.ts` (fusionado, papelera, inexistente y gestión cerrada → 400 sin mover nada; archivado → 200), `instagram.spec.ts` (`encryptionKeyStatus`), `InstagramIntegration.spec.tsx` (insignia y avisos), `InboundUnmatchedPanel.spec.tsx` (estado por tarjeta, gestiones cerradas, código y ciudad, toast con cantidad).
- Guía actualizada (`user-guide.json`, `docs/guia-de-uso.md` regenerada): código y localidad en el selector, solo gestiones abiertas, aviso al asociar, negocios que no se pueden elegir.
- **Validación local (31/10/2026):** tras `seed`, `test-userscript`, `test-inbound-email-ui`, `test-inbound-email`, `test-inbox`, `test-instagram-open-chat` y `test-communication` PASS. `test-instagram.ts` lo saltea el runner local (usa TCP); se corrió una copia temporal con el socket local, PASS (CI corre el original). `npm run typecheck`, `npx vitest run --maxWorkers=4` (264 archivos / 2393 tests) y `npm run build` OK. No se tocaron e2e y no se agregó `inbound-unmatched.e2e.ts`; la suite de navegador no se corrió localmente.

## Spec 101, bloques 1 y 2 — enlaces sin cursiva y «Abrir WhatsApp» en un clic — rama `fix/spec-101-link-italics-and-open` (sin PR todavía) — 31/10/2026

La spec 101 está en revisión en #309 (no está en esta rama). Bloques sin decisiones del propietario (hallazgos 13 y 14; D6 con la recomendación A).

- **Bloque 1 (hallazgo 13):** `whatsappTextToPreviewHtml` (`templateChannelFormatting.tsx`) corta el texto en tramos URL / no URL; `*`, `_`, `~` y ```` ``` ```` solo formatean el texto entre URLs y cada URL sale como `<a href=URL>URL</a>` (escapada, puntuación final `.,;:!?)»` fuera del enlace). Aplica al editor del composer. La vista final y la vista previa de modelos usan `whatsappTextToReadOnlyHtml`: mismo formato, pero la URL es un `<span data-link>` que no navega (abrir `/m/<token>` desde el CRM sumaría un acceso técnico al enlace del cliente). `htmlToWhatsApp` devuelve el mismo texto. Sin cambios de servidor.
- **Revisión del bloque 1 (enlace que «crece»):** con el enlace precargado y `autolink`, TipTap hace la marca `link` inclusiva y el texto tipeado justo después de la URL entraba al enlace, que `htmlToWhatsApp` mandaba como `URL Saludos (URL)`; editar adentro de la URL dejaba `URLrota (URLoriginal)` y el token original seguía en el cuerpo. Dos capas: (a) en el editor de WhatsApp e Instagram (`PlainChannelLink` en `RichTemplateEditor.tsx`) un plugin devuelve a texto lo que sobra de un enlace cuyo texto empieza con su href (un enlace-URL nunca crece); un enlace con etiqueta propia («Agregar link» en el cursor y después tipear) sigue creciendo. No se usó `inclusive:false` porque rompía ese flujo (solo quedaba enlazada la primera letra). Email sin cambios. (b) `htmlToWhatsApp` (también el camino de servidor sin `DOMParser`) manda la etiqueta tal cual cuando es una URL o empieza con el href; `etiqueta (href)` queda para etiquetas con palabras propias.
- **Bloque 2 (hallazgo 14):** en `MessageComposer`, la barrera «Guardá el mensaje para ver el contenido final…» deja de aplicar solo a WhatsApp, que manda el cuerpo guardado; email e Instagram (D6 A) siguen como antes. `saveBody` (`salesMaterialDraft.ts`) guarda `text_body=body` solo en WhatsApp, como `edit` (vacío → `null`); email e Instagram igual que antes. «Seguir editando» (`DraftsBlock.tsx`) pasa un pie propio como `actionSlot` y cierra el bloque con `onOpened` solo en borradores de WhatsApp: «Abrir WhatsApp» queda visible mientras se edita y guarda y abre en un clic (`saveThenDispatch`). Email no cambia (§6.2.4): «Guardar cambios» y se envía desde la vista final. Sin autoguardado.
- Tests (regresión primero, rojos antes del cambio): `templateChannelFormatting.spec.ts` (nuevo; token real de 43 con dos `_`, `*`/`~` en URLs, dos URLs, puntuación, ida y vuelta; etiqueta-URL sin `(href)`, también sin `DOMParser`; vista de solo lectura sin `<a>`), `RichTemplateEditor.links.spec.tsx` (nuevo; TipTap real en jsdom: tipear después del enlace y editar adentro no duplican la URL en WhatsApp e Instagram; el enlace con etiqueta en el cursor sigue tomando el texto), `MessageComposer.materials.spec.tsx` (editor con el enlace entero; vista final sin enlace navegable), `MessageComposer.footer.spec.tsx` (borrador con material y `textBody:null` abre en un clic; con cambios `edit`→`dispatch`; conflicto 409 cierra la pestaña sin `dispatch` y conserva el texto; email sigue bloqueado; Instagram con cambios o sin `textBody` sigue bloqueado), `CommunicationPanel.view.spec.tsx` («Seguir editando» muestra «Abrir WhatsApp» y despacha; en email no hay botón de envío mientras se edita), `test-sales-material-composer.ts` (`material_add`/`material_remove` en un borrador WhatsApp en blanco dejan `text_body` igual al cuerpo; en email e Instagram queda `null`). E2E `material-composer.e2e.ts`: botón final habilitado apenas se agrega el material, enlace como `<a>` sin `<em>` en el editor, y un clic desde el editor sin «Guardar cambios».
- Guía actualizada (`user-guide.json`, `docs/guia-de-uso.md` regenerada): «Seguir editando» con el botón final en WhatsApp (email: guardar y enviar desde el mensaje final) y «Enviar material» sin «Guardar cambios».
- **Validación local (31/10/2026, tras la revisión):** tras `seed`, `test-sales-material-composer`, `test-sales-material-share` y `test-communication` PASS (la primera pasada también corrió `test-sales-material`, `test-sales-material-templates`, `test-communication-reads`, `test-work` y `test-userscript`, PASS). `npm run typecheck`, `npx vitest run --maxWorkers=4` (264 archivos / 2377 tests) y `npm run build` OK. Los e2e tocados (`material-composer`; `mantine-prompts` revisado sin cambios) typecheckean; la suite de navegador no se corrió en local (queda para CI).

## Spec 100 — «Requiere acción» compacto — cerrada el 31/10/2026

Los cinco bloques están mergeados a `staging` con CI verde en el SHA exacto: bloque 5 #303, bloque 1 #304, bloque 2 #305, bloque 3 #306, bloque 4 #307 (la spec entró en #302). Las decisiones D1–D8 se implementaron con la recomendación de la spec y quedan anotadas en `decisiones.md` como pendientes de revisión del propietario. Falta promover a `main`, que se hace con el lote completo (specs 99–104) y a pedido del propietario.

## Spec 100, bloque 4 — Hoy «Pendientes de contacto» y toast (4.2, 5.4, D8=A) — mergeado a `staging` (#307) — 31/10/2026

- Tarjeta de Hoy (`PendingOutcomes.tsx`, reescrito): «Pendientes de contacto · N» con los bloques y palabras de la tira, sin «Por revisar» (en Hoy es «Respuestas nuevas»): «¿Lo enviaste? · N» (una fila por envío; aperturas de WhatsApp o Instagram con «Sí, se envió» / «No se envió», que llaman a la misma acción `outcome` que la tira; intento manual con «Anotá cómo salió»), «Anotá cómo salió · N» (una fila por gestión con `OutcomeGroupRow`, nombre del negocio y la nota «vale para los N envíos») y «Vencidos · N» (plegado, sin contar, contestable). Se muestra también si solo hay vencidos. Cada fila tiene «Ver en el negocio» (`/accounts/{id}?section=communication&pending=open`, helper `businessPendingHref`). Se eliminó el bloque «Envíos sin confirmar · N».
- El diálogo de resultado vive en `TodayList`, fuera de la tarjeta, que se desmonta cuando el guardado la vacía (mismo patrón que `RequiresAction`).
- Mosaico «Pendientes de contacto» = `pendingCount({review:0})` (`unconfirmed.count + outcomes.groupCount`, sin vencidos), habilitado si es mayor que 0; se eliminó «· N sin confirmar». `dayProgress` recibe ese mismo número como `waiting`.
- Toast del editor de trabajo: cuenta lo mismo («Queda 1 pendiente de contacto en este negocio.» / «Quedan N pendientes de contacto en este negocio.») y «Ver en Comunicación» abre la tira desplegada (`&pending=open`). Salir sin anotar dice «Lo vas a encontrar en Hoy, en «Pendientes de contacto».».
- Resultado: para un mismo negocio, Hoy filtrado, el toast y la tira muestran el mismo número salvo «Por revisar», que solo cuenta la tira (spec 100 §4.2 y §16). Se actualizaron las JSDoc de `RequiresAction` y `RequiresActionStrip`, la guía (`user-guide.json`, `docs/guia-de-uso.md`) y los e2e `requires-action-strip` (Hoy por API filtrada por negocio con el mismo número, fila de Plan B en Hoy y «Ver en el negocio» llega desplegada) y `business-contact` (Hoy: «Sí, se envió» en la fila, después «Anotá cómo salió» en la fila de la gestión; «No se envió» directo).
- Sin cambios de servidor ni migraciones. Sin acción masiva en Hoy (spec 100 §11).
- Revisión corregida el 31/10/2026 (ya con el bloque 3 mergeado en la rama): (a) en Hoy, «Sí, se envió» / «No se envió» sobre un envío que ya estaba confirmado muestra el 409 «Este envío ya estaba confirmado.» como información (`toast.info`, mismo patrón que `ConfirmSendButtons`) y recarga con `invalidateAfterOutcome` (`communication`, `work`, historiales y detalle), así la fila se va; otro 409 (p. ej. «Este registro fue anulado.») sigue como error en la fila. (b) La tira se despliega también cuando la ficha ya montada recibe una navegación a `?pending=open` (el aviso «Ver en Comunicación» del editor de trabajo, o el mismo enlace otra vez después de «Ocultar»): `OpenOnNavigation` escucha la ubicación del router (clave y búsqueda) solo dentro de un router; sin router sigue leyendo `window.location` al montar. (c) `EXPIRED_FOLLOW_UPS_HELP` vive ahora en `contactOutcome.ts` y lo usan la tira y Hoy. (d) `docs/decisiones.md` suma las decisiones estables de la spec 100 (A1–A5 y D1–D8, estas como recomendación aplicada pendiente de revisión del dueño) y corrige 2B/14A («Pendientes de contacto»). Tests nuevos: 409 «ya confirmado» desde «Sí» y «No» en Hoy (información + claves recargadas), otro 409 sigue como error, y tira montada plegada que se despliega al navegar a `?section=communication&pending=open`. Revalidado: tras `seed`, `test-work`, `test-communication` y `test-userscript` PASS; typecheck, vitest (2346) y build OK; suite de navegador sin correr.
- **Validación local (31/10/2026):** tras `migrate` + `seed`, `test-work`, `test-communication`, `test-userscript`, `test-instagram-open-chat`, `test-commercial` y `test-business-history` PASS. `npm run typecheck`, `npx vitest run --maxWorkers=4` (2322) y `npm run build` OK. Los dos e2e tocados typecheckean; la suite de navegador no se corrió localmente.

## Spec 100, bloque 3 — acción masiva en «¿Lo enviaste?» (§8, D3=A con i) — mergeado a `staging` (#306); antes rama `feat/spec-100-bulk-confirm`, apilada sobre el bloque 2 (#305) — 31/10/2026

- `BulkConfirmSends.tsx` (nuevo): solo en la ficha del negocio (`RequiresAction bulk`, `CommunicationPanel` lo pasa sin `leadId`), en «¿Lo enviaste?» y en «Vencidos». Casilla en cada apertura de WhatsApp/Instagram que el usuario puede contestar y que no está esperando el eco o el script; barra con 2 o más: «Seleccionar todos ({N})» (con todas marcadas, «Deseleccionar todos»), y con selección «Sí, se enviaron (n)» / «No se enviaron (n)». Casillas sin marcar al inicio; cuando cambian las listas, la selección se recorta a lo elegible en el mismo bloque (una apertura que pasa a «Vencidos» llega sin marcar). Sin masivo en «Por revisar», «Anotá cómo salió» ni en intentos manuales.
- Confirmación obligatoria (`BulkConfirmDialog`, dueño `RequiresAction`, fuera de la tira para sobrevivir a la recarga): título que cuenta solo lo que se marca, con singular («¿Confirmás que enviaste este mensaje?»); lista «canal · destinatario · fecha hora · gestión» (para un admin, «· abrió {usuario}» si no la abrió él) de lo que se marca y, para «Sí», «No se van a marcar» con el motivo de `confirmSendBlockReason` (`sendBlockReason`); «Sí, marcar {N}» deshabilitado con «Ninguno se puede marcar como enviado.» si todo está bloqueado.
- Ejecución en el cliente (`runBulkOutcome`): una llamada a `outcome` por ítem, en secuencia, con `useGuardedMutation`; diálogo bloqueado («Guardando {i} de {N}…»), casillas y botones individuales deshabilitados (`ConfirmSendButtons locked`). Al terminar, el diálogo pasa al título fijo «Resultado» y se cierra con «Listo» (la X de `CrmDialog` sigue siendo «Cerrar»). Resultado por ítem («Marcado como enviado/no enviado», «Ya estaba confirmado» sin atribuir la fuente, motivo del bloqueo, el rechazo del servidor (4xx) o, sin respuesta HTTP / 5xx / respuesta ilegible, «No pudimos confirmar si se guardó. Revisá antes de repetir.»), toast resumen con singulares («1 de 1 marcado.», «2 de 3 marcados. 1 no se pudo marcar.», «… 1 sin confirmar si se guardó. 2 no se intentaron.») y recarga de consultas. Un resultado incierto frena la secuencia: el resto queda «No se intentó». Nunca reintenta solo: solo los rechazados (4xx) quedan seleccionados y «Reintentar los que fallaron (n)» vuelve a la confirmación con el estado recargado, a pedido; los inciertos y no intentados no se ofrecen.
- 409 «Este envío ya estaba confirmado.» (`ALREADY_CONFIRMED_MESSAGE`/`isAlreadyConfirmed` en `contactOutcome.ts`, usado también por el servidor): `ConfirmSendButtons` y `OutcomeAfterContact` («No, no lo envié») lo muestran como información (`toast.info`), recargan y no lo pintan como error; `OutcomeAfterContact` cierra con `left`.
- Tests: `BulkConfirmSends.spec.tsx` (nuevo; casillas, barra con 2+, gestión/espera sin masivo, listas del diálogo con bloqueados, todo bloqueado, secuencia con un 403 y un 409 en el medio, doble clic, resultado por ítem bajo «Resultado», sin reintento automático, reintento solo de rechazados, corte en el primer incierto (status 0 y 5xx) sin ofrecerlo para reintentar, «Listo», «Deseleccionar todos», recorte de selección al pasar a «Vencidos», «abrió» para admin, `bulkSummary` con singulares e inciertos, «Vencidos», 409 individual como información), `OutcomeAfterContact.spec.tsx` (409), `contactOutcome.spec.ts` (`isAlreadyConfirmed`); `scripts/test-communication.ts` amplía la secuencia a 200/403/409/200; E2E nuevo caso en `requires-action-strip.e2e.ts` (3 aperturas, una con restricción: 2 a marcar y 1 bloqueada, resultado en el diálogo «Resultado», cierre con «Listo», tira y API actualizadas, 2 llamadas).
- **Correcciones de revisión (31/10/2026):** título estable («Resultado») y «Listo» para el E2E; resultado incierto separado; singulares; «Ya estaba confirmado» sin fuente; recorte de selección y «Deseleccionar todos»; «abrió» para admin. Guía actualizada (`user-guide.json`, `guia-de-uso.md`). Tras `seed`: `test-communication` y `test-work` PASS; typecheck OK; vitest 262 archivos / 2331 tests OK; build OK; el E2E typechequea (tsconfig temporal, borrado); suite de navegador sin correr en local.
- **Validación local (31/10/2026):** sobre base descartable recién sembrada (`seed`), `test-communication`, `test-work`, `test-userscript` y `test-instagram-open-chat` PASS; `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 262 archivos / 2323 tests OK; `npm run build` OK; el E2E nuevo typechequea (tsconfig temporal, borrado) pero la suite de navegador no se corrió en local.

## Spec 100, bloque 2 — tira «Requiere acción» en la ficha — mergeado a `staging` (#305) — 31/10/2026

- `RequiresActionStrip.tsx` (nuevo): al montar, una línea «N pendientes · Revisar» (región `aria-label="Requiere acción"`), con el desglose a la derecha solo en contenedores de 600 px o más (container query; a 390 px una línea sin desglose, D4). N = `pendingCount` (por revisar + `unconfirmed.count` + `outcomes.groupCount`, D2). Hasta el bloque 4, Hoy y el toast siguen contando envíos (y sin «Por revisar»), así que sus números pueden no coincidir con la tira. Sin contados pero con vencidos, aperturas no contadas o material: «Sin pendientes · …» con «Ver». Sin nada: no se muestra (se eliminó «Nada pendiente…»). `?pending=open` la abre al montar (todavía nada enlaza ahí; lo agrega el bloque 4). Al resolver el último contado vuelve a plegada.
- Desplegada (`RequiresAction.tsx`): «Requiere acción · N» + «Ocultar» y los bloques «Por revisar · N», «¿Lo enviaste? · N» (entrada compacta: quién/qué/cuándo en una línea, botones, texto y material en «Ver mensaje y material»; las aperturas en espera o bloqueadas que el servidor deja afuera cierran el bloque sin contar, como en la spec 99), «Anotá cómo salió · N» (una fila por gestión con sus envíos —canal, destinatario, hora, fuente de confirmación—, máximo 3 y «+N más», y un solo «Anotá cómo salió» con el envío más nuevo; el editor dice «Este resultado vale para los N envíos de esta gestión.»; N es `groupTotal`, el total del grupo en el servidor antes del tope de 10 envíos por grupo), «Vencidos · N» (plegado, contestable, sin contar, con «Se muestran X de Y» si el servidor cortó la lista) y el material de aperturas ajenas. `actionSummary` cuenta gestiones («gestión sin resultado»). `OutcomeGroupRow` vive en `PendingOutcomes.tsx` para reutilizarlo en Hoy (bloque 4); Hoy no cambia en este bloque.
- E2E: helper `tests/browser/helpers/requiresAction.ts` (`openRequiresAction`), ajustados `contact-three-clicks`, `instagram-open-chat`, `material-composer` y `communication-resources`; nuevo `requires-action-strip.e2e.ts` (plegada, bloques, un resultado por gestión, vencido contestable sin escritura previa, número de la tira igual a los conteos de la API, 390 px, `?pending=open`).
- Correcciones de la revisión: (1) servidor, sin migración: un envío también queda resuelto cuando una actividad con resultado del mismo negocio y gestión está vinculada (`crm_messages.activity_id`) a un envío de ese contexto con `last_interaction_at` igual o posterior (`laterOutcomeCoversSend`, compartido por `pendingContactFollowUps` y `responseOutcomeService.openSends`). Caso: abrir WhatsApp 10:00 (la actividad nace a las 10:00), llamar 10:03, confirmar el WhatsApp 10:10 y anotar el resultado en él dejaba la llamada pendiente. Regresión en `test-work.ts` por los endpoints reales. (2) `groupTotal` por ítem. (3) El diálogo de resultado vive en `RequiresAction`, fuera de la tira, y sobrevive al refetch que saca la fila. (4) «¿Lo enviaste?» sin número cuando solo hay aperturas no contadas; la entrada compacta vuelve a mostrar «Nombre (+54…)».
- **Validación local (31/10/2026, después de las correcciones):** tras `seed`, `test-work` (con la regresión nueva, que falló antes del arreglo con la llamada todavía pendiente), `test-communication`, `test-userscript`, `test-instagram-open-chat`, `test-inbound-email-reply` y `test-business-history` PASS; además `test-permissions` y `test-inbound-email-ui` PASS. `npm run typecheck`, `npx vitest run --maxWorkers=4` (2310) y `npm run build` OK. Los e2e tocados typecheckean; la suite de navegador no se corrió localmente.

## Spec 100, bloque 1 — servidor: vencimiento, grupos y espera del script — mergeado a `staging` (#304) — 31/10/2026

- `pendingContactFollowUps` devuelve `{unconfirmed, outcomes, expired:{unconfirmed, outcomes}}`; cada lista suma `groupCount`. Vencimiento al leer con `now()` de la base, sin escribir nada: «¿Lo enviaste?» a las 72 h; «Anotá cómo salió» por gestión (negocio, gestión, tarea delegada), entera, 7 días después de su envío más nuevo (un envío nuevo la devuelve a la cuenta). El límite cuenta grupos (`dense_rank`), así un grupo nunca llega cortado; los ítems traen `delegatedTaskId`. Constantes en `contactOutcome.ts` (`UNCONFIRMED_STALE_HOURS`, `OUTCOME_STALE_DAYS`, `WHATSAPP_SCRIPT_WAIT_MS`).
- D7: una apertura de WhatsApp de menos de 5 minutos no entra en `unconfirmed` (ni en vencidos). La ficha la sigue listando sin contar (mensaje cargado) con «Esperando que el script de WhatsApp confirme el envío» y «Sí/No»; si el servidor ya la lista, gana el reloj de la base. `useConfirmWaitNow` recarga al terminar cualquiera de las dos esperas.
- `outcome` (`manual_sent`/`manual_not_sent`) sobre un envío ya `manual_sent` → 409 «Este envío ya estaba confirmado.» (antes 400 genérico).
- Helper puro `contactFollowUpGroups.ts` (`groupOutcomeFollowUps`, `pendingCount`) para los bloques 2 y 4. La UI actual no cambia de forma (sigue leyendo `count`).
- **Validación local (31/10/2026):** tras `seed`, `test-communication`, `test-userscript`, `test-instagram-open-chat`, `test-business-history`, `test-commercial`, `test-inbound-email` y `test-inbound-email-reply` PASS. `test-work` FAIL en la línea 137 (anterior a todo lo de este bloque) porque la base descartable acumula datos de corridas previas (el seed no la vacía: 1413 tareas, 352 usuarios) y la vista admin de 100 tareas ya no incluye las del test; una copia temporal sin esa línea pasó entera, incluido el bloque nuevo. `npm run typecheck`, `npx vitest run` (2294) y `npm run build` OK. Suite de navegador no corrida (se ajustaron `business-contact` e `instagram-open-chat` a la espera).

## Spec 100, bloque 5 — «Para retomar» y «Próximas acciones» (4.3, 4.4, D5=A, D6=A) — mergeado a `staging` (#303) — 31/10/2026

- **D5:** «Para retomar» arranca con «Estado de retoma: Todos» y «Hasta» vacío (`src/pages/reactivation.tsx`); el esquema de `GET /_api/pipeline` pasa a `handled` `default('all')` (`src/endpoints/pipeline.ts`), así un pedido sin `handled` se comporta igual que la pantalla. Una gestión recién cerrada con fecha de recontacto futura (que ya tiene su tarea automática) aparece sin tocar filtros; el orden sigue por fecha de recontacto. Los filtros explícitos (`handled=no|yes`, `to`, `from`) siguen igual. No hay «Limpiar filtros» en esa vista.
- **D6:** «Próximas acciones» en Hoy arranca abierta y se puede plegar (`<Disclosure open>` en `TodayList.tsx`); la preferencia no se recuerda.
- Tests: `scripts/test-pipeline.ts` (nuevo caso: cierre tipado con fecha a 30 días aparece sin `handled`; `handled=no` y `to=hoy` lo siguen ocultando; falló antes del cambio), `src/components/TodayList.spec.tsx` (nuevo; abierta sin clic y plegable; falló antes del cambio). E2E ajustados: `work.e2e.ts` y `pending-continuity.e2e.ts` ya no hacen clic para abrir; `reactivation-guidance.e2e.ts` comprueba los valores por defecto y el pedido (`handled=all`, sin `to`/`from`); `pipeline.e2e.ts` ve la gestión recién cerrada con los filtros por defecto, la oculta con «Sin acción creada» y la vuelve a ver con «Acción creada».
- **Validación local (31/10/2026):** sobre base descartable recién sembrada, `test-pipeline`, `test-work` y `test-commercial` PASS (`test-pipeline-migration.mjs` no se corrió en local: usa TCP; lo cubre CI); `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 259 archivos / 2286 tests OK; `npm run build` OK. La suite de navegador no se corrió en local; queda para CI.

## Spec 99 — registro honesto de contactos — cerrada el 31/10/2026

Los cinco bloques están mergeados a `staging` con CI verde (#296, #297, #298, #299, #300); falta promover a `main`, que se hace con el lote completo (specs 99–104) y a pedido del propietario. Abajo, el detalle por bloque.

## Spec 99, bloque 3 — «Registrar respuesta» y «Respondido desde el CRM» — mergeado a `staging` (#300) — 31/10/2026

- **3.4** `ResponseRecordDialog`: el resultado arranca vacío («Elegí qué respondió», deshabilitado); «De quién vino» preselecciona `inbound.contactId` o la única persona activa cuyo teléfono/email coincide (nunca entre varias); «Responde a» lista solo envíos reales (`manual_sent`, `accepted`, `delivery_confirmed`, `replied`, `rejected`) de la gestión elegida sin filtrar por persona (la elegida primero), con canal, destinatario y fecha y hora, y preselecciona `linkedMessageId` o el único envío del mismo canal a esa dirección en las últimas `recentContactHours`; elegir un envío no pisa la persona. «Aclaración (obligatorio)» y motivo de deshabilitado = primer faltante concreto (`responseSaveBlocker`, `src/helpers/responseRecord.ts`). `inbound_register` acepta `leadId`/`contactId`/`linkedMessageId` opcionales: omitido (`undefined`) → el valor de la fila; `null` explícito → lo limpia («El negocio», «No, es una respuesta nueva», «Ninguna»). El cliente manda siempre lo que muestra. Validación: gestión del negocio y no borrada (misma regla de acceso que `response_create`), persona del negocio no borrada, mensaje del negocio, envío real y, con gestión elegida, de esa gestión. Cambiar la gestión limpia el envío elegido si deja de listarse; la preselección se recalcula si las personas o envíos cargan después de abrir, sin pisar lo que eligió el vendedor. `createResponse` ya no exige que el envío vinculado sea de la misma persona (solo del negocio). El user script guarda `contact_id` en un WhatsApp entrante cuando una sola persona activa coincide por teléfono con la regla de identidad `samePhone` (`src/helpers/phoneIdentity.ts`: mismos dígitos, o ambos ≥10 dígitos y mismos últimos 10; 341-4123456 ≠ 351-4123456), la misma que usa el cliente (`sameAddress`).
- **3.5** (D4=A, sin migración): `inboundAwaitingReviewSql`/`inboundRepliedAtSql` en `src/helpers/inboundReview.ts`; Comunicación devuelve `contactId` y `repliedAt`, la Bandeja (`inboxQueries.ts`) y Hoy (`reviewGET`) dejan de contar un recibido con respuesta del CRM aceptada. En el cliente, `awaitingReview` de `communicationTimeline.ts` alimenta `requiresAction` y la etiqueta «Respondido desde el CRM». `status` no cambia y «Registrar respuesta» sigue disponible. `RequiresAction.tsx` no se tocó.
- **Validación local (31/10/2026):** sobre base descartable recién sembrada, `test-communication`, `test-userscript`, `test-inbound-email`, `test-inbound-email-ui`, `test-inbound-email-reply`, `test-email-uncertain`, `test-inbox`, `test-work`, `test-business-history` y `test-commercial` PASS; `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 258 archivos / 2270 tests OK; `npm run build` OK. Tras la revisión (null explícito vs omitido, gestión elegida, identidad de teléfonos, preselección tardía) se repitió todo: los casos nuevos de `test-communication`, `test-userscript` (341/351), `responseRecord.spec.ts`, `phoneIdentity.spec.ts` y del diálogo fallaron antes del arreglo. Dos suites tenían fallas latentes que el volumen nuevo destapó y se corrigieron en el test: `test-inbox` (el negocio fixture caía fuera de las 100 filas de admin; ahora su envío es futuro) y `test-commercial` (comparaba ids de gestión con ids de negocio de `leads_duplicates`). Los tests nuevos del diálogo fallaron antes del cambio; los de integración se escribieron antes pero no se corrieron contra el código viejo. No se corrieron e2e de navegador; se actualizó `communication-resources.e2e.ts` (la lista de «¿Qué respondió?» ahora empieza con «Elegí qué respondió»).
- CI de #300 verde.

## Spec 99, bloque 4 — pendientes y toast (3.6, D3=A) — mergeado a `staging` (#299) — 31/10/2026

- Una sola definición en el servidor: `pendingContactFollowUps` (reemplaza a `pendingContactOutcomes`) devuelve `{unconfirmed, outcomes}`, cada una con `items` (límite 20, más nuevo primero) y `count` aparte. `unconfirmed` = `whatsapp_opened`, `instagram_opened` pasada la espera del eco, `manual_pending`; `outcomes` = `manual_sent`, `manual_no_contact`, `accepted`, `delivery_confirmed`, `replied`, `rejected`. Mismos filtros de dueño, permisos, ventana y exclusiones; los ítems conservan la fuente de confirmación del bloque 1. Sin migración.
- `/_api/work` modo `day` (filtrado por negocio/gestión si vienen en la consulta) y `/_api/communication` devuelven `followUps`; modo `detail` con `accountId` solo si se pide `followUps=1` (opt-in, lo usa únicamente el toast del editor; los demás lectores de `detail` no pagan la consulta). Se quitó `pendingOutcomes` de ambas respuestas. Orden estable: `last_interaction_at DESC, id DESC`.
- Hoy: «Anotá cómo salió» solo con `outcomes` y debajo «Envíos sin confirmar · N» con el mismo botón; nuevo mosaico «Anotá cómo salió · N sin confirmar» con los dos números. Si no hay contactos por anotar, la tarjeta muestra solo «Envíos sin confirmar · N» (sin cabecera «Anotá cómo salió» en 0) y el mosaico omite «· 0 sin confirmar». Comunicación: las entradas «¿Lo enviaste?» contadas salen de `followUps.unconfirmed` (mensaje completo si está cargado, entrada mínima si no o si es un intento manual), con «Se muestran los N más recientes de M» si el total pasa el límite. Además se listan, **sin contar**, las aperturas cargadas que el usuario puede responder (`canConfirmSend`) y el servidor deja afuera (No contactar, gestión cerrada, negocio archivado, antes de la ventana, aperturas no delegadas de otra persona para un admin, Instagram esperando el eco o todavía no listado): «Sí, se envió» queda deshabilitado con su motivo y «No se envió» disponible, como antes. El intento de Instagram propio sigue visible (en espera y después «¿Lo enviaste?») hasta que el servidor lo lista, sin parpadeo ni duplicado. `UnconfirmedMaterialEntry` sigue en el cliente.
- Toast del editor: lee el negocio entero (sin `leadId`); tareas de la gestión y generales (`pendingWork(tasks, leadId, true)`), luego «Quedan N contactos por anotar en este negocio.» (singular con 1) con «Ver en Comunicación», o «No hay otro pendiente en este negocio.». Si la lectura posterior falla, dice «No pudimos revisar los otros pendientes de este negocio.» y no afirma que no queda nada.
- **Validación local (31/10/2026):** sobre base descartable recién sembrada, `test-work`, `test-communication`, `test-userscript`, `test-instagram-open-chat`, `test-business-history`, `test-commercial` y `test-inbound-email` PASS; `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 256 archivos / 2259 tests OK; `npm run build` OK (re-verificado tras la revisión: «¿Lo enviaste?» sin contar, eco de Instagram, toast neutral, `followUps=1`, desempate por id, tarjeta y mosaico). No se corrieron los e2e de navegador (se actualizó `light-activity-log.e2e.ts` a `followUps`).
- CI de #299 verde. La forma final de Hoy y del toast es de la spec 100.

## Spec 99, bloque 2 — hora real del user script — mergeado a `staging` (#298) — 31/10/2026

- Un WhatsApp que el user script ve enviado se guarda con la hora de WhatsApp: `completeUserscriptOpened`, `completeUserscriptManual` y `registerUserscriptSent` reciben `sentAt` (RO-RO) y guardan `last_interaction_at = GREATEST(LEAST(sentAt, now()), created_at del intento)` (sin intento, solo el tope `now()`). `completed_at`/`updated_at` siguen siendo la hora de registro. El journal `contact_completed`/`contact_resolved` agrega `after.sentAt` (la hora efectiva guardada). `activity()` acepta `occurredAt`: la actividad nueva lo usa y la que dejó la apertura sin resultado actualiza `occurred_at` junto con `result`; una actividad con resultado no se toca. Anular el registro automático restaura también el `occurred_at` previo de esa actividad (`previousOccurredAt` en `effects`). Sin migración ni cambios en el user script ni en `matchingPending`; lo histórico conserva la hora de registro.
- **Validación local (31/10/2026):** sobre base descartable recién sembrada, `test-userscript`, `test-communication`, `test-business-history`, `test-work`, `test-commercial`, `test-inbound-email` y `test-instagram-open-chat` PASS; `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 256 archivos / 2246 tests OK; `npm run build` OK. Los tests nuevos de `test-userscript` fallaron antes del cambio. No se corrieron e2e de navegador (ninguno registra envíos del script).
- CI de #298 verde.

## Spec 99, bloque 5 — mergeado a `staging` (#297), 31/10/2026

- «Posponer» usa `max(vencimiento, hoy)` en días argentinos; atajos y selector no adelantan tareas. Una tarea con hora que ya pasó hoy no se puede posponer a hoy (mínimo mañana) y el servidor rechaza `kind:'postpone'` si la nueva hora no queda después de ahora; el cliente recalcula el mínimo al guardar (menú o selector abiertos después de medianoche). El servidor distingue `postpone` de `undo`.
- El resumen toma la decisión de la actividad visible más nueva (`latestDecision`) y muestra el motivo de «No agendar nada»; en la vista del negocio «La gestión ya está cerrada» usa el texto genérico, no «Gestión cerrada». El historial muestra el motivo. El editor avisa sin bloquear (D5) cuando no ve otra tarea pendiente del negocio; la tarea que se completa se excluye en el cliente (ya no se envía `excludeTaskId`, que `/_api/work` ignora en modo `detail`).
- **Validación local (31/10/2026):** sobre base descartable recién sembrada, `scripts/test-work.ts`, `scripts/test-business-history.ts`, `scripts/test-commercial.ts` y `scripts/test-global-history.ts` PASS; `npm run typecheck` OK; `npx vitest run --maxWorkers=4` 254 archivos / 2237 tests OK (specs con fecha fija, sin depender del reloj real); `npm run build` OK. No se corrió el e2e `contextual-work.e2e.ts` ni el resto de suites de integración/navegador.
- CI de #297 verde, incluido el suite de navegador.

## Spec 99, bloque 1 — evidencia de contacto honesta — mergeado a `staging` (#296), 31/10/2026

- Una sola regla de evidencia (`src/helpers/contactEvidence.ts`) para encabezado del negocio, columna «Último contacto» de Negocios y Primeros pasos; abrir un canal, borradores, no enviados, fallidos, cancelados, anulados y entrantes automáticos no cuentan. La fuente de confirmación (manual, script de WhatsApp, eco de Instagram) sale del journal más `external_id` (E1). Sin migración.
- Validación: 10 integraciones sobre base descartable recién sembrada, typecheck, vitest (2220) y build en verde; CI de #296 verde.
- Pendiente: medir con volumen real las búsquedas del journal por entidad (no hay índice `(entity_type, entity_id)`) antes de decidir una migración.


## Smoke de producción con usuario común — completado el 30/10/2026

- Email, WhatsApp, Instagram y material de venta funcionan de punta a punta en producción, después de corregir la configuración (`INTEGRATION_SECRETS_KEY` en base64 de 32 bytes, Callback URL de Meta, token de Instagram bien copiado, redeploy del Worker de email entrante). Detalle en `COOLIFY_DEPLOY.md`.
- **Pendiente:** el smoke con usuario admin.
- Lo que sigue (lote de specs 99 a 104 y datos de prueba) está en `pendientes.md`, sección «Smoke de producción 2026-10-30».

## Specs 94, 96, 97 y 98 — cerradas: contacto en tres clics, Instagram y material de venta en los paneles del script — 30/10/2026

- **Spec 94** (pegar el mensaje en Instagram Web): PR #281, entregada a `staging` a través del #284. **Spec 96** (contactar en tres clics con el script conectado): PR #284. **Spec 97** (panel de Hospeda en el chat de Instagram): PR #285. **Spec 98** (material de venta en los paneles de WhatsApp e Instagram, «Sin gestión» en WhatsApp, «Buscar o crear en el CRM»): PR #286 a `staging`. **Desplegadas a producción el 30/10/2026**: el merge `staging` → `main` (#288, `dfa9b33`) disparó el auto-deploy de Coolify; producción sirve el user script 1.7.0. Ese mismo día entraron #269 (runbook), #287, #289 (CI fijada a ubuntu-24.04) y #290 (back-merge). Sin verificar todavía en producción: variables cargadas, migraciones aplicadas sin error y las pruebas funcionales del propietario.
- **Migraciones nuevas:** 052 (resultado desde la respuesta, spec 96), 053 y 054 (chats de Instagram aprendidos y su nombre visible, spec 97), 055 (spec 98); la 049 (spec 92) y la 051 (spec 95) siguen sin aplicar en producción. **User script 1.7.0**; `USERSCRIPT_MIN_VERSION` se queda en 1.5.0.
- **Validación (30/10):** `npm run typecheck` y `npm test` en verde; las 26 suites de integración de la CI, en verde en local sobre una base desechable recién migrada; suite de navegador en verde en local para la 96 (212 pasaron, 1 salteada que ya estaba salteada antes); CI de los PRs. Se ejecutó solo lo anterior: la prueba en Instagram y WhatsApp reales y en producción no se hizo.
- **Próximo paso:** el propietario verifica variables y migraciones en producción y prueba las specs 96, 97 y 98 (checklist en `pendientes.md`). El deploy ya ocurrió solo: Coolify despliega cada push a `main`.

## Spec 97 — panel de Hospeda en el chat de Instagram — implementada en `feat/instagram-chat-panel-97` (apilada sobre la 96, sin commit) — 29/10/2026

- **Chat directo:** migración `053_instagram_threads.sql` (`crm_instagram_threads`, por cuenta de Hospeda y usuario). «Abrir Instagram» en la computadora abre `/direct/t/<id>/` cuando el chat es conocido (con el marcador si el script ≥ 1.6.0 confirmó el traspaso, que ahora lleva `threadId`); si no, el perfil. El composer usa el `threadId` de `prepare` y `dispatch`.
- **Servidor:** `status` y `context` devuelven `instagramAccount` (`INSTAGRAM_ACCOUNT_USERNAME`); `context?instagram=` busca negocios por usuario; `templates?channel=instagram` y `prepare` con `channel:'instagram'` (gestión o «Sin gestión» con propósito); `POST /_api/userscript/instagram/thread` y `/thread/stale` (permiso de contacto, límite 30/min por token). `outcome` exige `instagram_opened` para Instagram.
- **Script 1.6.0:** prueba del chat por el encabezado (§9.1), cuenta logueada por «Perfil» y la foto, «Expandir» del chat flotante, confirmación del vendedor cuando la prueba no alcanza, aprendizaje del chat y borrado si se contradice. Panel «Hospeda» en todos los chats (shadow DOM, sin campo de token, acciones con `isTrusted`) con el negocio, «Mandar un mensaje» y «Pegar en el chat». Nunca envía. Capas `instagram/` (DOM puro) e `instagramApp/` (cableado con lista cerrada de funciones del API).
- **Correcciones de la revisión (29/10):** la confirmación del vendedor solo ante ambigüedad real (grupo u otra persona = rechazo), señal de grupo solo en el encabezado, búsqueda exacta de `perfil_instagram` sin límite previo, chat guardado que no abre → se borra, la prueba del vendedor no pisa la del encabezado, `prepare` de Instagram exige que la gestión sea del negocio, «care» sin gestión validado en el servidor, cuenta chequeada antes de tocar «Enviar mensaje». Se mantiene la barrera de la spec 96 (decisión del propietario). Integración nueva en `test:userscript` (sin correr localmente).
- **Insignias en la lista de chats (§15, decisión del propietario):** el script guarda el nombre del encabezado del chat probado (migración `054_instagram_thread_display_name.sql`), `GET /_api/userscript/instagram/threads` devuelve los chats aprendidos de negocios visibles con los datos de la insignia de la spec 86, y en `/direct/` el script marca la fila cuyo nombre coincide con un solo chat aprendido (homónimos: ninguno). Solo informa; interruptor en Ajustes. Validación: `npm run typecheck` 0 errores, `npx vitest run --maxWorkers=4` 247 archivos / 2100 tests, `USERSCRIPT_CRM_BASE_URL=http://localhost:5173 npm run build:userscript`; integración nueva en `test:userscript` sin correr localmente.
- **Validación local (29/10, tras la revisión):** `npm run typecheck` (app y userscript, 0 errores), `npx vitest run --maxWorkers=4` (246 archivos, 2077 tests; las specs de Instagram del script 3 veces seguidas, verdes), `npm run build:userscript` (con su verificación). **No se corrieron** `npm run build`, las suites de integración ni las e2e; nada se probó en Instagram real.

## Spec 96 — contactar en tres clics, con el script conectado — implementada en `feat/contact-three-clicks-96` (apilada sobre la 94, sin push ni PR) — 28/10/2026

- **Barra de «Comunicación»:** «WhatsApp», «Instagram» y «Email» en lugar de «Contactar», cada uno apagado con el primer motivo que aplica (`src/helpers/contactChannels.ts`): carga, No contactar, archivado, permiso, dato faltante y, en la computadora, el script.
- **Un solo paso de contacto:** `ContactTemplateDialog` toma gestión o «Sin gestión» (con propósito, `prepare_general`) y muestra arriba las elecciones de `BusinessContactDialog` (canal, «Sobre», propósito); la línea «Para:» con «Cambiar». Se eliminó `GeneralMessageStep`. Llamada, red social y otro canal mantienen su diálogo y su cadena de resultado.
- **Composer:** `prepare`/`prepare_general` guardan el texto y el HTML finales; el composer abre en la vista final, sin casilla, con el botón final que nombra el destino; desde el negocio se cierra con un aviso al abrir el canal (las tareas conservan «Anotar lo que pasó»). «Seguir editando» en Borradores abre el editor.
- **Resultado desde la respuesta (Q1):** migración `052_response_outcome.sql` (`crm_activities.outcome_response_id`); `responseOutcomeService` resuelve el envío pendiente que contesta la respuesta, marcado como automático hasta «Corregir cómo salió».
- **Script 1.5.1:** publica conexión y email del dueño del token en el CRM y acepta el token desde «Conectar este navegador» en `/userscript`; mínimo del servidor 1.5.0. En la computadora, sin el script en la última versión, conectado y con la misma cuenta, **todo el CRM queda bloqueado** (también para admins) salvo «User script», «Ayuda» y cerrar sesión; si el CRM no pudo verificar el token solo avisa. `/userscript` muestra la línea «Conexión».
- **Correcciones de la revisión (28/10):** se mergeó `origin/staging` (trae la migración 051 de la spec 95 y el arreglo del login; la 052 sigue siendo nuestra). Anotar lo que pasó sobre un resultado automático ya no da 409: lo corrige y saca la marca (también al completar la tarea). Una respuesta solo resuelve envíos anteriores a ella (`received_at` del mensaje recibido, o el momento del registro). Corregir la respuesta actualiza el resultado automático que puso (no el corregido por una persona). La actividad creada por una respuesta escribe `contact_logged` en la gestión. Script: «Verificar de nuevo» se limita a un chequeo cada 5 s; el CRM muestra «Verificando el script…» hasta 16 s antes de «No pudimos verificar…». Integración nueva en `test:communication` (sin correr localmente).
- **Validación local (28/10):** `npm run typecheck`, `npm test -- --maxWorkers=4` (234 archivos, 1937 tests tras el merge y las correcciones), `npm run build`, `npm run build:userscript`. **No se corrieron** las suites de integración (`test:communication`, `test:userscript`) ni las e2e (17 reescritas + `contact-three-clicks.e2e.ts` nueva): quedan para CI.

## Spec 94 — pegar el mensaje en Instagram Web con el user script — implementada en `feat/instagram-userscript-94` (sin push ni PR) — 28/10/2026

- **Un solo script (D1):** el «Hospeda CRM» pasa a la 1.4.0 con `@match https://www.instagram.com/*`; `main.ts` elige el módulo por host (`siteFor`). El módulo `userscript/src/instagram/` está aislado: no lee el token ni otros valores de GM (solo la clave del traspaso, vía `HandoffStore`), no hace pedidos y no corre lógica de WhatsApp. Al actualizar, Tampermonkey pide aprobar instagram.com una vez.
- **Traspaso de un solo uso (D6) con el texto (D7), tras dos revisiones de seguridad:** en la computadora, con el script ≥ 1.4.0 en la página, «Abrir Instagram» (después de registrar el intento) y «Copiar y abrir de nuevo» generan un nonce de 128 bits y despachan en `document` un evento con el JSON `{nonce, usuario, vencimiento de 2 min, texto}` (tope 4000 caracteres). El script lo guarda en su clave GM y confirma con `data-hospeda-instagram-ack`; solo con esa confirmación (300 ms) se abre `#hospeda=<nonce>`, si no el perfil sin marcador y pegado manual. La copia al portapapeles y la pestaña en blanco siguen dentro del clic.
- **En Instagram:** actúa solo si coinciden nonce, vencimiento y perfil, y borra ese traspaso (compare-and-delete: dos aperturas seguidas, vale la última). Un marcador bien formado sin traspaso válido muestra «No pude confirmar que lo abrió el CRM…»; uno suelto o mal formado, nada. Siempre toca «Enviar mensaje» del encabezado (re-verifica el perfil antes), escribe solo si la página pasó a `/direct/t/<id>/` y en el cuadro de esa página, vacío; nunca en un chat flotante; aborta si cambia de página; verifica el texto por igualdad. **No lee el portapapeles** (sin pedido de permiso, Firefox igual) y nunca envía.
- **Aislamiento por código** (los `@grant` valen para todos los `@match`): test de aislamiento y chequeo estático ampliado (imports dinámicos, `sendBeacon`, `WebSocket`, `EventSource`, `new Image`, `GM_*`, `unsafeWindow`, storage, portapapeles).
- **CRM:** toast según haya confirmación del script, copia de `/userscript`, artículo de la guía actualizado y `guia-de-uso.md` regenerada.
- **Validación local (28/10):** `npm run typecheck` (app y userscript), `npx vitest run --maxWorkers=4` (217 archivos, 1767 tests), `npm run build`, y al final `USERSCRIPT_CRM_BASE_URL=http://localhost:5173 npm run build:userscript` (el 3001 sirve la 1.4.0 con `@match http://localhost/*`). Playwright descartable contra un servidor propio en el 3024 (página real del CRM, script construido, Instagram simulado con rutas interceptadas; nada salió a instagram.com): traspaso válido → acuse, escribe en `/direct/t/…`, no envía ni hace pedidos y borra el traspaso; mini-chat con otra persona presente → no se usa; `#hospeda` suelto → silencio; nonce desconocido o reusado → aviso neutro, sin clic; sin script en el CRM → sin acuse (el CRM abre el perfil sin marcador, cubierto en unit tests). **No se corrió** `instagram-open-chat.e2e.ts` (escribe la fila `crm_integration_secrets`): queda para CI. La página `/userscript` no se capturó (pide login): su copia la cubre `userscript.spec.tsx`.

## Spec 95 — «Material de venta»: portadas automáticas y pantalla — cerrada: mergeada en `staging` (PR #282, `a2c7c93`) — 28/10/2026

- **Portadas automáticas** generadas en el navegador (imagen reducida, cuadro de video, primera página del PDF con `pdfjs-dist` en un chunk diferido) y subidas por el camino de portadas existente; enlaces y otros formatos muestran una portada dibujada. Acción de admin «Generar portadas faltantes (N)», secuencial y con «Detener».
- **Migración 051:** `cover_mode` (`manual`/`auto`/`none`). Lo manual gana siempre, incluido «Quitar portada». Una portada automática reemplazada vuelve al barrido para borrar su objeto en R2.
- **Pantalla:** filtros en una fila (búsqueda, categorías con el nuevo `MultiSelect`, formato, estado) y «Limpiar filtros»; lista agrupada por categoría; card con «Abrir» y menú «⋯». Para admins, «Todos» muestra solo lo activo y lo archivado está en «Archivados» (`status=archived` en la API).
- **CORS de los buckets R2** (producción y desarrollo): permiten `Range` y exponen `Accept-Ranges`, `Content-Range` y `Content-Length`; aplicado y documentado en `COOLIFY_DEPLOY.md`.
- **Validación:** revisión adversarial independiente (9 hallazgos menores, corregidos). `npm run typecheck`, `npm test` (220 archivos; 1752/1753, el que falló fue un timeout de `BusinessColumnGroupsEditor.spec.tsx` ajeno al cambio, pasó al reintentar), `npm run build`; contra la base local desechable: `test-sales-material` (17 grupos), share, composer y templates; navegador: `material-*.e2e.ts` y `contextual-materials` (12). CI verde en la cabeza del PR.

## Spec 93 — email: entrega, aperturas y clicks — implementada en `feat/email-engagement-93` (apilada sobre la 92, sin PR todavía) — 27/10/2026

- **Webhook de Brevo:** la conciliación (`reconcileEvents`) corre solo con un evento terminal nuevo o con eventos huérfanos; aperturas, clicks, spam, `deferred`, `unsubscribed` y repetidos se guardan y no hacen nada más (antes reescribían la actividad en cada evento y volvían a agregar una restricción levantada). La entrega le gana a un `soft_bounce` anterior o del mismo segundo; un rebote permanente posterior sigue ganando. Solo escribe lo que cambia.
- **API:** `GET /_api/communication` devuelve por mensaje `emailEngagement` (`deliveredAt`, `firstOpenedAt`, `openCount`, `firstProxyOpenedAt`, `proxyOpenCount`, `firstClickedAt`, `clickCount`, `clickedLinks`, `spamAt`, `lastEventAt`) con una sola consulta agregada por `outbox_id` (índice existente `crm_email_events_outbox`; sin migración, la 050 queda libre). Los enlaces salen como texto saneado.
- **Pantalla:** en el ítem de email, «Entregado · dd/mm hh:mm», «Abierto · … · ×N», «Posible apertura automática», «Click en un enlace» (enlaces en el tooltip, como texto) y «Marcado como spam» (aviso). Tooltip y leyenda con la nota de aperturas aproximadas; entrada «Email (Brevo)» en «Cómo leer el chat». La Bandeja no cambia.
- **Docs:** pasos de producción del webhook en `COOLIFY_DEPLOY.md`, nota en `desarrollo-local.md`, decisiones y guía de usuario.
- **Validación local:** `npm run typecheck`, `npx vitest run --maxWorkers=4` (215 archivos, 1693 tests), `npm run build`; contra la base local desechable: `test:email-engagement` (nuevo, en CI), `test:communication`, `test:inbound`. Revisión visual en un servidor propio en el puerto 3023 con eventos falsos.

## Spec 92 — abrir el chat de Instagram desde el CRM — implementada en `feat/instagram-open-chat-92` (apilada sobre la 91, sin PR todavía) — 27/10/2026

- **Canal «Instagram» en «Contactar»:** entre «Email · Brevo» y «Llamada»; siempre usa el usuario de Instagram del negocio (una persona elegida queda solo como contexto). Sin usuario válido la opción se deshabilita con el motivo y «Agregar o editar datos de contacto». Desde la Bandeja, «Responder» de un hilo de Instagram abre «Contactar» con Instagram si el remitente es el usuario del negocio y no hay restricción; si no, abre sin preseleccionar y explica por qué.
- **Composer:** texto plano (sin negrita ni cursiva, sin material de venta), avisos de revisión (sesión de Hospeda en Instagram, conexión inactiva, usuario compartido con otro negocio) y botón «Abrir Instagram»: copia el mensaje (copia sincrónica antes de abrir la pestaña) y abre Instagram en el mismo clic: en la computadora el perfil `https://www.instagram.com/<usuario>/`, donde se toca «Enviar mensaje» (`ig.me` no funciona en Instagram Web); en el celular el chat `ig.me/m/<usuario>` con el botón «Ir al chat». Portapapeles denegado → caja con «Copiar»; popup bloqueado → enlace; «Copiar y abrir de nuevo» no toca el servidor.
- **Estados:** `instagram_opened` (migración `049_instagram_opened.sql`, solo amplía el CHECK de `crm_messages.status`). Burbuja punteada con «Esperando que Instagram confirme el envío…» durante 15 minutos; después pasa a «Requiere acción» y a Hoy con «¿Lo enviaste?», igual que WhatsApp. Las respuestas Sí/No están disponibles desde el principio.
- **Envíos sin confirmar fuera de «Conversación» (decisión del propietario, todos los canales):** un WhatsApp o Instagram abierto y sin confirmar (incluida la espera de 15 minutos) vive solo en «Requiere acción», con el texto preparado, «Sí, se envió» / «No se envió» y, en Instagram, «Copiar y abrir de nuevo»; al confirmarse aparece como enviado. «No se envió» solo se ve con «Mostrar anulados». No cuentan para «Nuevo desde tu última visita». El email incierto no cambia. Validado: typecheck, `vitest --maxWorkers=4` (213 archivos, 1678 tests), build, `test:communication`, Playwright en un servidor propio (`instagram-open-chat`, `communication-resources`, `business-contact`, `commercial-history`).
- **Eco de Instagram:** el webhook busca un intento del mismo usuario abierto entre 24 h antes y 10 min después del eco con texto parecido (Dice ≥ 0,5, la misma regla del userscript); el más nuevo gana y uno abierto gana a uno confirmado a mano. Resuelve el mismo registro (`manual_sent`, `external_id` = mid, texto realmente enviado, «Editado antes de enviar» si cambió), completa la tarea y escribe `contact_resolved` como acción automática (`instagram-webhook`). Uno confirmado a mano solo vincula el mid; «No se envió» nunca se reescribe. Un error en ese paso se aísla en un savepoint: el eco se guarda solo y Meta recibe 200. Si el eco llega antes de «Abrir Instagram» (10 min), el intento lo absorbe, el eco queda anulado y el composer dice «Ya está enviado».
- **Permisos:** todos los caminos de escritura (`prepare`, `prepare_general`, `edit`, `dispatch`, `outcome`) aplican No contactar, restricciones `social`/`all`, archivado, gestión cerrada, estado Nuevo y delegación. El webhook resuelve como sistema aunque el dueño haya perdido acceso o haya No contactar (recibir no es contactar) y nunca marca cliente a un negocio con No contactar.
- **Validación local:** typecheck, `vitest --maxWorkers=4` (213 archivos), build; contra la base local desechable: `db:migrate` (049), `test:instagram` (ahora incluye la prueba de la migración y la nueva `scripts/test-instagram-open-chat.ts`), `test:communication`, `test:communication-reads`, `test:inbox`, `test:inbound`. Playwright local contra un servidor propio en 3022: `instagram-open-chat.e2e.ts` (nuevo) más `business-contact`, `communication-resources`, `inbox` y `mantine-contact`. CI define valores falsos de Instagram para el servidor y el paso de browser.

## Spec 91 — segunda pasada de «Comunicación» — implementada en `feat/communication-polish-91` (sin PR todavía) — 27/10/2026

- **Conversación:** burbuja única con la meta afuera (canal, quién, hora); el chip de gestión solo aparece cuando hay una; las acciones secundarias («Ver diseño del email», «Corregir…», «Anular registro») van en un menú «⋯» por ítem; llamadas y respuestas sin mensaje son líneas finas con su nota; textos largos recortados (email ~6 líneas, resto ~12) con «Ver más»/«Ver menos».
- **Filtros:** chips de canal más un selector de gestión (solo con dos valores o más, combinable); «Mostrar anulados» es un interruptor aparte (admin).
- **Barra de acciones:** una sola línea: «Contactar», «Registrar ▾» («Llamada u otro contacto», «Respuesta sin mensaje») y «Enviar material».
- **Navegación:** la conversación es una ventana de chat (marco con encabezado y pie fijos, cuerpo con scroll propio y alto máximo según la pantalla). El cuerpo abre en el último ítem sin mover la página; «Ir al último» fijo dentro del cuerpo; «Ver anteriores» conserva la posición.
- **Requiere acción:** resumen («N mensajes por revisar · N envíos sin confirmar · N contactos sin resultado»); cada mensaje por revisar es un botón que lleva y resalta el ítem (limpia los filtros que lo ocultan); las acciones de revisión viven solo en la burbuja; «¿Lo enviaste?» queda en las dos copias y un clic bloquea ambas.
- **Preparar respuesta:** (distinto del «Responder» por SMTP de cada email) abre «Contactar» con el canal y la persona del último mensaje recibido (email o WhatsApp). El canal propio del negocio solo se preselecciona si el composer usaría exactamente ese dato; si no, abre con el canal y pide elegir. Respeta restricciones de todos los canales. Deshabilitado con No contactar; no aparece en solo lectura.
- **Revisión independiente:** la línea «Nuevo» no se repite al volver a la pestaña (solo cuenta un `lastSeenAt` traído después de montar y el marcado actualiza la caché); los anulados no cuentan como nuevos; arrastrar la barra de desplazamiento cuenta como desplazamiento del usuario; `seen` rechaza por `Content-Length`; burbujas enviadas con tinte azul y línea de respuesta sin hueco.
- **Nuevo desde tu última visita:** migración `048_communication_reads.sql` (`crm_communication_reads`, por usuario y negocio, cascada al borrar usuario o negocio). `GET /_api/communication` devuelve `lastSeenAt`; `POST /_api/communication/seen` exige el mismo acceso de lectura que el GET, guarda `GREATEST(anterior, LEAST(seenAt, now()))` y no escribe journal ni historial. Solo en la vista del negocio; ignora lo que escribió el propio usuario.
- **Validación local:** `npm run typecheck`, `npm test` (205 archivos, 1596 tests), `npm run build`; integración contra la base local desechable: `db:migrate`, `test:communication`, `test:inbox`, `test:inbound`, `scripts/test-business-history.ts`, `test:communication-reads` (nuevo, también en CI). Playwright no se corrió localmente; los e2e afectados se actualizaron.

## Spec 90 — comunicación en la ficha del negocio — cerrada: mergeada en `staging` (PR #268, `a5fc50a`) — 27/10/2026

- **Pestaña «Comunicación»:** título con «Abrir en la Bandeja», barra de acciones («Contactar», «Registrar llamada u otro contacto», «Registrar respuesta sin mensaje»), aviso de restricción activa, «Requiere acción · N», una «Conversación» cronológica (separadores por día, burbujas con texto, chip de gestión, estados honestos, llamadas y respuestas sin mensaje como eventos, chips por canal, últimos 30 + «Ver anteriores», «Anulados» solo admin) y «Borradores · N» con «Seguir editando». Se quitaron las listas duplicadas y «Respuestas registradas».
- **Restricciones técnicas:** en la ficha del negocio se editan solo en «Preferencias y restricciones de contacto» (columna izquierda). La vista de gestión las mantiene en su pestaña.
- **Historial:** títulos reales para `inbound_*`, «Instagram»/«Red social»/«Llamada» como canal, llamada con ícono de teléfono y una sola entrada por eco de Instagram.
- **Etiquetas:** Instagram con un solo nombre (también en la Bandeja), «(sin asunto)» solo en email, «No es una respuesta» también en la Bandeja.
- **API (solo lectura):** `responses[].resolvedTaskTitles` (sin tareas borradas) y `responses[].hasInbound`, `inbound[].channelDetail` en `GET /_api/communication`; `isInstagram` en los eventos del historial y en las filas de la Bandeja (hilo y búsqueda). Sin migraciones ni cambios de permisos.
- **Revisión:** filas enviadas sin confirmar, no hechas o con fallo con nombre neutro y estilo punteado; la sesión de llamada sobrevive al cerrar el diálogo (misma clave al reintentar) y el diálogo no se cierra mientras guarda; «sin mensaje» solo sin mensaje vinculado; aviso «Mostrando lo más reciente» con listas llenas; una sola regla Instagram/Red social (`instagramChannel.ts`); «Último contacto» y Historial con títulos honestos («WhatsApp a Julia», «Email a … · «asunto»»); eco de Instagram igual en Historial; «Ver diseño del email» en el email enviado.
- **Móvil:** la columna del negocio va primero, con «Personas» y «Datos del negocio» plegados cuando el contenedor mide 900 px o menos (se decide al montar y no pisa lo que abre el usuario), para no empujar la pestaña debajo de listas largas.
- **Validación:**
  - typecheck, vitest (193 archivos, 1.382 pruebas tras traer `staging`) y build;
  - en la base local: `test:communication`, `test:inbox`, `test:commercial` (incluye `test-business-history`), `test:instagram`, `test:inbound` y `test:business-state`;
  - una revisión con ojos nuevos, sin bloqueantes y con todos los hallazgos corregidos: consulta perezosa de restricciones, nombre neutro para envíos no confirmados, clave de llamada que sobrevive al diálogo, «sin mensaje» exacto, una sola regla Instagram/Red social y filtros por negocio en el historial;
  - el CI completo en verde sobre `25beca6`.
- **En el camino:** el negocio de prueba del historial se renombró a «Zz Channels …», porque desplazaba «Negocio E2E» de la primera página y rompía `commercial.e2e` en el CI.
- **Seguimientos posibles:** en la Bandeja, las filas y filtros que agregan varios mensajes dicen «Instagram / Red social» cuando están mezclados.
- Sin desplegar.

## Spec 89 «Material de venta» — cerrada: F4 (modelos y user script) mergeada en `staging` (PR #272, `a367069`) — 27/10/2026

- Las cuatro fases están en `staging`: F1 #265, F2 #267, F3 #271 y F4 #272, cada una con CI verde sobre su cabeza. F4 sin migración nueva. En el CI de F4, los e2e cuyo script inicial escribe `localStorage` pasaron a tolerar el iframe aislado de la vista previa del email.
- Modelos: «Insertar material de venta» en el editor de modelos de WhatsApp y email (opcional, mismo selector que el composer), guardado como `{{material:<uuid>}}` y mostrado como chip con el título (nodo atómico de TipTap en los dos canales). En email, seleccionar el chip y «Adjuntar el archivo» guarda `{{material:<uuid>:attach}}`. Al guardar o restaurar una versión, el servidor rechaza materiales inexistentes o internos, referencias en el asunto y en canales que no son WhatsApp ni email; un archivado se guarda y el modelo muestra «Material no disponible» y «Este modelo incluye “X”, que ya no está disponible. No se va a enviar». `settings` manda `materialRefs` por modelo y las vistas previas muestran «[Material: Título]», nunca el uuid.
- `prepare` y `prepare_general` resuelven cada referencia con `insertSalesMaterialShare` (el mismo camino que `material_add`, después de los controles de permiso y No contactar): un enlace nuevo por mensaje, `template_materials_resolved` en el journal y `materialWarnings` para lo que queda afuera (archivado, interno, borrado) o va solo como enlace (`:attach` que Brevo o el límite no permiten). El composer muestra esos avisos. `dispatch` rechaza (409) una referencia `{{material:…}}` escrita a mano.
- User script 1.3.0: `GET /_api/userscript/materials` y `POST /_api/userscript/material_add` (Bearer `hcu_…`, control 426, solo WhatsApp), `materialWarnings` en `prepare`, y «Agregar material» en «Mandar un mensaje». `GET /_api/userscript/templates` muestra las referencias como «[Material: Título]» en la vista del modelo.
- Correcciones tras la revisión con contexto nuevo: los títulos de material se escapan en las vistas previas HTML (`labelMaterialReferences({html})`) y el iframe de la vista previa del email va con `sandbox=""`; `prepare` resuelve solo el borrador que acaba de insertar (no uno reutilizado ni la repetición de un id); `edit` y las acciones de material rechazan `{{material:…}}` con el mismo mensaje que `dispatch`, que también revisa `html_body` y `text_body`; el material se bloquea `FOR SHARE` al resolver y un cambio que ve el alta del enlace pasa a `materialWarnings` en vez de cortar el `prepare`; los valores de variables (nombres) no pueden inyectar `{{material:`; una referencia dentro de un atributo (`href`) se rechaza al guardar; `GET /_api/userscript/materials` acepta `search` (el panel busca en el servidor con espera y «Buscando…», y vuelve a pedir la lista cada vez que se abre) y no devuelve categorías inactivas. El negocio del e2e `material-composer` pasa a «Zz Material e2e …».

## Spec 89 «Material de venta» — F3 (composer y email) mergeada en `staging` (PR #271, `e6a755c`) — 27/10/2026

- F1 (#265) y F2 (#267) mergeados a `staging`. F3 mergeada (#271): acciones `material_add`, `material_remove`, `material_attach` y `material_retry_without_attachments` en `/_api/communication` (permiso y No contactar en cada escritura, como `prepare`), un enlace `/m/<token>` por material y mensaje, revocación al cancelar o descartar el borrador, validación en `dispatch` (409 si el material dejó de estar disponible, «Quitado del texto» si el vendedor borró el enlace, `sent_version` y `materials` en el journal), adjunto en Brevo con `attachment.url` firmado por 1 h y `attached_version` al aceptar, «Reintentar sin adjuntos», `POST /_api/sales_materials/share_revoke` y `materials[]` por mensaje en `GET /_api/communication`.
- UI: «Agregar material de venta» en el composer (búsqueda, varias categorías, miniatura, solo entregables activos), lista con «Quitar» y «Adjuntar el archivo» con motivo, registro en «Comunicación» con «Revocar enlace» y registro técnico de acceso, y «Enviar material» en la ficha que abre «Contactar» con el material agregado. Sin migración nueva.
- Correcciones tras la revisión con contexto nuevo: `dispatch` busca todo `/m/<token>` del texto sin filtrar por mensaje (409 si es desconocido, revocado o de otro mensaje o negocio) y bloquea el material con `FOR SHARE`; «Reintentar sin adjuntos» quita del texto copiado los enlaces revocados (pide revisar de nuevo) y conserva `task_id`, `delegated_task_id` y dueño; adjuntos solo con las extensiones de Brevo (`BREVO_ATTACHMENT_EXTENSIONS`) y con nombre; revocar y quitar un enlace siguen permitidos bajo No contactar para el autor y los responsables del negocio o la gestión; el error de Brevo se guarda sin firmas `X-Amz-*`; `PUBLIC_APP_URL` faltante en producción corta el envío (503); «Quitar» conserva el resto del texto de la línea o el párrafo; el registro no dice «Versión enviada» si el mensaje no confirma el envío.
- Validación local en la base descartable: typecheck, vitest en serie, build, `test:sales-material`, `test:sales-material-share`, `test:sales-material-composer` (nuevo, en CI), `test-communication.ts`, `test-email-uncertain.ts`, `test-userscript.ts` y los e2e `material-composer`, `material-share`, `commercial` y `business-contact`.

## Spec 89 «Material de venta» — F1 (#265) y F2 (#267) mergeadas en `staging` — 26 y 27/10/2026

- Spec aprobada y mergeada (#263). F1 en `feat/sales-material-f1`: R2 con subida directa firmada (`aws4fetch`), migración `046_sales_material.sql` (materiales, versiones, categorías, subidas pendientes y registros de envío), página `/sales-material` para todos con acciones de admin, categorías en Configuración, barrido de subidas abandonadas y retiro de la biblioteca vieja (los adjuntos de negocio siguen igual).
- Validación: typecheck, vitest en serie, build, `test:sales-material` (16 grupos), `test-work`, `test-permissions`, `test-search`, `test-communication` y los e2e afectados sobre base descartable. Revisión con contexto nuevo y correcciones (timeouts de R2, barrido fuera de transacción, conflicto 409 recuperable).
- Para producción: crear el bucket R2, su CORS y las variables en Coolify (`docs/COOLIFY_DEPLOY.md`), y borrar a mano las subidas de prueba de la biblioteca vieja antes del deploy. Siguen F2 (página pública `/m/<token>`), F3 (composer y email) y F4 (modelos y user script).

## Spec 87 — reglas comerciales — PR #262 a `staging` (26/10/2026)

- Cerrar como Cliente exige acuerdo y persona aceptante (3 caracteres útiles); editar ese acuerdo no permite vaciar los dos datos. Se marca la evidencia nueva con `markedClient` en el evento `closing_checklist`, sin inferir decisiones para eventos antiguos.
- Registrar respuesta permite seleccionar tareas pendientes de la gestión; solo las seleccionadas se completan y se vinculan a la respuesta en la misma transacción. La repetición idempotente no vuelve a completar tareas.
- El asignado a una tarea pendiente puede preparar, editar y enviar email/WhatsApp desde «Contactar» de esa tarea. Se valida de nuevo en cada escritura y envío; el historial identifica al delegado y al responsable.
- Migración `044_delegated_messages.sql`: `delegated_task_id bigint` (tipo real de `crm_tasks.id`) y su índice. Pagos no se registran.
- Guía en pantalla y Markdown actualizados. Suites de integración extendidas en `test-pipeline.ts` y `test-communication.ts`.
- Verificación local: `npm run typecheck`, `npm test -- --maxWorkers=2` (175 archivos, 1.246 pruebas) y `npm run build` pasaron. El reporte indica comandos y límites. Las suites de integración se ampliaron, pero no se ejecutaron por instrucción.
## Spec 87 — reglas comerciales — cerrada: mergeada en `staging` (PR #262, `921b76c`) — 26/10/2026

- **Ganar como Cliente:** exige «Qué se acordó» y «Persona que aceptó», con 3 caracteres útiles. El acuerdo no se puede vaciar después, porque `markedClient` se arrastra en cada guardado.
- **Registrar respuesta:** lista las tareas pendientes de la gestión y del negocio sin gestión. Solo se completan las que tilda el vendedor, que tiene que ser el asignado o un admin.
  - El vínculo queda en la actividad (`taskId`) y en el journal `response_task_resolved`, no en `communication_response_id`, que es única y la usa el recordatorio (decisión del propietario).
  - Se pueden resolver varias tareas y además crear el recordatorio.
- **Mensajes por delegación:** el asignado de una tarea pendiente prepara y envía desde esa tarea, con los controles de siempre, y se vuelve a validar al despachar. Usa `crm_messages.delegated_task_id` (migración `044`). El historial muestra «por delegación de». Los admins conservan el acceso.
- **Pagos:** no se registran.
- **Validación:**
  - en la base local: `test-communication` y `test-pipeline` dos veces seguidas; `test-permissions`, `test-work`, `test-commercial`, `test-usability`, `test-inbox` y `test-business-state`;
  - el CI completo, con la suite de navegador, en verde sobre `a0a4692`;
  - una revisión con ojos nuevos, con todos los hallazgos corregidos.
- **En el camino:**
  - los fixtures nuevos de negocios se nombran «Zz …», para no desplazar «Negocio E2E» de la primera página;
  - `pinned-views` mide los controles cuando el panel ya dejó de moverse.
- Sin desplegar.
## Ajustes de la revisión del propietario sobre staging — 26/10/2026

- Mergeados a `staging`, sin deploy: Bandeja como chat, letra más chica y «Volver a los resultados» con la búsqueda en la URL (#255, `8922d65`); rediseño de la página del user script (#254, `85c5e5b`); tablas de Gestiones y Negocios igualadas, con acciones siempre visibles como íconos (#258, `e887ffd`); menú de usuario en la barra superior con el user script adentro, «En vivo» informativo y siempre activo, títulos de grupo en negrita y paneles laterales que entran deslizando en escritorio (#259, `4d75254`).
- Esta rama (`ux/page-headers-help`): encabezado compartido (`PageHeader`: eyebrow azul, título y descripción) en todas las páginas, mismo encabezado en las tres vistas de Hoy y `HelpLink` («?» → artículo de la guía) en páginas y secciones. Se quitó el botón de ayuda de la barra superior y sus popovers (`usePageHelp`, `TodayHelp`).
- Bugs encontrados en el camino: el `transform` de la transición de Mantine desanclaba el pie fijo de los paneles laterales; una recarga en vivo durante un arrastre en «Elegir vistas de la barra» descartaba el orden (ahora el borrador se marca al empezar a arrastrar).
- Los e2e corren con `reducedMotion: 'reduce'`. Validación por PR: typecheck, `vitest --maxWorkers=1` (la corrida paralela da timeouts con carga), build, revisión con contexto nuevo y CI verde sobre el commit exacto.
- Próximo paso: revisión del propietario en `staging`.

## Orden original de columnas en Gestiones — 26/10/2026

- «Columnas» de Gestiones suma «Orden original»: vuelve las columnas visibles al orden de fábrica sin mostrar ni ocultar ninguna (desde #247, «Mostrar todas» ya no reordena). Rama `ux/column-default-order`. Validación: `npm run typecheck`, `npm test` (170 archivos, 1222 pruebas), `npm run build`, e2e `column-order.e2e.ts` 2/2.

## Bandeja de conversaciones — mergeada (#249, `53b14a0`) — 26/10/2026

- Mergeada a `staging`, sin deploy. CI verde sobre `4b9b02b`. Validación final sobre base nueva: `test:inbox`, `test-communication.ts`, `test:inbound`, `test:permissions`; e2e focalizados 27/27 (1 omitido) y suite completa 201 OK, 1 omitido y solo la falla local conocida de `commercial.e2e.ts` («CRM template»). Al desplegar, la migración `043` construye índices trigram sobre `crm_messages` y `crm_inbound_messages`: hacerlo en un momento tranquilo.

- API (`/_api/inbox/*`) y página `/inbox` (B1) commiteadas en `ux/inbox-v1`; B2 implementada en la misma rama, sin commit, PR, merge ni deploy.
- B2: acciones de mensaje recibido compartidas con «Comunicación» (`InboundMessageActions` + `ResponseRecordDialog`), «Nuevo mensaje» con el «Contactar» de siempre y la gestión preseleccionada, búsqueda con debounce de 300 ms, mínimo 3 letras, filtros, «Cargar más», resaltado con `<mark>` (acentos no, ñ sí) y apertura del resultado en su mensaje. Guía actualizada.
- Validación local: `npm run typecheck`, `npm test` (162 archivos, 1166 pruebas), `npm run build`, `npm run test:inbox`; e2e `inbox.e2e.ts` 3/3 (el escenario de vendedor se omite: el seed no tiene vendedor) y suite e2e completa 201 pasan, 1 omitida, 1 falla (`commercial.e2e.ts`, solo local, por datos que quedaron en la base local).
- Integrado `origin/staging` (spec 85, registro automático) por merge: nuestra migración pasó a `043_inbox_indexes.sql`; `voided` queda fuera de la Bandeja salvo «Anulados» de admin en el hilo; «Automático» y «Anular registro» también en la Bandeja.
- Correcciones de revisión: «Cargar más» e hilo sobre consultas infinitas, intento de respuesta que sobrevive al cambio de conversación, etapa del teléfono desde la URL, nombre del negocio en `inbox_threads`, filtros de búsqueda persistentes y mínimo por caracteres visibles, acciones desde las filas del hilo, diálogo de respuesta que se reinicia al abrir.
- Validación tras la integración: `npm run typecheck`, `npm test` (170 archivos, 1221 pruebas), `npm run build`. Falta `test:inbox` y e2e sobre una base nueva (la local tiene la vieja `042_inbox_indexes` aplicada).
- Próximo paso: revisión del propietario en `staging` y su «terminamos» para pasar a `main`.

## Vistas fijadas y orden de columnas — 25/10/2026

- PR #245 de vistas fijadas por usuario mergeado a `staging` como `c7cd1d7`; no desplegado. Validación: pruebas unitarias, `test:view-pins` y e2e 195/197. Fallos conocidos: `commercial.e2e.ts` solo local y `contextual-materials` a 390 px con inestabilidad conocida.
- Orden de columnas por arrastre para Negocios y Gestiones: implementado en `ux/column-order-v1`. Validación local: tests unitarios/componentes, `npm run typecheck`, `npm test` (157 archivos, 1105 pruebas) y `npm run build`; e2e `column-order.e2e.ts` 4/4 y `business-cards.e2e.ts` en verde; suite e2e completa 197/199 (`commercial.e2e.ts` solo local y `seller-flow` con un timeout de carga que pasa 3/3 aislado). PR #247.

## Spec 86 — insignias del CRM en la lista de chats de WhatsApp — cerrada: mergeada en `staging` (PR #251, `e21cfb2`) — 26/10/2026

`docs/crm-roadmap/86-userscript-chat-badges.md`.
- **Qué se ve:** cada chat individual de la lista muestra una insignia compacta junto a la hora. Muestra el código del negocio (azul normal, rojo No contactar), «2 negocios» (ámbar) o «Sin CRM». Al costado se abre un detalle con estado, responsable, gestión abierta, último WhatsApp y «Abrir en el CRM».
- **Dónde se dibuja:** en una capa propia del script, sin tocar las etiquetas ni el alto de las filas de WhatsApp.
- **Servidor:** `POST /_api/userscript/badges` es de solo lectura. Procesa hasta 50 chats por pedido, con 30 pedidos por minuto por token. Empareja igual que `context` y aplica las mismas reglas de lectura; si el negocio existe pero no se puede leer, devuelve `hidden`, sin datos. «Último WhatsApp» cuenta solo envíos reales y recibidos, nunca un WhatsApp abierto sin enviar.
- **Teléfono:** el script lo lee del modelo de chat de React de cada fila. Lo verificó un diagnóstico en WhatsApp real, incluso en contactos guardados `@lid`.
- **Validación local:** `npm run typecheck`, tests del script, del servidor y de la guía. `scripts/test-userscript.ts` pasó contra la base local, con cada tipo de insignia, `hidden`, el caso de dos chats en un pedido, códigos con ceros, el límite de 50 y el token revocado.
- **Prueba en WhatsApp real:** OK (propietario, 26/10/2026, versión local 1.2.21).
- CI verde en el head `59f272f`. Una revisión de seguridad posterior llevó a la regla del negocio no visible (`decisiones.md`, 26/10/2026). No está desplegado.

## Spec 85 — registro automático desde el user script, con anulación — cerrada: mergeada en `staging` (PR #248) — 26/10/2026

`docs/crm-roadmap/85-userscript-auto-register.md` (fase F5 de la spec 83).
- **Cuándo registra solo:** el script registra sin clic los mensajes nuevos del chat abierto cuando hay un único negocio emparejado, que no esté en Nuevo ni tenga No contactar. No exige gestión abierta. Toma solo mensajes posteriores a la activación y de las últimas 24 horas; los enviados, recién con la tilde de enviado.
- **Interruptores:** uno global de admin en Ajustes, apagado por defecto, y uno por vendedor, en el panel y en `/userscript`.
- **Efectos y anulación:** cada registro automático guarda sus efectos en `crm_auto_registrations` (migración `042`). Se puede anular con motivo desde el panel («Registrados solos» → «Deshacer») o desde la ficha («Automático» → «Anular registro»). Anular devuelve cada efecto que no cambió después: el intento vuelve a «WhatsApp abierto», se reabre la tarea y se borra la actividad. Además libera el id de WhatsApp y el automático no vuelve a registrarlo.
- **Estado `voided`:** queda oculto como `cancelled`. Admin lo ve con «Anulados».

Validación local:
- `npm run typecheck`, tests del script, del helper y de la guía.
- `scripts/test-userscript.ts` contra la base local con la `042` aplicada: registro automático, interruptores, Nuevo, cada caso de anulación, permisos y mensaje reasignado a otro negocio.
- También pasaron `test-work`, `test-communication-locks`, `test-commercial`, `test-inbound-email` y `test-business-history`.
- `test-communication` no se pudo volver a correr sobre la base local (crea plantillas con nombres fijos). Queda para CI.
- CI verde en el head `e32771b`; mergeada como `e65a5ee`. La revisión fresca encontró y se corrigieron la anulación desde el CRM (mandaba un id aleatorio) y la lista «Registrados solos» (columna ambigua), entre otros.
- Prueba manual en WhatsApp real del registro automático: OK (propietario, 26/10/2026, versión local 1.2.17).
- Para producción hay que aplicar las migraciones `041` y `042` y publicar una versión nueva del script. No está desplegado.

## Spec 84 — modelos del CRM desde WhatsApp Web — mergeado (#246, `343d024`) — 25/10/2026

«Mandar un mensaje» en el panel del user script (`docs/crm-roadmap/84-userscript-templates.md`): elegir un modelo compatible con la gestión abierta, vista previa con los datos del CRM y «Pegar en el chat» sin enviar (o «Copiar»). Rutas `GET /_api/userscript/templates` y `POST /_api/userscript/{prepare,dispatch,outcome}` sobre `mutateCommunication`, con los mismos permisos y restricciones que «Contactar»; pegar deja el intento en «WhatsApp abierto · envío no confirmado» y «No lo voy a enviar» lo cierra.

- Pegar conserva los saltos de línea y reemplaza el texto de la caja: el modelo pegado por el script sin preguntar, otro texto solo con confirmación. Cada reemplazo cierra el intento anterior.
- Popover con la plantilla cruda al pasar el mouse por un modelo.
- Registrar un enviado completa un intento abierto solo si el texto se parece al preparado; un mensaje escrito a mano queda como envío suelto (afecta también a «Contactar»).

Probado en local contra WhatsApp real por el propietario (versiones 1.2.11 a 1.2.15). Validación: `npm run typecheck`, `npx vitest run userscript src/server/routes.spec.ts` (84), `scripts/test-userscript.ts`, `scripts/test-work.ts` y `scripts/test-business-history.ts` contra la base local descartable.

## User script de WhatsApp 1.2.0, revisión y panel nuevo — mergeado (#244, `05943cf`) — 25/10/2026

Probado de punta a punta en local contra WhatsApp Business real (Chrome + Tampermonkey): 4 recibidos en `crm_inbound_messages` (`pending_review`, por teléfono, horas correctas) y 4 enviados en `crm_messages` (`manual_sent` con id real de WhatsApp).

- **Lectura del DOM actual de WhatsApp**: `data-id` sin prefijo, título por `conversation-info-header-chat-title`, dirección por `tail-in`/`tail-out` o el lado del mensaje, texto en `selectable-text`. Los chats sin código ni teléfono visible (`@lid`) toman el teléfono del estado interno de WhatsApp (`unsafeWindow`, fiber de React), y si no lo encuentran no adivinan. Fixtures nuevos con la estructura real.
- **Instalar desde el CRM**: «Instalar user script» en `/userscript`. La página detecta el script en este navegador («Instalado», «Desactualizado» o «No detectado») porque el script corre también en el origen del CRM y solo marca `<html>` con su versión.
- **Panel nuevo** (mockup aprobado): botón con el logo en la barra izquierda de WhatsApp (capa propia superpuesta; aparece directo ahí y la sigue si se mueve; flotante si la barra no aparece en 15 s), panel con negocio, estado, gestiones, avisos de No contactar y de estado Nuevo, vista previa con selección y resumen. Token, versión, tema y diagnóstico en «Ajustes», sin depender de un chat abierto (`GET /_api/userscript/status`). Tema automático según WhatsApp, o claro/oscuro forzado. Variables CSS propias (`--hc-*`) porque las de WhatsApp pisaban el color del botón principal.
- **Actualizaciones:** el script consulta la versión publicada al cargar, cada 30 minutos y al volver a la pestaña (máximo cada 2 minutos), y avisa con una tarjeta propia («Actualizar» / «Más tarde» por 24 h y por versión). Una versión por debajo del mínimo (426) no se puede posponer más allá de la página. Versión mínima: 1.2.0.
- **Versión por token:** migración `041_userscript_token_version.sql` (`last_version`). La lista de tokens muestra la versión que usó cada uno y marca los desactualizados.
- Ayuda actualizada (instalación en Chrome/Edge y Firefox, nuevo flujo del token y de las actualizaciones).

Validación local: `npm run typecheck`, `npm test`, `npm run build`, `scripts/test-userscript.ts` contra la base local descartable con la 041 aplicada. Firefox: pasos documentados, no probado en un Firefox real.

## Rediseño visual v1, Fase 7 mergeada a `staging` (#242, `2975cba`; sin desplegar) — crear y editar en paneles — 25/10/2026

Solo visual: sin cambios de campos, validaciones, endpoints ni permisos. Mockup aprobado el 25/10/2026.

- Nuevo negocio, Datos del negocio, Persona de contacto, Iniciar gestión, Agendar tarea, Cambiar fecha o datos, Anotar lo que pasó y Editar actividad se abren como panel lateral derecho (560 px, pantalla completa en el celular), con el título y el pie de acciones fijos.
- Las confirmaciones cortas (Archivar, Enviar a Papelera, Quitar persona, Ya no hace falta, Borrar) y el editor amplio de gestión siguen siendo ventanas centradas.
- Es una variante (`side`) del mismo `DialogContent`: mismo rol de diálogo, foco atrapado, Escape y protección de cambios sin guardar.
- En escritorio la barra de acciones queda fija en el borde inferior del panel aunque el formulario sea corto (ajuste posterior). En el celular sigue debajo del contenido y fija al desplazar, para acompañar al teclado.

## Rediseño visual v1, Fase 4 mergeada a `staging` (#241, `b56f177`; sin desplegar) — tablero de Gestiones — 25/10/2026

Solo visual: sin endpoints ni pedidos nuevos, sin cambios de permisos. Mockup aprobado el 25/10/2026 (con acordeón en el celular a pedido del propietario).

- Columnas con color propio por etapa (las abiertas por su orden: gris, celeste, violeta, ámbar, rosa, azul; ganada verde y perdida roja), fondo teñido, banda superior y contador. Cada columna se colapsa a una tira y el estado se recuerda en el navegador.
- Tarjetas: nombre de la gestión (abre la gestión), negocio, vertical, días en la etapa, próximo paso con color, avisos de seguimiento y prioridad, responsable y «Cambiar etapa» con los mismos permisos.
- Tocar una tarjeta abre «Vista previa de la gestión» (a la derecha; abajo en el celular) con los pasos de la etapa y los datos clave, «Cambiar etapa» y «Abrir gestión». Sigue a la fila actualizada y se cierra si la gestión deja la lista.
- El tablero ya no tiene selector propio de «Tipo de gestión»: lo toma del filtro rápido cuando hay un solo tipo elegido. Ajuste posterior: sin un único tipo, «Ver etapas del equipo» pide elegir uno (botones con la cantidad de cada tipo que aplican el filtro rápido) en lugar de mezclar las etapas de todos los tipos.
- En el celular (hasta 700 px) el tablero es un acordeón por etapa; arrancan desplegadas las etapas abiertas con gestiones.

## Ajustes de Gestiones y Hoy pedidos por el propietario — mergeados a `staging` (#240, `ee7c006`; sin desplegar) — 25/10/2026

Tres cambios chicos decididos el 25/10/2026 (fuera de la v1 solo visual, aprobados aparte):

- Gestiones tiene el filtro rápido «Tipo de gestión» (y el mismo campo en «Filtrar»). El servidor acepta `managementType` como campo del filtro avanzado solo en Gestiones; en Negocios responde 400.
- «Vencidas» y «Hoy» del filtro «Próximo paso» muestran solo gestiones abiertas, como el resumen. La restricción se deriva del filtro: dura lo que dura «Vencidas» u «Hoy» y no pisa una clasificación elegida por un indicador o una vista guardada; el desplegable lo explica.
- El mini calendario de Hoy marca todas las tareas pendientes del mes mostrado, con los mismos filtros de trabajo, mediante el modo nuevo de solo lectura `GET /_api/work?mode=month` (la grilla visible, hasta 42 días, mismo alcance que la lista; avisa si el tope de 3000 tareas la corta).

## Rediseño visual v1, Fase 5 mergeada a `staging` (#239, `eecd391`; sin desplegar) — Hoy — 25/10/2026

Solo visual: sin endpoints ni pedidos nuevos, sin cambios de permisos ni de No contactar. Mockup aprobado el 25/10/2026.

- Indicadores arriba: Vencidas, Para hoy, Respuestas nuevas, Gestiones sin tarea agendada y el avance «Hoy: N de M hechas» (o «¡Terminaste por hoy!»). Tocar uno lleva a su sección; quedan deshabilitados cuando la sección no aparece y «Respuestas nuevas» muestra «–» mientras carga o si falló.
- Dos columnas desde 1100 px: a la izquierda Anotá cómo salió, Vencidas, Para hoy, Próximas acciones (agrupadas por día) y Gestiones sin tarea agendada; a la derecha Respuestas nuevas, mini calendario y Primeros pasos. Más angosto, una columna intercalada.
- Filtros de trabajo siempre visibles (Responsable solo admin, Localidad, Rubro; Mes y vista en Calendario). La ayuda «Cómo usar esta lista» pasó al «?» («Ayuda sobre Hoy»).
- Filas de tarea con ícono por tipo (también en la ficha); los botones bajan debajo del texto cuando la columna es angosta.
- Mini calendario: al mergear marcaba solo las tareas que la Lista ya trae; el ajuste posterior lo pasa al mes completo.
- Pruebas: ver el PR.

## Rediseño visual v1, Fase 3b mergeada a `staging` (#238, `b8841e4`; sin desplegar) — tabla de Gestiones — 25/10/2026

Solo visual: sin cambios de endpoints, permisos ni reglas de No contactar. Mockup aprobado el 24/10/2026.

- Los seis indicadores del resumen quedan visibles como tiles y filtran al tocarlos; las vistas rápidas y las guardadas van en una sola fila con «Guardar vista». El desplegable «Resumen, vistas guardadas y ayuda» se quitó en Gestiones y la ayuda comercial pasó al «?» («Ayuda sobre gestiones»).
- Filtros rápidos Etapa, Responsable (con «Yo») y Próximo paso (Vencidas, Hoy, Esta semana de hoy al domingo, Próximos 7 días, Sin próximo paso, «Rango…»), con las mismas reglas de pertenencia que Negocios (componente compartido `ListQuickFilters`). «Tipo de gestión» no se agregó: `managementType` no es un campo del filtro avanzado y sumarlo cambiaría la API.
- La columna Etapa muestra la etapa con pasos y la tabla es la vista inicial en todos los anchos; «Tablero comercial» sigue llevando al tablero.
- En el celular: búsqueda a lo ancho, «Filtrar» y «Columnas» debajo y la tira de filtros rápidos desplazable; sin scroll horizontal a 390 y 320 px.
- «Vencidas» y «Hoy» del filtro rápido no limitan a gestiones abiertas (los tiles y vistas sí).
- Pruebas: typecheck, `npm test` (1000), build y e2e completos sobre Postgres 17 descartable (193/194; `commercial.e2e.ts` en «CRM template» falla solo en local).

## Rediseño visual v1, Fase 3a mergeada a `staging` (#237, `a32ed00`; sin desplegar) — lista de Negocios — 25/10/2026

Solo visual: sin cambios de endpoints, permisos ni reglas de No contactar. Mockup aprobado por el propietario el 24/10/2026.

- Vistas del equipo y personales en una sola fila desplazable.
- Filtros rápidos Responsable, Estado, Ciudad y Último contacto junto a «Filtrar negocios» (en el celular, una tira desplazable). Cada uno edita solo su propio grupo (valores en «o»); si el campo ya tiene otra regla, avisa que se edita en «Filtrar negocios». Último contacto tiene atajos en días de Argentina (Hoy, Ayer, Esta semana, Últimos 7 y 30 días, Sin contacto) y «Rango…».
- Tocar una fila (o «Vista previa» en el menú «⋯») abre una vista previa lateral (hoja inferior en el celular) con el mismo pedido que ya usaba «Contactar»: estado, datos, canales, próximo paso, actividad reciente y gestiones abiertas, con «Abrir ficha», «Contactar» y «Editar» (mismas reglas que la fila y que la ficha). Abrirla no registra contacto. El nombre sigue abriendo la ficha y la lista recupera el negocio al volver.
- Último contacto con barra de antigüedad (≤7, ≤30, >30 días, sin contacto) y canales con ícono y valor visible; «No contactar» en rojo.
- Se quitó el botón «Abrir» (ojo) de filas y tarjetas; «Contactar» y «⋯» aparecen al pasar el mouse en la tabla. La selección múltiple usa una barra flotante. En el celular, las tarjetas se agrupan en Vencidos, Hoy, Próximos y Sin próximo paso.
- Pruebas: typecheck, `npm test` (990), build y e2e completos sobre Postgres 17 descartable (193/194; `commercial.e2e.ts` en «CRM template» falla solo en local). Se actualizaron la guía y los e2e que usaban el ojo «Abrir» o el nombre como botón.

## Rediseño visual v1, Fase 2c — composer flotante y formulario de documentos — 24/10/2026 (mergeada a `staging`, #236, `a1c3bbf`; sin desplegar)

- En la ficha completa, WhatsApp y Email de la barra lateral abren «Contactar» con el canal elegido. El composer de email/WhatsApp puede mostrarse como panel flotante desde ≥768 px; conserva el composer compartido y las guardas de borrador. «Contactar» restaura el panel existente; cerrar el composer flotante termina el flujo de contacto en escritorio. El composer modal conserva el comportamiento del caller; otras rutas mantienen la presentación modal.
- Documentos muestra primero la lista; «Agregar documento» revela el formulario de vinculación en la ficha de negocio o gestión. Al vincular, se pliega, la confirmación queda visible encima de la lista y el foco vuelve al botón. Se actualizó la guía y se exportó.
- Pruebas: typecheck, `npm test` (959, incluidos los specs del panel flotante y de Documentos; el de cierre falla si el aviso de cierre vuelve a saltear la guarda), build, capturas del panel abierto y minimizado a 1280 px y del diálogo a 390 px, y e2e completos sobre Postgres 17 descartable (192/194: `business-contact` a 1280 se corrigió después y pasa aislado; `commercial.e2e.ts` en «CRM template» falla solo en local).


## Rediseño visual v1, Fase 2b: contenido de las pestañas de la ficha — 24/10/2026 (mergeada a `staging`, #235, `5e0a965`; sin desplegar)

Solo visual: sin cambios de permisos, endpoints ni acciones.

- Historial: timeline con un ícono y un tono por tipo de evento (y por canal en emails y WhatsApp), fecha a la derecha y filtros como chips; se conservan detalle desplegable, compromisos pendientes y paginación.
- Tareas: pendientes y realizadas en una sola lista agrupada («Pendientes · N», «Realizadas · N»), sin pestañas anidadas; las realizadas muestran 5 y se expanden en el lugar.
- Comunicación: el email recibido se lee como una tarjeta (asunto, remitente, estado, cuerpo) con las mismas acciones. No se muestra destinatario porque el dato no existe, y «Por revisar» no se presenta como respuesta.
- Gestiones: `StageStepper` muestra la etapa como pasos según el catálogo de cada tipo, con la etiqueta propia de la etapa («Participa», «Colabora», «Cerrada completada»…). «Derivada a Leandro», las etapas heredadas y las cerradas se muestran como «Etapa: …».
- Documentos sin cambios: mostrar el formulario solo a pedido necesita un botón con un nombre nuevo, a decidir por el propietario.

Pruebas: typecheck, `npm test`, build, capturas de cada pestaña a 1280 y 390 px sin scroll horizontal y e2e completos sobre Postgres 17 descartable.

## Rediseño visual v1, Fase 2a: ficha del negocio, estructura — 24/10/2026 (mergeado a `staging` en #234, `797aec9`, sin desplegar)

Mockup aprobado sin cambios. Solo visual: no cambian permisos, No contactar, endpoints ni qué cuenta como contacto; no hay pedidos nuevos (el Resumen reutiliza las consultas que la ficha ya hacía).

- Encabezado: nombre, estado, código `H{id}`, datos y responsable; Contactar, Editar negocio y «⋯» arriba a la derecha. Se quitó «← Volver al listado de negocios»: lo reemplaza el breadcrumb (en el celular, la barra inferior).
- Columna de datos del negocio (en el celular y en anchos angostos va después del Próximo paso y las pestañas, por decisión del propietario): identidad, acciones rápidas (WhatsApp y Email abren el mismo diálogo de contacto; Agendar tarea y Anotar lo que pasó abren los mismos editores que la pestaña Tareas), preferencias de contacto, Contacto, Personas y Datos plegables.
- El aviso de No contactar o archivado aparece una sola vez, arriba de las columnas, en todos los anchos.
- Pestañas: Resumen (nueva y de entrada), Historial, Tareas, Comunicación, Gestiones y Documentos; Tareas y Gestiones muestran contador. Desaparece «Gestiones · Personas · Datos»; los `?section=` viejos siguen llevando al contenido correspondiente.
- La Ayuda de negocios pasa a un botón «?» en la barra superior (API `usePageHelp` del shell).
- La vista compacta dentro de la gestión no cambia, incluido el aviso de No contactar.
- Corrección: volver a la lista por un link del shell antes de que cargue la ficha ya no pierde el foco ni la posición de la fila abierta.

Pruebas: typecheck, `npm test` (936), build, capturas a 320, 390 y 1280 px (sin scroll horizontal) y e2e completos sobre Postgres 17 descartable. Sigue la Fase 2b (timeline con íconos, tareas en una lista, email en vista de lectura y stepper de etapas).

## Rediseño visual v1, Fase 1: estructura general — 24/10/2026 (mergeado a `staging` en #233, `8ffa1c0`, sin desplegar)

Un solo layout (`AppLayout`) envuelve todas las rutas con sesión; cada página dejó de montar su propia cabecera. Las guardas `UserRoute`/`AdminRoute`, las rutas, los permisos y las etiquetas no cambian.

- Escritorio: barra lateral con buscador (abre los accesos rápidos), Trabajo (Hoy), Registros (Negocios, Gestiones), Administración plegable solo para admins (se recuerda abierta o cerrada y se abre sola en una página de administración), Ayuda, User script, indicador en vivo y menú de usuario. Se contrae a una columna de íconos con tooltips. Barra superior fina con breadcrumbs (`Negocios › nombre del negocio`, `Gestiones › nombre de la gestión`).
- Celular (< 768 px): cabecera de una línea y barra inferior Hoy, Negocios, Gestiones, Ayuda y Más; «Más» abre el panel «Otras secciones» con Administración, User script y el indicador en vivo. Los avisos emergentes suben por encima de la barra inferior.
- La tabla de usuarios de Configuración cambia a su versión compacta según el ancho de su tarjeta, porque la barra lateral reduce el espacio disponible.
- Los contadores de la navegación quedan para después de v1; no se muestran lugares vacíos.

Pruebas: typecheck, `npm test`, build, e2e completos sobre Postgres 17 descartable y capturas a 1280 px (claro, oscuro y barra contraída) y 390 px. Los e2e que buscaban el menú hamburguesa, el desplegable de Administración o un único enlace «Negocios» se adaptaron a la navegación nueva. Pendiente: revisión visual del propietario en staging.

## Rediseño visual v1, Fase 0: sistema de diseño — 24/10/2026 (mergeado a `staging` en #232, `213434b`, sin desplegar)

Primera fase del rediseño aprobado por el propietario (ver [decisiones](decisiones.md)). Solo visual: no cambia rutas, etiquetas, permisos ni contratos.

- Tipografía Plus Jakarta Sans; primario #2563EB sobre fondo #EEF2F8 con tarjetas blancas de radio 16 px; modo oscuro con fondo #0A0F1C y tarjetas #111827.
- Tonos `--tone-{blue,green,orange,red,violet,sky,pink,slate}` (sólido, suave y tinta) y mapa único valor → tono en `src/helpers/tones.ts` para estado del negocio, etapa, revisión y prioridad.
- Badges sin borde con fondo suave; los de estado llevan un punto decorativo.
- Botones en cuatro niveles: primario sólido, secundario con borde neutro, texto y destructivo (rojo suave, sólido al hover).
- Overlay de diálogos derivado de tokens.

Pruebas: typecheck, `npm test` (932), build y capturas a 1280 px (claro y oscuro) y 390 px sin scroll horizontal. E2e completos sobre Postgres 17 descartable: 186/194 en la primera corrida; seis fallos fijaban la opacidad y el color viejos y se actualizaron al diseño aprobado, uno era el área táctil del «?» de Gestiones (se separó del botón primario y se esperó al tablero antes de medir) y `commercial.e2e.ts` es el fallo local conocido de entorno. Los specs corregidos pasan 11/11. Pendiente: revisión visual del propietario en staging y la Fase 1 (estructura general).

## Mensajes y emails recibidos — 22 y 23/10/2026 (mergeado a `staging`, sin desplegar)

Implementado y mergeado a `staging`: todo lo que sigue. Desplegado a producción: **nada**. Producción sigue sin las migraciones 024–040.

- **#211 (`2aaf63b`):** los badges no semánticos de Negocios vuelven a tener color estable por valor. Revisados pasa a editable para el responsable o un admin: «Revisado» desde Nuevo, «No revisado» desde Revisado, Sin tarea agendada o Recontactar (limpia la fecha y cancela la tarea «Volver a contactar» sin tocar). Sin migración.
- **#212 (`1ee2691`):** motor de variantes de mensajes con azar estable por negocio, persona y día, sin repetir la variante anterior del mismo modelo; condiciones nuevas (ciudad, perfil, propósito, día, mes, es cliente); propósito en modelos (migración 035); contexto único entre vista previa y servidor; modelo de red social con «Copiar texto».
- **#213 (`e42bd6d`):** catálogo nuevo de 33 modelos (11 × Email, WhatsApp, Instagram) y variables. **La migración 036 borra todos los modelos y la configuración de variables existentes** e inserta el catálogo; los mensajes enviados conservan su texto. La firma del email pasa al pie del diseño.
- **#214:** spec 83 de registro automático de canales (email, WhatsApp con user script de Tampermonkey, Instagram).
- **#215:** F1a de la spec 83. Migración 037 (`crm_inbound_messages`), `POST /_api/inbound/email` y `GET /_api/inbound/addresses` con `INBOUND_EMAIL_TOKEN`, y el Email Worker de Cloudflare (`workers/inbound-email/`) que reenvía a Gmail y entrega al CRM. Asociación por `In-Reply-To`, `References` y remitente autenticado (DMARC o SPF alineado según el `Authentication-Results` superior de `mx.cloudflare.net`); ante ambigüedad queda Sin asociar.
- **#216 (`e28bfd4`):** F1b. Emails recibidos en Comunicación del negocio (texto plano), «Registrar respuesta» y «No es una respuesta», bloque «Respuestas nuevas» en Hoy y página admin «Emails sin asociar» (`/inbound`) para asociar a mano.

- **#218 (`65f43ea`):** F2. «Responder» en emails recibidos, por el relay SMTP de Brevo y en el mismo hilo (`Message-ID` propio, `In-Reply-To`, `References`). Si el resultado es incierto, no se puede responder otra vez ese email. La migración 038 agrega columnas a `email_outbox` y repara `headers`/`attachments` que F1 guardaba como string JSON. Requiere `BREVO_SMTP_LOGIN`/`BREVO_SMTP_KEY`; sin ellas «Responder» queda oculto.
- **#219 (`17953b7`) y #220 (`060deaa`):** F3. El lado CRM (migración 039, tokens en «User script de WhatsApp» `/userscript`, contexto y registro por token, «Copiar nombre para agendar») y el user script de Tampermonkey (`userscript/`, servido en `/userscripts/hospeda-crm.user.js`, se actualiza solo). Lee el chat abierto en WhatsApp Web y registra lo visible solo después de una vista previa y una confirmación. Nunca escribe en WhatsApp.
- **#221 (`7705b46`):** Ayuda. Cuatro artículos del script de WhatsApp (instalar, vincular un chat, registrar y problemas), «Responder un email desde el CRM», «Asociar emails que llegaron sin negocio» y actualizaciones de los artículos de rutina, pantallas, contacto y correcciones. El control de textos de la Ayuda ahora también verifica la interfaz del script.
- **#222 (`e76b031`):** los WhatsApp recibidos ya no muestran «(sin asunto)», y el descarte dice «mensaje» en vez de «email».
- **#223 (`2eff9c6`):** la edición de negocios en lote y la redistribución de responsables guardaban su metadata del historial como string JSON, el mismo bug que corrigió #218. Ahora guardan objetos, y un control de código impide el cast directo `::jsonb`. **Las filas viejas siguen como string**; repararlas requiere una migración que aún no se decidió.
- **#224 (`b0c5545`):** pruebas de componente de «Mensajes recibidos», «Responder email» y «Emails sin asociar».
- **#226 (`13d26a8`):** migración 040. Repara la metadata vieja guardada como string en `account_updated` y `business_assignment_rebalanced`; es idempotente y no toca otras acciones. **Escribe sobre datos de producción en el deploy.**
- **#227 (`812fd71`):** el user script (1.1.0) completa el WhatsApp abierto desde «Contactar» en vez de duplicarlo, vincula un envío confirmado a mano, y la vista previa lo avisa.
- **#228:** el admin resuelve un email con resultado incierto («Marcar como enviado» / «Marcar como no enviado», con motivo y journal). Libera «Responder» en las respuestas inciertas. Nunca reenvía.

Pruebas: las de cada PR (typecheck, `npm test`, build, integración sobre bases descartables, e2e y tests del Worker). F1 se probó de punta a punta el 23/10/2026 con emails reales, el Worker desplegado y un servidor local expuesto por túnel temporal: la respuesta en hilo se asoció por `In-Reply-To` y los remitentes desconocidos quedaron Sin asociar. Pendiente: prueba real de asociación por remitente, verificación visual del propietario y lo listado en [pendientes](pendientes.md).

## Acciones solo con icono y guías al día — 22/10/2026 (mergeado/en PR a `staging`, sin desplegar)

- **#209 (mergeado a `staging`, `0e5d0fd`):** en Negocios, Abrir y Contactar pasan a botones solo con icono, con nombre accesible exacto y tooltip de propósito. La columna Acciones baja de 220 a 120 px; el layout de columnas pasa a v5 con una migración única (anchos guardados ≤ 220 → 120; mayores se conservan; después se respeta lo que elija el usuario). CI verde. El primer CI detectó que el foco no volvía a Contactar al cerrar el diálogo (el tooltip se montaba/desmontaba); se corrigió dejando el tooltip siempre montado.
- **Guías (`docs/guides-sync`):** auditoría de `src/content/user-guide.json`, `docs/guia-de-uso.md` (regenerada) y `docs/guia-capacitacion-vendedores.md` contra el código: Revisado como indicador de solo lectura (el estado real se cambia en Estado), recontacto al cerrar gestión con y sin fecha, Es cliente en No contactar solo admin, archivado de solo lectura para el responsable, columnas de contacto, búsqueda sin tildes con ñ, acciones con icono, editores inline y columnas agrupadas con «+N más». Revisión con contexto nuevo: dos hallazgos corregidos. `prueba-con-principiantes.md` y `usability-validation.md` son históricos y no se tocaron.
- Decisión del propietario: la columna y el filtro Revisado quedan de solo lectura por retrocompatibilidad; el estado lo cambia admin o responsable desde Estado.
- Las secciones siguientes sobre #206–#208 describen trabajo que ya está mergeado a `staging` (#206, #207, #208), aunque su texto diga «local».

## Columnas agrupadas en Negocios — implementación local

En `feat/business-table-group-columns` (PR #206) se implementó la columna agrupada para tabla y grilla, el editor en Configuración → Listado de negocios y el endpoint `/_api/business_column_groups`. Las definiciones usan `app_settings.business_list_column_groups_v1`; las semillas Tipo (id estable `classification`) y Contacto aparecen disponibles, pero no seleccionadas por defecto. Contacto incluye Persona de contacto, Teléfono, Teléfono de la persona, WhatsApp, Email y Email de la persona; Medio preferido queda afuera. Las preferencias aceptan IDs `group:<id>` y sólo quitan referencias a grupos eliminados después de cargar correctamente las definiciones. No hay actualización en vivo en otras pestañas.

En `fix/group-columns-polish` se ajustó la presentación de los grupos: etiquetas de miembro a 10 px con el token `--muted-foreground`, valores y controles en una línea con elipsis y acceso al texto completo por tooltip/título. Los grupos ahora muestran todas las líneas cuando hay algún miembro con dato o editable; los miembros vacíos muestran «—» o el editor inline según permisos. Se actualizó `src/content/user-guide.json` y se regeneró `docs/guia-de-uso.md`. Pasaron `npm run typecheck`, `npm test` (103 archivos, 812 pruebas) y `npm run build`. No se ejecutó el e2e ni integración. Sin commit, push, despliegue ni operaciones de base de datos.

En `feat/group-columns-max-lines` (PR #208) se agregó `maxVisible` opcional para limitar las líneas de tabla; omitirlo conserva «Todos» y sigue aceptando definiciones guardadas antes de este cambio. El administrador puede elegir el límite, que se ajusta si quita miembros. La tabla muestra los primeros miembros en orden y abre los demás en un popover con los mismos editores y permisos; las tarjetas siguen mostrando todos. Se actualizaron pruebas unitarias, la guía y el mapa técnico, y se agregó el recorrido navegador solicitado. Pasaron `npm run typecheck`, `npm test` (104 archivos, 817 pruebas) y `npm run build`. El e2e de grupos y las pruebas de integración no se ejecutaron. El fix de revisión queda local, sin commit ni push, despliegue u operaciones de base de datos.

Para la revisión del PR #208 se corrigieron dos bloqueos localmente: editar un miembro oculto conserva abierto el popover padre al interactuar con el dropdown portal del editor, desactiva la trampa de foco y deja que Esc cierre primero el editor; la poda de preferencias se escribe cuando termina la restauración y con su página corregida, en una sola escritura. Se agregó cobertura E2E del editor anidado y una prueba de restauración/persistencia. Pasaron `npm run typecheck`, `npm test` (104 archivos, 819 pruebas) y `npm run build`; el E2E no se ejecutó localmente y queda para el coordinador. Sin commit ni push.

Se corrigió un tercer blocker de revisión: la captura ya no usa un indicador de “saltar la próxima”. Conserva la huella serializada de preferencias y contexto guardados al podar, y omite capturas repetidas sólo mientras ese valor siga igual; una edición posterior de preferencias se persiste. La prueba de página verifica que la poda hace una escritura y que un cambio de ordenamiento posterior hace una segunda. Pasaron `npm run typecheck`, `npm test` (104 archivos, 819 pruebas) y `npm run build`. Sin commit ni push, Docker ni operaciones de base de datos.

El primer blocker de revisión #206 sobre la carga de definiciones quedó corregido localmente: Configuración conserva columnas, anchos, fijaciones, orden y vistas compartidas mientras la consulta está pendiente o falla, informa el estado y permite reintentar o guardar sin podar. El segundo blocker queda corregido localmente: Negocios espera sólo las configuraciones por defecto del equipo; mientras los grupos no se resuelven, conserva sus referencias, oculta las columnas desconocidas y usa `nombre` para ordenar la solicitud. La misma clave efectiva determina `aria-sort` y el indicador del encabezado sin alterar la preferencia guardada. Las ediciones durante la espera conservan referencias a grupos; al resolver definiciones se podan únicamente las referencias inexistentes y las preferencias personales se escriben una vez. Cuando la consulta de grupos responde correctamente, muestra las columnas existentes. El e2e cubre grupos demorados y fallidos en Negocios. Validación local: `npm run typecheck`, `npm test` (103 archivos, 809 pruebas) y `npm run build` pasaron; la prueba de página cubre sort, preservación/poda y conteo de escrituras además de respuestas demoradas y fallidas. No se ejecutó el e2e ni integración. Sin commit, push, migración ni operación de base de datos.

## Revisión de UX y rendimiento — 20 y 21/10/2026 (mergeada en `staging`, sin desplegar)

**Estado de cada hecho.** Implementado y mergeado a `staging`: todo lo que sigue. Desplegado a producción: **nada**. Promoción de `staging` a `main`: **no hecha**; la decide el propietario más adelante. Verificación visual del propietario sobre un entorno real: pendiente. Las cifras de CI/pruebas pertenecen a cada PR, no son un contador vivo.

Antes de promover hay que tener en cuenta:

- **Migraciones nuevas, sin aplicar en producción:** 024–033. 024–026 (rendimiento y sesiones) y 027–031 de esta revisión: 027 resultados unificados y próximo paso obligatorio, 028 seguimiento de resultados de contacto, 029 índice de eventos de pipeline por negocio y etapa, 030 índices de primeros pasos y usuarios, 031 índice parcial de negocios No contactar; de la tanda de seguimientos, 032 índices GIN `pg_trgm` para la búsqueda y 033 índice parcial de tareas hechas por día. 028 fija el instante desde el cual se rastrea «Anotá cómo salió» (en producción, el momento de aplicarla). 024 y 029–031 crean índices sin `CONCURRENTLY` (bloquean escrituras de esas tablas mientras se crean); 025 hace un `UPDATE` de `sessions`; 026 reemplaza triggers; 027 cambia constraints y las valida recorriendo `crm_tasks` y `crm_activities`. **032 ejecuta `CREATE EXTENSION IF NOT EXISTS pg_trgm`: el rol de migración necesita `CREATE` sobre la base de datos; si falta, 032 hace rollback y `migrate && start` impide que la aplicación arranque** (precomprobación: `SELECT has_database_privilege(current_user, current_database(), 'CREATE');`, o crear la extensión antes con un rol administrador). 032 y 033 usan `CREATE INDEX` simple (bloqueo `SHARE`, segundos con el volumen de producción) y `migrate.mjs` no define `lock_timeout`. Ejecutar en horario de baja actividad; detalle en [pendientes](pendientes.md) y en las [notas de deploy del plan de rendimiento](rendimiento-y-arquitectura-2026-10.md).
- `JWT_SECRET` ahora es obligatorio (32 o más caracteres, sin valor de ejemplo): el servidor no arranca sin él (#131, mergeado el 21/10/2026). Debe estar bien definido en Coolify antes de desplegar.
- Healthcheck de Coolify: informado por el propietario el 21/10/2026: lo pasó a `/_api/health/ready` (verifica la base de datos). No verificado desde el repo (informado por el propietario); el comentario de `src/server/app.ts` ya lo refleja.

PRs mergeados a `staging` (#151–#193 de la revisión de UX más la base de rendimiento), agrupados (título resumido de cada uno):

- **Rendimiento, seguridad y arquitectura (#114–#149, plan de rendimiento; ver [resultados](rendimiento-y-arquitectura-2026-10.md)):** carga diferida del editor y la guía; caché de recursos y estáticos con compresión; sondeo de versiones en vivo por dominio; sesiones con expiración y renovación en pestañas abiertas; login sin enumeración de cuentas; JWT obligatorio (#131); errores sin filtrar mensajes de Postgres; códigos HTTP correctos; límite de cuerpo; cabeceras de seguridad, CSP en modo reporte y verificación de Origin; id de petición, log de lentitud y salud con base de datos; bloqueo de filas en Comunicación en lugar de tablas; endpoints muertos retirados; imagen Docker sin root; error boundary.
- **Entorno local (#150):** `npm run local`.
- **Fundamentos de UX (#151–#155):** fechas en hora de Argentina (24 h); tonos de badge semánticos con contraste legible; Esc acotado a selectores, motivos de deshabilitado honestos y validación en línea; vocabulario, etiquetas y catálogo de resultados; cliente de API compartido con errores en español, timeout y reintentos.
- **Negocios y Gestiones (#156–#158, #166, #167):** chequeo de duplicados y bloqueo ante un negocio No contactar; valores por defecto de vendedor, columnas y vista de contacto reciente; totales y tarjetas más calmas en el tablero; acciones por fila claras, esqueletos y tarjetas móviles; alta de negocio en un paso con aviso de duplicado.
- **Permisos (#159, #172, #192):** negocio archivado o No contactar de solo lectura para su responsable; vendedor con gestión abierta corrige datos de contacto; D1 y 1C (solo responsable o admin registran «Pidió no ser contactado»; negocios No contactar de solo lectura para no admins).
- **Sesión y contacto (#160, #161, #170, #174):** diálogo de nuevo ingreso al expirar la sesión conservando la página y los borradores; destinatario y borradores de WhatsApp; todo contacto termina en «¿Cómo salió?» → «¿Cómo sigue?»; un solo diálogo Contactar y llamadas.
- **Resultados y tareas (#162, #163, #173, #180, #183, #184):** lista única de resultados y próximo paso obligatorio; Comunicación usa la misma lista; «Agendar tarea» con atajos de fecha; Hoy rehecho con tareas posponibles, progreso y trabajo urgente sin paginar; editor liviano «Anotar lo que pasó»; etapa sugerida como casilla explícita.
- **Búsqueda y navegación (#164, #165):** teléfonos con cualquier formato y búsqueda por varias palabras (nombre + ciudad); navegación del vendedor Hoy, Negocios, Gestiones, Ayuda.
- **Ficha y gestión (#168, #171, #175, #177, #178):** página de gestión con badge de etapa, diálogo de etapa agrupado y reglas de reapertura; ficha con un próximo paso, estado como badge-botón y cuatro pestañas; línea «Qué pasó» unificada como pestaña por defecto; notas de etapa visibles en esa línea; ayudas, estados vacíos que enseñan y descarga de documentos para el responsable archivado.
- **Móvil, accesibilidad y primer uso (#179, #182):** pasada móvil y errores accesibles en línea; lista de primeros pasos y estado vacío didáctico en Hoy.
- **Vocabulario y colores (#185, #186):** barrido final con guardia estricta de vocabulario; color fijo por rubro en los badges.
- **No contactar y recontacto (#187, #188, #190, #191):** advertencia (sin bloqueo) por teléfono de persona de un negocio No contactar; «Recontactar» con fecha crea la tarea «Volver a contactar»; aviso al contactar un teléfono No contactar (D2); cancelación de tareas pendientes al quedar No contactar (D3).
- **Guía y pruebas (#189, #193, #169, #176, #181):** guía en pantalla sincronizada con las últimas reglas No contactar y «Hoy» en todos los textos (#193), con un test que verifica sus etiquetas; arreglos de pruebas inestables.
- **Seguimientos de la revisión (#195–#201, 21/10, mergeados a `staging`, sin desplegar):** #195 (D4) un contacto pasado de acompañamiento en un negocio No contactar solo marca Es cliente si lo registra un admin; #196 cerrar una gestión con fecha deja solo la tarea de la gestión «Recontactar según lo acordado» (la «Volver a contactar» sin tocar del negocio se cancela) y cambiar el responsable del negocio mueve su tarea sin tocar; #197 marcadores de ejemplo de `JWT_SECRET` unificados (advertencia ante espacios o comillas), e2e estabilizados, `line-clamp` estándar y aserción del chip de lunes; #198 diálogos `.editor` como hoja inferior en móvil, ajuste por `visualViewport` ante el teclado, `viewport-fit=cover` con márgenes de área segura y áreas táctiles de 44 px; #199 migraciones 032 (índices `pg_trgm`) y 033, consulta de historial compartida entre el resumen y el historial del negocio, y aviso del tope de urgentes en Hoy con acceso a filtros; #200 `task_save` con concurrencia optimista por `updated_at` (409 con mensaje en español, sin migración); #201 el responsable de un negocio archivado lee en solo lectura la gestión y su comunicación por `leadId`. Los seguimientos que quedaron abiertos están en [pendientes](pendientes.md). Pruebas: las de cada PR (typecheck, `npm test`, build, integración y e2e sobre bases descartables); no hay verificación visual del propietario ni prueba en un teléfono real.
- **Otros:** #133 (CI más rápida), #138 (actualizaciones de seguridad), #149 (documentación del plan de rendimiento).

Este documento, [decisiones](decisiones.md), [pendientes](pendientes.md), el historial y la guía Markdown se actualizaron al cierre (U-34), con `staging` incluyendo #193; la tanda de seguimientos #195–#201 se registró después.

## Configuración de variables de texto para modelos — 19/10/2026

En `staging`, localmente y sin commit, se agregó Configuración → **Variables de texto**. Permite crear, editar y eliminar variables; seleccionar fuente CRM, sistema, otra variable o texto; y definir textos por vertical, tipo de negocio, tipo de gestión, hora local, canal y presencia de nombre de contacto. Se precargaron variables genéricas `saludo`, `gracias`, `despedida`, `presentacion`, `pregunta_cierre` y `firma`; las variables existentes se conservan. Si ya existía un catálogo guardado, los nuevos valores predeterminados se agregan sin reactivar los que el admin haya deshabilitado. Los modelos insertan el catálogo configurado y la vista previa y el servidor resuelven las mismas reglas; los mensajes preparados conservan una copia del contexto y definiciones usadas. La configuración se guarda en `app_settings`, sin migración de esquema.

Las variantes se resuelven por condiciones reales y gana la combinación más específica; combinaciones duplicadas se rechazan. No se implementó rotación aleatoria o cíclica de textos. Pasaron `pnpm run typecheck`, 13 pruebas focalizadas de render/variables, `pnpm run build` y `git diff --check`. El build conserva el aviso existente de chunk JavaScript superior a 500 kB. Pendiente: revisión visual manual de la nueva sección y prueba funcional en la app autenticada. Sin commit ni push.

## Auditoría del flujo comercial — 19/10/2026

Se revisó estáticamente el recorrido desde alta/revisión del negocio hasta gestión, comunicación, tareas, cierre y reactivación sobre `staging` (`6cc6bb2`). Se documentó el informe [auditoria-flujo-comercial.md](auditoria-flujo-comercial.md) y una guía para capacitación de vendedores principiantes en [guia-capacitacion-vendedores.md](guia-capacitacion-vendedores.md). También se actualizó la guía compartida en Markdown y su fuente JSON para usar la columna **Revisados** y advertir sobre límites actuales de Reactivación.

Hallazgos prioritarios originales: Reactivación no conservaba el tipo de gestión; ofrecía reapertura a no administradores; el cierre por “Pidió no ser contactado” dejaba elegir una fecha incompatible; algunos controles de cambio de etapa aparecían habilitados sin permiso. Los puntos P0 1–4 ya están corregidos; el commit `d173889` está en `staging` y `origin/staging`. P1 5 y 6 quedaron en `045ab36` y ya están publicados en `origin/staging`. P1 7, 10 y 11 están en `8e9e7ca`, publicado en `origin/staging`. P1 12–16 están corregidos localmente: Reactivación anticipa opciones y resume la tarea de recontacto; Archivar y Enviar a Papelera explican usos distintos; la ficha resume la última interacción, tareas pendientes y gestiones abiertas, y cada gestión muestra su actividad reciente junto al próximo paso; Contactar, pipeline y tareas diferencian la relación general del negocio, la gestión concreta y quién ejecuta la tarea. Pasaron typecheck, build y E2E con API interceptada en desktop/móvil para #12–15; para #16 typecheck, build y `git diff --check`. No se probó con la base. Falta revisión visual manual de los puntos corregidos.

## Corrección de Reactivación — P0 1 y 2

Se ajustó Reactivación para conservar el tipo de gestión al reabrir o crear otra gestión vinculada, listar solo etapas abiertas compatibles y no ofrecer la etapa especial de derivación a Leandro. La UI deshabilita la reapertura para no administradores y la API vuelve a comprobar el rol. Pasaron cuatro pruebas unitarias, `pnpm run typecheck` y `pnpm run build`. No se ejecutaron escrituras ni pruebas de integración con base.

## Corrección de cierres y permisos del pipeline — P0 3 y 4

Al cerrar una gestión con motivo **Pidió no ser contactado**, el formulario oculta la fecha de recontacto, descarta una fecha marcada antes y avisa que el negocio quedará Archivado y No contactar. El payload también omite la fecha para ese motivo; la validación del servidor sigue activa. En el tablero y el detalle de gestión, **Cambiar etapa** ahora usa el permiso `canModify` calculado por el servidor mediante `canModifyManagement`; si no corresponde, queda deshabilitado con explicación. El detalle informa quién es el responsable. Pasaron typecheck, 11 pruebas unitarias de permisos/Reactivación y build; no se probaron escrituras ni integración con base.

Commit `d173889` publicado en `origin/staging`.

## Camino recomendado para vendedores nuevos — P1 5

La guía de capacitación y la ayuda dentro del CRM señalan el mismo recorrido: empezar por Mi día si ya existe una tarea; si no, buscar el negocio, abrir su ficha y elegir Contactar o Iniciar gestión según el objetivo. El resultado se registra en el mismo contexto y el próximo compromiso queda como tarea. Búsqueda global, pipeline e historial se describen como atajos, no como procesos distintos. No se quitaron accesos alternativos.

## Canales disponibles desde Contactar — P1 6

Desde Contactar en la ficha, el selector ofrece Email, WhatsApp, Llamada, Red social y Otro para contexto General o una gestión abierta. Email y WhatsApp conservan la preparación/envío existente; los canales manuales abren el formulario de registro con el contexto ya elegido. La guía de capacitación y la ayuda dentro del CRM explican qué queda pendiente y que iniciar o copiar no prueba que el contacto se realizó. Pasó `pnpm run typecheck`, `pnpm run build` y `pnpm exec playwright test tests/browser/mantine-contact.e2e.ts` (4 variantes desktop/móvil y claro/oscuro); también pasó `tests/browser/message-template-policy.e2e.ts` (3 casos). Las regresiones que exigen login no avanzaron de `/login` en el servidor local y no se ejecutaron contra la base. Cambios incluidos en `045ab36`.

## Cliente previo y cierre ganado — P1 7

La acción manual se renombró **Registrar cliente previo** y explica que aplica a relaciones anteriores al seguimiento en CRM. El motivo obligatorio ahora se conserva en el evento de journal y se muestra en el historial del negocio y el global. La guía dirige las ventas nuevas al cierre ganado de la gestión, que mantiene su conversión automática correspondiente. Pasaron typecheck, build y la prueba unitaria del formato del historial. No se ejecutó el test comercial de navegador porque requiere la base local descartable descrita en la guía; queda pendiente la comprobación visual.

## Compatibilidad de la marca «Revisados» — 18/10/2026

En `staging` se restaura la columna seleccionable y el filtro booleano «Revisados» para tabla y cards. La UI deriva el valor exclusivamente del estado del negocio: `Nuevo` (o estado ausente) = no revisado; cualquier otro estado = revisado. Los filtros y columnas guardados con el nombre anterior se conservan; las preferencias de columnas antiguas recuperan la columna una vez y luego permiten ocultarla. El modelo interno y la base siguen usando `crm_accounts.status`; no se consulta ni modifica `review_status` y no se agrega migración.

Verificación local: typecheck, suite completa de Vitest (24 archivos, 111 pruebas) y build pasan; el build mantiene el aviso existente por el bundle principal mayor a 500 kB. Commit `665f614` está en `staging` y fue enviado a `origin/staging`. El servidor Vite del checkout continúa escuchando en `localhost:5173`.

Este documento es el traspaso de la conversación de desarrollo a un checkout local. No importa automáticamente la conversación de ChatGPT a Codex o Claude: conserva las decisiones y la evidencia útil en Git. Verificar el estado remoto al comenzar una nueva sesión.

## Contexto

Hospeda CRM es la herramienta interna de prospección y seguimiento comercial de Hospeda. Está en producción en https://crm.hospeda.com.ar, alojada en un VPS con Coolify y PostgreSQL 17. Es independiente del portal turístico público https://hospeda.com.ar.

La UI debe ser sencilla para vendedores y personas con poca experiencia técnica. El propietario pidió especial atención a móvil, claridad de próximos pasos, loading visible y diseño cuidado. Las pruebas automatizadas no equivalen a haber medido usabilidad con usuarios.

Base remota comprobada para este traspaso: `75904f4acb6958fa8ca90bee3689f73b4a796275` (merge del [PR #92](https://github.com/qazuor/hospeda-leads/pull/92)). El propio PR de documentación será un commit posterior: esta referencia es una base histórica, no un HEAD perpetuo.

## Estados de negocio y gestión — integrados en staging

El issue aprobado [#98](https://github.com/qazuor/hospeda-leads/issues/98) define separar el estado del negocio del estado de cada gestión, preservar los negocios que ya no estén en estado Nuevo y redistribuir los restantes de forma equitativa contando también el trabajo previo. Los PRs #99–#103 están mergeados en `staging`; esto no significa que estén en `main` ni desplegados. La redistribución productiva ejecutada el 15/10 está registrada más abajo; no repetirla automáticamente.

## Lo implementado en main

| Área | Estado y alcance | Referencia |
|---|---|---|
| Modelo comercial | Negocios, personas y gestiones independientes; altas/importaciones solo de negocio; gestiones explícitas e idempotentes | [Fase comercial](crm-roadmap/01-commercial-foundation.md), [inicio explícito](crm-roadmap/07-explicit-management-and-cleanup-audit.md) |
| Seguimiento | Tareas, actividades, Mi día, Agenda, siguiente pendiente y seguimiento general o por gestión | [Trabajo](crm-roadmap/02-tasks-activities.md), [continuidad](crm-roadmap/47-pending-continuity.md) |
| Pipeline | Etapas, objeciones, reactivación y acuerdos con cambios explícitos | [Pipeline](crm-roadmap/03-pipeline-reactivation.md), [reglas pendientes](crm-roadmap/48-commercial-rules-review.md) |
| Calidad/importación | Procedencia, revisión de lotes, API de importación y fusión explícita; no fusionar por simples coincidencias | [Calidad](crm-roadmap/04-data-quality.md), [API](BUSINESS_IMPORT_API.md) |
| Comunicación/materiales | Email Brevo, WhatsApp asistido, modelos, documentos/versiones y biblioteca administrada | [Comunicación](crm-roadmap/05-communication-resources.md), [miniaturas](crm-roadmap/49-material-thumbnails.md) |
| UI compartida | Mantine, wrappers, primitivas CSS, header móvil con hamburguesa y Drawer, navegación responsive | [Sistema visual](ui-visual-system.md) |
| Filtros/vistas | AND/OR, exclusiones, búsqueda libre, badges que editan solo el valor, vistas y guardado contextual | [Badges](crm-roadmap/32-filter-badge-values.md), [vistas](crm-roadmap/33-contextual-view-save.md) |
| Búsqueda | Normalización sin acentos en búsquedas y filtros restantes, conservando ñ | [Búsqueda](crm-roadmap/43-complete-accent-search.md) |
| Historial comercial | Conversaciones, resultados y compromisos; auditoría técnica separada | [Historial comercial](crm-roadmap/44-commercial-history.md) |
| Recorrido del vendedor | Contactar desde tareas comparte el recorrido; resultados guiados y revisión; reprogramación/cancelación/duplicados | [Contactar](crm-roadmap/45-task-contact.md), [resultados](crm-roadmap/46-guided-results.md) |
| Feedback | Avisos con destinos y reintentos pertinentes; bloqueos inmediatos de guardado y conservación del formulario | [Avisos](crm-roadmap/50-actionable-feedback.md), [loading](crm-roadmap/51-loading-audit.md) |
| Accesos rápidos | Ctrl/Cmd+K: navegación más búsqueda de negocios, gestiones, personas, notas, pendientes, archivos, mensajes, actividades y modelos según permisos | `src/endpoints/search.ts`, `tests/browser/business-trash-search.e2e.ts` |
| Archivo/Papelera | Archivo del negocio y eliminación lógica del negocio son estados separados; Papelera conserva además la consulta de gestiones eliminadas | Migración 016, [PR #91](https://github.com/qazuor/hospeda-leads/pull/91) |
| Historial global | Unión de journals de gestiones, negocios/contactos, trabajo, recursos, pipeline y configuración; filtro por negocio y eventos sin gestión | [PR #92](https://github.com/qazuor/hospeda-leads/pull/92), `src/helpers/globalHistoryServer.ts` |
| Metadatos históricos | Campos propios de negocio para origen, referencia, Filtrado y suscripción histórica; recuperación manual auditada | Migración 017, [procedimiento](business-metadata-recovery.md) |

La lista describe código entregado y pruebas disponibles. No declara que toda pantalla o contenido real esté perfecto. Las auditorías visuales anteriores recibieron nuevas observaciones del propietario y necesitan seguimiento.

## Operaciones de datos: ya realizadas, no repetir

### Limpieza del 8/10

El propietario amplió explícitamente el alcance para borrar todas las gestiones artificiales, indicando que no representaban seguimiento real. El operador reportó `cleanupCommitted:true`: 1.602 gestiones eliminadas, 3.532 negocios y responsables conservados y 2 personas conservadas. Hubo respaldo externo, restauración aislada y ensayo con rollback. Se quitaron también sus filas comerciales relacionadas; ver [runbook](management-cleanup-runbook.md).

La auditoría conservadora inicial devolvía 0 candidatos y 1.602 bloqueadas: no fue una licencia para ignorar bloqueos. La operación posterior tuvo un alcance distinto, autorizado expresamente.

### Comparación actual del 10/10

Se recibió un respaldo completo posterior a la limpieza y se verificó su SHA-256. La comparación de filas comprobó:

- Mismos 3.532 negocios y responsables; 2 contactos idénticos.
- 20.547 evidencias y 173 lotes de importación idénticos.
- Documento, versión y vínculo idénticos, incluido el archivo.
- 22 negocios con nuevos canales, direcciones o notas; todos con eventos `account_updated`. Esos cambios se conservaron.
- Journal antiguo: 1.914 filas conservadas con `lead_id` desvinculado; comercial: 4.215 → 4.241; trabajo: 11 → 17; recursos: 20 → 26. Los eventos antiguos de estos journals permanecieron.
- Las bajas de gestiones y sus relacionadas coinciden con la limpieza autorizada. Los 110 eventos de `crm_pipeline_events` sí se eliminaron: el historial unificado no los reconstruye.
- Revisión editorial de modelos observada en el respaldo: 31 modelos anteriores conservados, 6 agregados, 30 textos revisados y 1 modelo de prueba desactivado; 37 registros totales.

Estos son conteos del snapshot recibido, no del estado actual después de cada nueva acción.

### Recuperación del 10/10

El usuario pidió recuperar únicamente Papelera, origen, fuente de referencia, Filtrado y suscripción. Se preparó un manifiesto privado externo a Git y un ejecutor de vista previa/aplicación con huella, conflictos, transacción y auditoría.

Se restauraron las 44 tablas del respaldo actual en una copia aislada PostgreSQL embebida (PGlite 18.3); se reprodujo exactamente la huella de producción, se ensayó la aplicación y se comprobó idempotencia y preservación de los demás campos/tablas. Ese ensayo no prueba concurrencia ni roles/ACL del servidor nativo. El ejecutor también pasó integración en PostgreSQL 17 en CI.

El operador confirmó `committed:true` y cero conflictos en producción, con estos conteos:

| Atributo recuperado | Negocios |
|---|---:|
| Origen | 1.600 |
| Fuente de referencia | 1.590 |
| Filtrado | 146 |
| Suscripción histórica | 5 |
| Papelera, fecha y autor | 23 |

Los grupos se superponen y afectan 1.600 negocios distintos. No se recrearon gestiones. El manifiesto, dumps e informes individuales no se incluyen en el repositorio. Se pidió conservar el informe aplicado fuera del contenedor. Falta confirmación humana de la visualización final en Papelera, filtros y Historial global.

## Bloques abiertos

1. Verificación visual de esa recuperación y del historial global sobre el deploy actual.
2. Nuevo recorrido real de UI, operando formularios, diálogos, menús y estados, en desktop/móvil y ambos temas.
3. Decisiones funcionales comerciales pendientes, antes de añadir automatismos.
4. MCP OAuth y revisión de negocios para multiverticales/fusiones: pospuestos por el propietario.

Detalles y orden sugerido: [pendientes](pendientes.md). Instrucciones estables: [decisiones](decisiones.md). Historia de entregas: [historial](historial-desarrollo.md).

## Última validación comprobada

PR #92: 93 pruebas unitarias, 115 recorridos de navegador, integraciones PostgreSQL 17, build y smoke de Docker aprobados antes del merge. Son los resultados de esa revisión; no cifras a prometer para cualquier commit futuro. Pruebas nuevas del historial usan desktop 1280px y móvil 390px. Otras suites incluyen 320px y ambos temas.

Un CLI local debe volver a verificar comandos, permisos y checks del cambio que realice. El historial de conversaciones de cada herramienta se retoma con su mecanismo propio; los documentos y PRs son el traspaso entre herramientas.

## Planificación de IA — definición funcional acordada

Se generaron una épica, una spec fundacional y 19 specs hijas. El propietario definió la experiencia (chat general y acciones contextuales), acceso para todo usuario autenticado respetando permisos CRM, uso de ficha e historial completos cuando se permiten, registro de prompts/respuestas vinculados al negocio en su journal y de fragmentos por negocio para resultados multinegocio, límites antes de habilitar, punto de comparación por fecha y el informe de cartera con 30 días predeterminados, desglose por responsable y métricas iniciales acordadas. Dictado queda fuera de la primera etapa. No hay integración LLM ni implementación aprobada. Proveedor/modelo se elegirá antes de implementar; también falta verificar privacidad, retención, entrenamiento, región y contrato del proveedor antes de enviar datos reales. Ver [épica 61](crm-roadmap/61-ai-in-crm-epic.md), [base 62](crm-roadmap/62-ai-platform-foundation-spec.md) y el [inventario](crm-roadmap/60-ideas-uso-ia.md).

La documentación se integró en `staging` mediante los PRs [#107](https://github.com/qazuor/hospeda-leads/pull/107), [#108](https://github.com/qazuor/hospeda-leads/pull/108), [#109](https://github.com/qazuor/hospeda-leads/pull/109) y [#110](https://github.com/qazuor/hospeda-leads/pull/110). La implementación de IA sigue pendiente.

## Integración de cambios visuales, estados y comunicación

La rama `feat/integrate-crm-state-communication-visual` recibió el cambio visual del PR #102, la cadena de estados (#99–#101 y sus cortes de journal, API, UI y preferencias), los cambios locales complementarios y Comunicación. El PR #103 se mergeó en `staging` el 14/10. La migración 019 se mantuvo intacta; el nuevo código de archivo está en la migración 023.

Incluye las migraciones 018–023, la conversión de vistas, flujos de estados, derivación, comunicación, la limpieza aprobada de secuencias de prueba y las specs 53–59. No se ejecutaron migraciones ni escrituras de base durante esta integración; tampoco se inició ningún servidor. La limpieza de secuencias de la migración 022 requiere revisar el preflight antes de aplicarla a cualquier base.

La validación registrada para el PR #103 fue `pnpm run typecheck`, `pnpm test` (23 archivos, 110 pruebas), `pnpm run build` y `git diff --cached --check`; el build conserva la advertencia de chunk mayor a 500 kB. No se ejecutaron pruebas de navegador ni de integración PostgreSQL como parte de ese PR. Falta revisión visual y validar migraciones sobre una base local descartable.

## Cambio mergeado — marca de revisión y ayuda del CRM

En el checkout local se agregó UI para editar `crm_accounts.review_status` desde el formulario del negocio, ofrecer Revisión como columna opcional para tabla y cards, editarla inline, mostrar el valor en el detalle, y filtrar por la marca. El valor `filtered` identifica Filtrado; `NULL` se presenta como No filtrado. No se agregó una migración porque el campo existe desde la migración 017. Los filtros de columnas de usuario también ofrecen “Usuario autenticado”, resuelto en el servidor para cada sesión en `assignedUserEmail`, `asignadoA`, `quienCargo` y `creadoPor`. La ayuda suma accesos directos por tarea para el recorrido de negocio a venta y para cerrar una venta, muestra los artículos anidados bajo sus temas y los expone en la paleta de comandos con búsqueda aproximada. Incluye una guía para verificar negocios precargados, marcarlos Filtrado si son válidos o enviarlos a Papelera si son inválidos. Los badges editables simples de tabla y cards abren ahora una lista compacta de opciones como badges y guardan al seleccionar; Vertical/Subtipo conserva el editor detallado por sus dependencias, y las columnas de gestión mantienen la selección explícita cuando hay más de una gestión.

Validación local: `pnpm run typecheck`, `pnpm test` (95 pruebas), `pnpm run build` y los 15 recorridos de navegador afectados aprobados; Vite mantiene el aviso de chunk grande (>500 kB). La pasada completa de CI terminó verde sobre `8b5583d`. El [PR #95](https://github.com/qazuor/hospeda-leads/pull/95) se mergeó el 11/10/2026. No inferir deploy desde el merge. `pnpm-lock.yaml` estaba sin seguimiento y no formó parte del cambio.

## Pulido visual de navegación y recorridos

En la rama `feat/visual-polish-ux` se compactó el header entre 768 y 1440 px para mantener la navegación agrupada y evitar que “Más opciones” quede aislado; se agregaron indicaciones de desplazamiento en los accesos horizontales de la Guía y las vistas guardadas; y se jerarquizaron las acciones de Mi día/Agenda con verbos más claros y una acción principal. El reporte estético y las mejoras futuras priorizadas están en [pendientes](pendientes.md).

Validación local: `pnpm run typecheck`, `pnpm run build` y 6 pruebas de navegador dirigidas (11/10/2026). Se usaron respuestas sintéticas; no se recorrieron datos productivos ni todas las pantallas/temas con una persona usuaria. Build mantiene el aviso de bundle principal mayor a 500 kB. El CI, merge y deploy de este cambio quedan pendientes.

### Segunda pasada visual — previsualización local sin commit

En el mismo checkout se avanzó sobre los hallazgos estéticos del listado de negocios, las cards, el detalle de negocio y los formularios de gestión/modelos/configuración. Se evitó cambiar permisos, reglas comerciales, endpoints o persistencia. La referencia del responsable en cards ahora tiene espacio propio y una sola línea; en móvil se agruparon las vistas y el restablecimiento de preferencias para reducir altura; el bloque de filtros y vistas ahora separa búsqueda, vistas guardadas y filtros aplicados con divisores sutiles, y oculta el aviso de ausencia de vistas personales dentro del carril horizontal. Se dejó una única forma de editar/borrar vistas personales: el botón “Administrar” abre el diálogo; los badges solo seleccionan vistas. Restablecer preferencias también limpia la identidad de la vista activa y su marca en el selector. Las columnas fijadas tienen un tinte de color de acento más visible en desktop, manteniendo el patrón de franjas y adaptándose al tema oscuro. En la tabla, la columna de selección queda siempre primera y fija a la izquierda, incluso en móvil; los anclajes izquierdos configurables dejan reservado su ancho. Los bloques secundarios del detalle usan divisores en vez de paneles anidados; y los formularios de gestión resaltan el contexto del negocio y usan etiquetas/ayudas más legibles. La prueba de navegador del flujo Mi día actualizó su texto esperado al nuevo nombre del botón.

Estado al 11/10/2026: cambios presentes solo en el árbol de trabajo, sin commit ni push, para previsualizar en `http://localhost:3001`. `pnpm run typecheck`, `pnpm run build`, `pnpm test` (95 pruebas), pruebas dirigidas con fixtures sintéticos y `git diff --check` pasaron. La última prueba `business-view-badges.e2e.ts` junto con `personal-views.e2e.ts` pasó en desktop y móvil (4 casos); comprueba selección, foco, edición, borrado y que administrar una vista no cambie la búsqueda actual. `business-system-views.e2e.ts` ahora comprueba que Restablecer quite tanto la etiqueta de vista activa como el badge seleccionado en desktop y móvil. `business-table-reading.e2e.ts` verifica el listado fijado en desktop y móvil, que la selección permanezca a la izquierda durante scroll horizontal, y compara el fondo de columnas fijadas con el resto tanto en claro como oscuro. `mobile-scroll-cues.e2e.ts` también pasó y guardó una captura móvil del panel. Una suite de cards también encontró el fallo conocido de restauración del foco al volver del detalle; se mantuvo fuera del alcance visual y no se alteró esa interacción. No se ejecutaron recorridos que escriban en la base local, porque no se verificó qué base usa el servidor ya iniciado.

Refinamiento posterior: los chips del resumen de filtros ahora son más compactos; la vista activa aparece primero en esa línea, seguida únicamente por filtros añadidos o cambiados manualmente. Los filtros heredados se ocultan, pero los chips manuales conservan su edición inline y mantienen la agrupación de la configuración real. El nombre de la vista ya no se recorta; si es largo, puede ocupar más espacio y empujar el filtro manual a la línea siguiente. `pnpm run typecheck`, `pnpm test` (96 pruebas), `pnpm run build`, `business-system-views.e2e.ts` (desktop/móvil), `business-view-badges.e2e.ts` (desktop/móvil), `mobile-scroll-cues.e2e.ts` y `git diff --check` pasaron. Build conserva el aviso de bundle >500 kB. Sin commit ni push.

## Spec de estados de negocio y gestiones — 11/10/2026

Se redactó la spec de producto 53 y el reporte de brechas 54. Las decisiones funcionales ya se completaron; la implementación se está trabajando en ramas encadenadas separadas y aún no se integró a `main`. No se consultó la base de datos productiva.

La edición de vistas personales ahora permite cambiar también la búsqueda, los filtros avanzados AND/OR y limpiar los filtros heredados visibles desde el constructor. El editor carga la configuración guardada de esa vista y no reemplaza los filtros de la lista actual; el guardado conserva el resto de sus preferencias. `business-view-badges.e2e.ts` cubre edición, error de guardado con reintento y persistencia del nuevo filtro en desktop y móvil. `pnpm test` (96 pruebas), `pnpm run typecheck`, `pnpm run build` y `git diff --check` pasaron.

El [PR #97](https://github.com/qazuor/hospeda-leads/pull/97) ya fue mergeado. La expectativa de `tests/browser/work.e2e.ts` para el botón de Mi día se actualizó en la rama remota de esta rama de trabajo; está incluida en el conjunto que se publica a continuación.

Administrar vistas ahora permite duplicar una vista personal con su misma búsqueda y configuración, con nombre de copia editable. Los administradores también pueden convertir una vista personal en una vista de sistema compartida: la operación mueve su configuración al ajuste de equipo y elimina la vista personal en una transacción; los usuarios comunes no ven esa opción y el servidor la protege por rol. Las vistas compartidas aparecen y se administran en Configuración; pueden cambiar nombre, visibilidad, orden y filtros o quitarse. Si se convierte la vista que está activa, el selector conserva los filtros y pasa a marcar la vista compartida. Validado con `pnpm run typecheck`, `pnpm test` (97 pruebas), `pnpm run build`, `business-view-badges.e2e.ts` (duplicar como usuario común y convertir como admin, desktop/móvil para duplicación) y `business-system-views.e2e.ts` (desktop/móvil), más `git diff --check`. El build mantiene el aviso del bundle principal mayor a 500 kB. El servidor local se detuvo por pedido del usuario. Los cambios se publicaron en el [PR #102](https://github.com/qazuor/hospeda-leads/pull/102); CI está pendiente.

### Ajustes visuales menores en staging — 14/10/2026

En `/tmp/hospeda-staging`, los badges de ciudad muestran `C. del Uruguay` cuando el valor guardado es Concepción del Uruguay; el valor completo se conserva en el dato y como tooltip. Se dio al formulario de Contacto general una jerarquía de labels, controles y espaciado consistente. La revisión de formularios encontró además el editor de perfil con labels demasiado pequeños, el formulario de levantar restricción sin layout propio y el cambio de política de contacto heredando una grilla inadecuada; se ajustaron al mismo patrón. Sin cambios de permisos o comportamiento comercial. `pnpm run typecheck` y `pnpm test` (110 pruebas) pasaron; UI y API local respondieron correctamente. Sin commit ni push.

## Tooltips para acciones deshabilitadas — 15/10/2026

Auditoría e implementación local en `staging`: todos los `Button` y `CrmButton` deshabilitados muestran un tooltip accesible al pasar el mouse o enfocar con teclado, con razón explícita; se cubrieron también checkboxes deshabilitados, opciones inline, selectores y acciones implementadas con `UnstyledButton`/`ActionIcon`. Se añadieron motivos específicos para permisos, restricciones, destinatarios/datos faltantes, guardados en curso, estados del negocio, límites de paginación y vistas. No se modificaron reglas de permisos ni estados comerciales.

Verificado: `pnpm run typecheck`, `pnpm test` (23 archivos, 110 pruebas), `pnpm run build` y `git diff --check`; el build conserva la advertencia existente de chunk JavaScript >500 kB. El servidor local web/API respondió HTTP 200. Sin commit ni push. Revisión visual manual pendiente.

### Actualización de guías y ayudas — 15/10/2026

Se revisó la guía del CRM contra los flujos de estado y comunicación actuales. `src/content/user-guide.json` sigue siendo la fuente de la ayuda en pantalla y de sus resultados en la paleta de comandos; `docs/guia-de-uso.md` se regeneró desde esa fuente. Se añadió un artículo buscable que distingue estados del negocio, etapas de gestiones y marcas independientes. También se actualizaron las instrucciones de verificación, inicio de gestiones, Contactar/Email/WhatsApp, respuestas entrantes, cierres y motivos, recontacto, acompañamiento de ficha, modelos, vistas, papelera, administración e importaciones. Se retiraron referencias a secuencias y a etapas genéricas configurables que ya no describen el producto.

El panel “Cómo avanzar con esta gestión” ahora muestra el catálogo real según tipo, aclara que se pueden saltar etapas abiertas y separa la orientación histórica de las gestiones sin tipo. Se añadió una comprobación al recorrido de navegador de la guía. `pnpm run typecheck`, `pnpm test` (23 archivos, 110 pruebas), `pnpm run build` y `tests/browser/guide.e2e.ts` pasaron. El recorrido se ejecutó en `http://localhost:5173` con respuestas de API interceptadas; no escribió en la base. El build conserva el aviso de chunk mayor a 500 kB.

## Publicación de ajustes UX y guías — 15/10/2026

Los ajustes de interfaz, formularios, tooltips y guías se publicaron en la rama `feat/crm-ux-polish` y el [PR #105](https://github.com/qazuor/hospeda-leads/pull/105) ya fue mergeado en `staging`. Esto no implica merge a `main` ni deploy. Revisión visual manual pendiente.

## Integración local de estados, comunicación y ajustes de UI — 16/10/2026

El branch `feat/ui-aesthetic-functional-tweaks` se reubicó sobre el `staging` actualizado (`8a3095f`). Las implementaciones principales de estados y comunicación ya estaban integradas mediante el PR #103. De los dos worktrees locales, se incorporaron las decisiones de producto de estados y comunicación que faltaban, y se reforzó el test de migración para verificar la conservación de `Es cliente` y `No contactar` en la auditoría. Las variantes locales de componentes eran anteriores a los tooltips de `staging`; se conservaron las versiones actuales. La edición local de la migración 019 se excluyó porque las migraciones aplicadas son inmutables.

Validación en el branch: `pnpm run typecheck`, `pnpm test` (23 archivos, 110 pruebas), `pnpm run build` y `git diff --check`. El build conserva la advertencia existente de chunks mayores a 500 kB. Los tres commits de UI y la documentación/prueba complementaria quedaron integrados en `staging` mediante el commit `924d186` el 16/10/2026. Sin merge a `main` ni deploy confirmado.

## Reparto de responsables en producción — 15/10/2026

Por instrucción directa del propietario, se redistribuyeron los negocios no filtrados ni eliminados en orden ascendente por ID entre los cuatro usuarios con `role='user'`, excluyendo a Julián. Los 356 negocios filtrados o en Papelera conservaron su responsable. Quedaron 883 negocios asignados a cada usuario elegible. Se actualizaron 2.460 filas de `crm_accounts.assigned_user_email` y `updated_at`, con un evento `account_updated` por negocio en `crm_commercial_journal`. No se modificaron responsables de gestiones. La verificación posterior confirmó que cada uno de los cuatro usuarios tiene negocios de Alojamiento, Experiencias y Gastronomía. No repetir la operación como parte de un deploy o cambio de código.

El respaldo completo, manifiesto de reversión y scripts de rollback quedaron fuera de Git. La validación consistió en consultas SQL de solo lectura antes y después, más verificaciones dentro de la transacción. No hubo cambios de código ni pruebas de aplicación en esta operación.

## Acciones de negocios siempre visibles

En la rama `feat/ui-aesthetic-functional-tweaks`, las acciones Abrir, Contactar, Archivar y Eliminar quedan siempre visibles en tabla y grilla; las no permitidas se muestran deshabilitadas con explicación. La columna de acciones tiene un ancho mínimo de 150 px para evitar recortes. También se quitó el resaltado de columna que se activaba al pasar por un encabezado. `pnpm run typecheck` y `git diff --check` pasaron. Commits locales; sin push ni PR.


## Pulido visual de la ficha de negocio · PR 1/2 · 23/10/2026

Rama `ux/business-page-polish`. Primer paso del rediseño de `/accounts/:accountId` pedido por el propietario (falta de jerarquía visual). Cambios: escala tipográfica y ritmo de secciones bajo `.businessDetail` (títulos de sección 18 px, subsecciones 15 px, texto secundario 13 px) y limpieza de reglas CSS repetidas sin cambiar el resto de pantallas; el historial muestra 5 eventos y «Ver N más»; Datos del negocio muestra solo campos cargados y resume los vacíos en «Sin cargar: …»; los selectores de gestión/actividad de un documento nuevo pasan dentro de «Agregar documento o recurso»; «Registrar respuesta recibida» y «Ver tareas» dejan de ocupar todo el ancho. Sin cambios de API, permisos ni etiquetas existentes.

Medido sobre un negocio sintético con 34 eventos (solapa «Qué pasó»): 9657 → 3594 px de alto a 1280 px y 10614 → 4510 px a 390 px, sin scroll horizontal.

Validación local: `npm run typecheck`, `npm test` (122 archivos, 926 pruebas) y `npm run build` pasaron. E2E de la ficha sobre base Docker descartable: 38 de 39 pasaron; `commercial.e2e.ts` falla en el paso «CRM template» también con el build de `staging` en el mismo entorno local (en CI depende de datos que crean las integraciones previas), por lo que no se atribuye a este cambio. PR 1/2 mergeado en `staging` como #230 (`18db09c`).

## Ficha de negocio · PR 2/2 · 23/10/2026

Rama `ux/business-page-tabs`. Encabezado compacto (estado junto al nombre; datos y responsable; persona y canales; «Último contacto» desde la misma consulta del historial), Próximo paso como única tarjeta destacada y solapas «Historial», «Tareas», «Comunicación» y «Gestiones · Personas · Datos», con los `?section=` viejos redirigidos. «Copiar nombre para agendar» pasa a «Más acciones del negocio» (sigue visible en solo lectura). Se quitó «Resumen para retomar». El calendario de la fecha de recontacto se abre hacia arriba para no tapar «Guardar». La Ayuda y `docs/guia-de-uso.md` se actualizaron. Sin cambios de API ni permisos.

Medido sobre el negocio sintético: solapa Historial 2192 px a 1280 px y 2630 px a 390 px, sin scroll horizontal; a 390 px las solapas aparecen en y≈772 cuando Próximo paso está vacío y en y≈1057 con una tarea.

Validación local: `npm run typecheck`, `npm test` (122 archivos, 926 pruebas) y `npm run build` pasaron. Suite de navegador completa sobre base Docker descartable: 193 de 194; `commercial.e2e.ts` se detiene en el paso «CRM template», igual que con el build de `staging` en este entorno (en CI pasó con #230).

## Spec 88 — Instagram Direct por la API de Meta — cerrada: mergeada en `staging` (PR #260, `1393feb`) — 26/10/2026

- **Webhook** `GET/POST /_api/inbound/instagram`:
  - la verificación compara en tiempo constante y exige un token de 32 caracteres o más;
  - la firma es una HMAC sobre el cuerpo crudo, con un límite de 1 MiB;
  - cada evento se valida por separado, así una reacción o un aviso de lectura no hacen perder un mensaje real.
- **Mensajes del cliente:** van a `crm_inbound_messages` y se asocian por `perfil_instagram` normalizado. Con un solo negocio quedan «Por revisar»; con ninguno o con varios, en «Mensajes sin asociar» (antes «Emails sin asociar»).
- **Respuestas de Hospeda (ecos):** van a `crm_messages` como «Enviado desde Instagram de Hospeda». Las que no tienen negocio pasan al asociar el chat a mano.
- **Token:** cifrado con AES-256-GCM y cargado por un admin en Configuración → Integraciones. Se renueva todos los días bajo un advisory lock. Migración `045`.
- **Validación:**
  - en la base local: `test-instagram` tres veces; `test:inbound`, `test-communication` y `test-inbox`;
  - el CI en verde sobre `7cb4d0a`;
  - una revisión de seguridad con ojos nuevos, sin críticos y con todo corregido, salvo dos límites documentados;
  - **la prueba real de punta a punta** el 26/10/2026, con la app de Meta publicada, un túnel al CRM local y la cuenta `qaz.uor`: los mensajes del cliente se asociaron por usuario, la respuesta de Hospeda se registró como eco y la Bandeja muestra el ida y vuelta.
- Sin desplegar.
# Spec 105 block 1 review fixes — 31/10/2026: draft metadata and registration now share the exact-one-live-material attachment rule; GET size/type are checked against HEAD and stored metadata before headers; failed streams and all pre-stream exits release the per-token slot. Integration coverage verifies foreign/missing 404 equivalence, external links, `Retry-After`, journal metadata, metadata mismatches, and slot recovery after a truncated stream. `npm run typecheck`, focused Vitest (3 files / 45 tests), and disposable-DB `test-userscript-material-file.ts`, `test-userscript.ts`, and `test-communication.ts` passed. No PR or Git operations were performed. Next: review and open the staging PR through the project workflow.

## Userscript account-only activation review fixes — 02/11/2026

WhatsApp and Instagram now wait for account status before showing account-specific UI. When the account is disabled, the panel, badges, chat state, and background work are removed; a local account monitor checks every five seconds and on relevant browser events, then resumes once. Instagram keeps the account monitor while off and delays the unknown-account notice for 15 seconds. Added lifecycle and WhatsApp phone-equivalence regression coverage. Validation: the five requested Vitest files, `npm run typecheck`, and `timeout 200 npm run build:userscript` passed. No PR or Git operations were performed.

## Administración de usuarios · pase 3 · 04/11/2026

Se añadieron conteos de negocios no archivados, gestiones abiertas y tareas pendientes al listado de usuarios. La desactivación bloquea el usuario objetivo y, en una transacción, reasigna esos registros al responsable activo elegido en el diálogo, registra historial para negocios y gestiones y aplica revocaciones. Los usuarios desactivados siguen disponibles para resolver nombres en historial; las opciones operativas se filtran en cliente. Validación puntual: `npm run typecheck` y Vitest dirigido (2 archivos / 11 pruebas). No se ejecutaron integraciones DB; el script de integración requiere confirmar sus fixtures y limpieza antes de CI.

## Spec 107 PR B · revisión de hallazgos · 06/11/2026

La segunda pasada corrigió referral a Leandro en guardado de ficha, edición rápida, selector de vínculo/igualación y avisos inline; el quick edit adquiere primero todos los locks del grupo en orden; `unlinkAccount` usa la membresía post-lock; los conflictos por cambios de grupo son 409. Las expansiones bulk conservan los IDs seleccionados, incluso archivados, y comparan la membresía completa después del lock.

Regresiones añadidas en `scripts/test-commercial.ts`, `src/components/CommercialEditor.forms.spec.tsx`, `src/components/BusinessSellerGroupSection.spec.tsx` y `src/helpers/sellerGroupNotice.spec.ts`. El fixture comercial crea un usuario llamado Leandro y simula el guardado de referral de `pipeline.ts`, con dueño original distinto. Tras sembrar antes de cada suite, las seis integraciones del orden solicitado (`test:commercial`, `test:permissions`, `test:business-reassignment`, `test:user-admin`, `test:work`, `test:pipeline`), `npm run typecheck` y Vitest dirigido (3 archivos / 16 pruebas) pasan. Sin PR ni comandos Git. Próximo paso: revisar y preparar PR a `staging`.

## Spec 106 PR A · bloques 0 y 1 · 06/11/2026

Implementados el test de regresión del renombre de subtipos y su arreglo para gestiones, columnas antiguas del negocio y `crm_account_classifications`; migración 066, helper y pruebas. `npm run typecheck`, Vitest dirigido (1 archivo / 6 pruebas), la suite de migración 066, `test:communication-locks`, `test:commercial`, `test:quality`, `test:work`, `test:mcp` y `test:permissions` pasaron en la base descartable indicada, con seed antes de cada integración. MCP tiene concesión de lectura de la tabla. Escritores de ficha/importación/fusión y lectores/UI permanecen pendientes para los bloques siguientes. Sin PR ni comandos Git.

### Spec 106 PR B — escritores (2026-11-06)

La ficha comercial admite `classifications` y conserva compatibilidad legacy de `tipo`/`subtipo` editando el par de visualización; el cambio pasa por `setAccountClassifications`. La insignia usa la misma ruta mediante `updateBusinessFields`. Importación admite `verticales` (`Vertical/Subtipo; ...`) y agrega clasificaciones al actualizar negocios. Merge incluye clasificaciones en el token y une los pares, bloqueando más de ocho. Ver detalles y limitaciones en `docs/pendientes.md` y el informe externo solicitado.

### Spec 106 PR C · lectores, filtros y MCP · 06/11/2026

La proyección de Negocios deduplica verticales y subtipos compartidos, conserva el orden D1 y expone las listas correctamente en camelCase; `tipo`/`subtipo` siguen como par de visualización. MCP overview conserva buckets por vertical, agrega negocios sin clasificación y devuelve un total distinto; la descripción aclara que los conteos por vertical se solapan. El esquema restringe las reglas de categoría a `eq`/`neq`/`empty`/`not_empty`.

Ronda 2: regresiones de clasificación cubren pares duplicados, filtros con exclusiones y vacíos, multi valor, opciones, orden del detalle y lista MCP. `npm run typecheck`, `test:classifications`, `test:commercial`, `test:mcp`, `test:permissions` (617 checks), `test-search.ts` y Vitest `src/endpoints` (162) pasan; se refrescaron 17 snapshots SQL por el agregado intencional. Cada suite de integración tuvo semilla fresca sobre la DB descartable indicada. No se ejecutaron build ni browser. Sin Git/PR.

**Spec 106, bloque 5** (mensajes, material, userscript, email e historial): implementado localmente en `feat/spec-106-messages`. Rondas 1–2 completaron compatibilidad de plantillas, variables D9 y sus contextos; ronda 3 completa la relevancia del material por intersección de verticales, expone `contextVerticals` manteniendo `contextVertical`, aplica D10 («HOSPEDA» sin gestión y con varias verticales) y muestra cambios históricos como «Verticales: Alojamiento/Hotel → Alojamiento/Hotel, Gastronomía/Restaurante». Se actualizó la guía del userscript. Validación de esta ronda: typecheck, Vitest focalizado, `src/content userscript src/components/CommercialPanel*`, e integraciones `test:userscript`, `test:communication` y `test:classifications`, cada una con seed descartable nuevo. Próximo paso: revisión y PR a `staging`, luego CI.

### Spec 106 · bloque 6 · loader y documentación

La implementación de spec 106 está completa en código: `scripts/load-account-classifications.mjs` hace dry run por defecto y aplica de forma aditiva e idempotente con journal por negocio; se agregó su integración y paso de CI. Se actualizaron contratos de importación, mapa técnico y decisiones estables. La validación se registra en el informe de bloque 6. Pendiente: PR/CI, deploy solicitado por el propietario y runbook §13 ejecutado por el operador solo tras aprobación explícita del propietario.

Ronda 2 del loader: apply ahora bloquea y relee cada negocio, recalcula el conjunto aditivo dentro de una transacción por negocio y verifica que las filas existentes sobrevivan por id. Las filas raw que cambiaría la normalización requieren revisión manual. La suite agrega regresiones de concurrencia, validación de subtipos, salidas por candidato, rollback, idempotencia e inmutabilidad del dry run. `npm run typecheck`, `test:load-account-classifications` y `test:classifications` pasan con semillas descartables frescas. Informe: `/tmp/claude-1000/-home-qazuor-projects-WEBS-hospeda-crm/f3af7595-e6c6-42c4-b2eb-42596eb79971/scratchpad/codex/s106f2-report.md`.

Ronda 3: el CLI delega a `scripts/lib/accountClassificationLoader.mjs`; el planner puro produce los mismos resultados y conjunto final para dry run y apply bajo lock. La carga rechaza IDs numéricos duplicados, marca como fallo cualquier desajuste de copia de pantalla de los negocios de entrada y reemplaza los resultados planeados por fallidos ante errores de lectura. Se cubren conflictos entre candidatos, negocios fusionados bajo lock y rollback si se detecta pérdida de filas. Typecheck, `test:load-account-classifications` y `test:classifications` pasan con semillas descartables frescas. Informe: `/tmp/claude-1000/-home-qazuor-projects-WEBS/hospeda-crm/f3af7595-e6c6-42c4-b2eb-42596eb79971/scratchpad/codex/s106f3-report.md`.
### Spec 108 PR A · conexión MCP y diagnóstico · 07/11/2026

Implementado localmente en `feat/spec-108-connection`: gate Origin limitado a `/mcp`, logs seguros, errores MCP clasificados, manifiesto único de nueve tablas, diagnóstico admin en Configuración y documentación de conexión actualizada. La fecha de emisión se deriva de `crm_mcp_credentials.created_at` para refresh tokens, sin migración. El 07/11 se completaron los grants faltantes del lector en producción según el estado comunicado por el propietario; este trabajo local no valida producción.

Validación: `npm run typecheck` PASS; `npx vitest run src/content src/server src/components/McpDiagnostics.spec.tsx` PASS (15 archivos, 130 pruebas); `src/server/mcp/safe.spec.ts` incluido. `npm run db:seed:test` y `npm run test:mcp` PASS en PostgreSQL descartable, con semilla fresca antes de la suite; mantiene 5 herramientas y cubre preflight, aislamiento de Origin, logs saneados, diagnóstico y grants faltantes. No se ejecutaron build, browser ni Vitest completo. Próximo paso: revisión del diff y PR a `staging`; no se verificó producción ni se completó la conexión real de ChatGPT.
# Spec 108, PR B + PR C reagrupados — herramientas MCP de lectura

Implementación local en `feat/spec-108-read-tools`: contratos paginados, búsqueda, lectura de negocios/gestiones, catálogos, grants por columna para `users` y diagnóstico. La búsqueda comparte la normalización acento-insensible y usa cursor compuesto para resultados de tipos distintos. `crm_commercial_journal` no tiene enlace a gestión; la ficha de gestión sólo devuelve eventos cuyo metadata lo referencia. La cuenta no ofrece una razón DNC explícita, por lo que se omite `doNotContactReason`.

Validación: `npm run typecheck` PASS; `npx vitest run src/server` PASS (109 tests); `npm run db:seed:test` PASS en PostgreSQL descartable; `npm run test:mcp` PASS tras seed fresco. Informe: `/tmp/claude-1000/-home-qazuor-projects-WEBS/hospeda-crm/f3af7595-e6c6-42c4-b2eb-42596eb79971/scratchpad/codex/s108b-report.md`. Próximo paso: revisión antes de abrir PR a `staging`.
### Spec 108 PR B · tercera revisión · 08/11/2026

- Corregidos cursores numéricos en las herramientas de páginas y el cursor compuesto solo en búsqueda; `crm_list_businesses` ahora conserva la fila `limit + 1` para producir `nextCursor`. El journal de gestiones usa `lead_journal`, keyset descendente, límites de texto de 500 caracteres y marca `untrusted`; el manifiesto/diagnóstico incluyen sus columnas requeridas.
- Ficha y listas de gestión reutilizan la clasificación real de etapa; clasificación desconocida queda `null`. Búsqueda/lista manejan cada teléfono por separado con claves argentinas, formatos de Instagram, tokens AND, ciudad y `ñ ≠ n`. Contratos exponen claves camelCase y catálogos omiten inactivos por defecto.
- `users.email` está permitido en el GRANT lector y se usa para resolver responsables por FK exacta. No se devuelve la dirección; los teléfonos y datos de actor permanecen sin grant.
- Validación final: `npm run typecheck`; `npx vitest run src/server` (109); seed fresco y `npm run test:mcp` (PASS). Las regresiones de integración recorren todas las herramientas paginadas contra conteos directos. Sin build, commit ni PR. La ronda 3 registró el resultado vigente; no hubo cambios de GRANT.

### Spec 108 PR C · agenda, comunicación y métricas · 08/11/2026

Implementación local en `feat/spec-108-agenda-comms`: se agregaron `crm_list_tasks`, `crm_business_communication` y `crm_metrics`, con lecturas por `read()` (pool lector), validación de parámetros, páginas y respuestas de negocio fusionado/eliminado. Agenda usa fecha de Argentina; comunicación combina mensajes no borrador, respuestas registradas y mensajes entrantes, con texto limitado y `untrusted:true`; métricas devuelven solo conteos.

Segunda ronda: se confirma la decisión del propietario del 07/11: `users.email` está permitido para resolver responsables y actores, pero no se emite en ninguna herramienta. Los owners se resuelven por nombre; los IDs solo se devuelven donde forman parte del contrato de negocio/gestión. Actores de comunicación se resuelven por nombre o quedan `null`. La integración enumera todas las herramientas desde `listTools`, exige una invocación fixture por herramienta y busca correos distintivos en todas las salidas. El manifiesto ya no repite tablas y tiene un test de unicidad; el runbook SQL deja una concesión por tabla.

Validación de ronda 2: typecheck, Vitest dirigido y `test:mcp` pasaron sobre DB descartable. Informe de ronda 3 reemplaza el detalle vigente; sin build, navegador ni operaciones Git.

Tercera ronda: se corrigen estados de comunicación no probatorios, mensajes anulados/cancelados, fechas de métricas ART, adjuntos del formato del escritor, emails del staff en prosa, archivados/etapas en métricas, joins FK exactos, orden/fechas de agenda y tope de 60 KB. La política de privacidad usa `users.email` ya concedido; no se agregan columnas ni GRANT. Cobertura nueva incluye firmas y citas, emails cliente conservados, estado/cursor de comunicación, adjunto real, límites de métricas y fecha UTC/ART. Validación final: `npm run typecheck` PASS; Vitest dirigido PASS (17 archivos, 120 pruebas); seed fresco y `npm run test:mcp` PASS. Informe: `/tmp/claude-1000/-home-qazuor-projects-WEBS/hospeda-crm/f3af7595-e6c6-42c4-b2eb-42596eb79971/scratchpad/codex/s108c3-report.md`. Próximo paso: revisar cambios y preparar PR a `staging`; no se ejecutaron operaciones Git.

### Spec 108 en producción · 08/11/2026

Fase 1 del MCP para ChatGPT (solo lectura) integrada en `staging` con #366 (spec), #367 (conexión y diagnóstico), #368 (búsqueda, gestiones, historial y catálogos) y #369 (agenda, comunicación y métricas); promovida a `main` con #370 (merge `4f8fb20`) y desplegada por Coolify: contenedor nuevo sano, `/_api/health/ready` 200, `/mcp` 401 sin token, preflight de ChatGPT 204 y diagnóstico admin disponible.

Con aprobación del propietario: respaldo previo `~/backups/hospeda-crm/pre-spec108-20261108-181544.dump`, ensayo de GRANTs en transacción revertida y aplicación posterior de los GRANTs por columna del runbook de [MCP](crm-mcp.md). Verificado: columnas esperadas por tabla, sin acceso a `users.phone`, `users.sender_email` ni `lead_journal.actor_email`, y 0 privilegios de escritura. Sin migraciones.

Pendiente: conexión real desde ChatGPT por el propietario y spec de fase 2 (escritura con confirmación).
## Spec 108 — conexión real desde ChatGPT · 09/11/2026

Hotfixes a `main` con aprobación del propietario, con back-merge a `staging`: #372 (`Referrer-Policy: same-origin` en la pantalla de consentimiento OAuth; con `no-referrer` Chrome mandaba `Origin: null` en el POST y el servidor lo rechazaba) y #374 (`form-action` de la CSP incluye los orígenes de `CRM_MCP_REDIRECT_URIS`; Chrome bloqueaba en silencio la redirección a chatgpt.com). Back-merges #373 y #375. El propietario conectó ChatGPT y una consulta real devolvió números verificados contra la base. La fase 2 (herramientas de escritura) quedó diferida por decisión del propietario.

## Spec 109 — «Mis estadísticas» · 10/11/2026

En `staging`: #376 (spec), #377 (`GET /_api/my_stats`, solo los datos del usuario de la sesión; entrada estricta, `responsible` → 400), #378 (página `/my-stats`, navegación, paleta, refresco en vivo) y el PR de guía. Cada contacto real cuenta una vez: una actividad ligada a un mensaje, una entrada registrada como respuesta y la actividad que deja una respuesta al resolver tareas se cuentan por su mensaje o respuesta. Los envíos se fechan al completarse.

Validación: `test:my-stats` (nuevo, en CI) con números esperados armados a mano y regresiones comprobadas en rojo; Vitest focalizado; Playwright `my-stats`, `command-palette`, `permissions` y `visual-navigation` (12) local; CI verde en #377 y #378. En el celular la entrada va en «Más» para que la barra inferior siga en una fila. Pendiente: medir el endpoint con un volumen como el de producción y la promoción a `main`.
