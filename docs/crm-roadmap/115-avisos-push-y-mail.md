# Spec 115 — Avisos como notificación del sistema y por mail

Estado: **implementada** en `staging` (08/12/2026, PRs #444 a #447 y el de cierre); falta el smoke manual de §7.4 antes de promover a `main`. Tipo: cambio de producto en el CRM con migración nueva (**087**), dependencia nueva (`web-push`), un service worker, endpoints nuevos y dos procesos en el servidor. Respeta `AGENTS.md` (permisos del lado del servidor, cada acción con loading y bloqueo de doble envío, nunca reenviar solo un envío de resultado incierto, nunca mandar mails reales desde una base de desarrollo o de prueba) y `docs/decisiones.md` (siempre el camino más simple para el vendedor). Continúa la [spec 111](111-rediseno-flujo-de-venta.md) (avisos dentro del CRM, D24: «avisos por mail» fuera de alcance, spec aparte) y cierra el pendiente «Avisos por mail» de `docs/pendientes.md` (decisión del 02/12/2026).

## 1. Problema

1. Los avisos existen solo dentro del CRM, arriba de todo en Inicio. Un vendedor que no tiene el CRM abierto no se entera de que un negocio le respondió, de que el admin le asignó una tarea o de que le confirmaron una venta.
2. En el celular el CRM no es instalable (no hay manifest ni service worker), así que no puede mostrar notificaciones del sistema.
3. Los avisos diarios («Tenés tareas para hoy», «Una tarea se venció») se crean recién cuando el vendedor abre Inicio. Si no lo abre, no existen.
4. La pantalla de Configuración promete «Los avisos por mail llegan más adelante» desde la spec 111.

## 2. Objetivos y no objetivos

### Objetivos

1. Cada aviso llega como **notificación del sistema** a todos los dispositivos donde el vendedor la activó: Android y computadora (Chrome, Edge, Firefox, Safari en Mac) aunque el CRM esté cerrado; iPhone cuando el CRM está agregado a la pantalla de inicio (iOS 16.4 o más nuevo). Tocarla abre el aviso y lo marca leído.
2. Un aviso que sigue **sin leer a las 2 horas** llega **por mail**. Si ese momento cae entre las 21:00 y las 08:00 (hora de Argentina), el mail sale a las 08:00.
3. A las **08:00** el CRM crea los avisos diarios de cada usuario activo (y manda su notificación) y manda **un resumen por mail** con las tareas de hoy, las vencidas y los avisos sin leer. Sin nada para contar, no hay mail.
4. El vendedor elige por tipo de aviso y por canal: «En el CRM», «Notificación» y «Mail». Todo arranca prendido.
5. Nada sale de una base de desarrollo o de prueba: sin las variables de producción, los procesos no mandan nada.

### No objetivos

- App nativa, caché offline o modo sin conexión. El service worker solo maneja push y clic.
- WhatsApp, SMS u otros canales.
- Avisos nuevos (tipos nuevos de evento) o cambios en cuándo se crea cada aviso hoy, salvo los diarios (§5.6).
- Agrupar varias notificaciones en una o resumir más de una vez por día.
- Notificaciones para el admin sobre la operación del equipo (el admin recibe los mismos avisos que cualquier usuario, si tiene tipos que le correspondan).
- Seguimiento de aperturas o clics del mail de aviso.
- Trabajo solo de accesibilidad (diferido por el propietario).

## 3. Hallazgos

Verificado en `origin/staging` (`5ed0188f`, 08/12/2026; migraciones hasta la 086).

### 3.1 Avisos

- Tabla `crm_notices` (`migrations/070_spec111_business_workflow.sql:68-79`): `id bigserial`, `user_email` (FK `users(email)`, cascade), `kind` (CHECK con los 10 tipos, ampliado en `077_referral_mode.sql:109-110` y `079_hospeda_integration.sql:201-202`), `account_id`, `title`, `body`, `link`, `day`, `read_at`, `created_at`. Índices: `crm_notices_unread (user_email, created_at DESC) WHERE read_at IS NULL` y único `crm_notices_daily (user_email, kind, day)` para los diarios. No hay columnas de entrega.
- Preferencias: `users.notice_preferences jsonb NOT NULL DEFAULT '{}'` (070:84); clave ausente = prendido.
- `createNotice(executor, {userEmail, kind, accountId, title, body, link, day})` (`src/helpers/notices.ts:48`) es el **único** punto de creación. Corre **dentro de la transacción de quien lo llama** y devuelve `null` si el tipo está apagado. Lo llaman `business_status_POST.ts`, `work.ts`, `businessReferral.ts`, `businessRequests.ts`, `businessWorkflow.ts`, `dataQualityService.ts`, `hospedaLinkDecide.ts`, `inboundNotice.ts`, `sellerPayouts.ts` y `updateBusinessFields.ts`.
- `ensureDailyNotices(executor, {userEmail, today})` (`notices.ts:65`) crea los diarios; hoy lo llaman solo `GET /_api/notices` y `GET /_api/home`.
- `GET|POST /_api/notices` (`src/endpoints/notices.ts`, esquema en `notices.schema.ts:10-14`, `discriminatedUnion('action')` estricta): `read` (ids), `read_all`, `preferences` (`z.record(z.enum(noticeKinds), z.boolean())`, se mezcla con `notice_preferences || $json`).
- Links de aviso: rutas relativas del SPA (`/tasks`, `/accounts/:id`, `/inbox?account=…&inbound=…`, `/earnings/mine`) o `null`.
- Cliente: `NoticeList` en Inicio (`src/pages/home.tsx:58`); la query de Inicio se refresca cada 120 s (`useNavigationBadges.ts:31`). Configuración → Avisos: `Notices()` en `src/pages/user-settings.tsx`, una columna «En el CRM».
- Tipos y textos: `noticeKinds` y `noticeKindLabels` (`src/helpers/workflowCatalogs.ts:19-25`).

### 3.2 Mail con Brevo

- No hay un módulo compartido. Tres envíos por `fetch` a `https://api.brevo.com/v3/smtp/email` con header `api-key`: recuperación de contraseña (`src/endpoints/auth/passwordRecoveryEmail.ts:8-19`), mensajes del CRM con `email_outbox` (`src/helpers/communicationService.ts:457-471`) e invitaciones (`src/endpoints/settings_save_POST.ts:54-110`).
- Remitente: `app_settings` `brevo_sender_name`, `brevo_sender_email`, `brevo_reply_to_email` (por defecto «Hospeda» y `notificaciones@hospeda.com.ar`). Diseño: `buildHospedaEmailHtml` y `buildHospedaEmailText` (`src/helpers/hospedaEmailLayout.tsx`).
- Variables: `BREVO_API_KEY`, `PUBLIC_APP_URL`. En desarrollo `BREVO_API_KEY` es vacía (`scripts/local/lib.mjs:243-257`); en CI es un valor de relleno.
- Antecedente de envío incierto: `email_outbox` reclama antes de enviar y marca `unknown` sin reenviar.

### 3.3 Procesos en el servidor

- Todo en `src/server/index.ts`: `setInterval` con `unref()`, cada uno con su variable de encendido, y paradas en `createShutdown`. Bloqueos con `pg_advisory_xact_lock` / `pg_try_advisory_lock`; sin elección de líder.
- Producción: un solo contenedor en Coolify, pero el diseño tiene que tolerar dos procesos (reinicios superpuestos en un deploy).

### 3.4 PWA

- No hay manifest, service worker ni íconos de 192/512 (`public/` tiene favicons y `apple-touch-icon.png`). `index.html` ya tiene `theme-color` y `viewport-fit=cover`.
- `src/server/staticAssets.ts`: `serveStatic` desde `dist/` (Vite copia `public/`); solo `/assets/*` es inmutable; un archivo con extensión que no existe devuelve 404.
- CSP en modo solo reporte (`src/server/security.ts:10-29`), ya con `worker-src 'self' blob:`. `originGuard` acepta los POST del mismo origen, incluido el `fetch` del service worker.
- Sesiones por cookie, varias por usuario (`sessions`, sin único por usuario).

## 4. Decisiones (propietario, 08/12/2026)

| # | Decisión |
|---|---|
| D1 | Canal principal: Web Push con PWA mínima. Respaldo: mail por Brevo. |
| D2 | El mail de un aviso sale a las **2 horas** de creado si sigue sin leer. Ventana nocturna: si las 2 horas vencen entre las 21:00 y las 08:00 de Argentina, sale a las 08:00. La notificación no tiene ventana nocturna: sale al momento. |
| D3 | Configuración → Avisos con tres columnas por tipo: «En el CRM», «Notificación», «Mail» (respeta la decisión del 02/12). |
| D4 | Las columnas nuevas arrancan **prendidas** para todos los tipos. |
| D5 | Los dos diarios no mandan mail propio: van en el **resumen de las 08:00**, que tiene su fila «Resumen de las 8» con solo «Mail». |
| D6 | El resumen trae tareas de hoy, tareas vencidas y los avisos sin leer de los otros tipos. Sin nada para contar, no sale. |
| D7 | Dependencia `web-push` (VAPID). |
| D8 | Tocar la notificación abre el link del aviso y lo marca leído. |
| D9 | Sin caché offline; el service worker solo maneja push y clic. |
| D10 | Cada suscripción queda atada a la sesión que la creó: cerrar sesión o que la sesión venza corta las notificaciones de ese dispositivo (computadoras compartidas). |
| D11 | Los avisos diarios salen como notificación solo cuando los crea el proceso de las 08:00. Si el vendedor abre el CRM antes y se crean en ese momento, ya los está viendo: no hay notificación. |
| D12 | Además de `NOTICE_DELIVERY_ENABLED=1`, los procesos solo mandan si el host de `PUBLIC_APP_URL` está en `NOTICE_DELIVERY_HOSTS` (por defecto `crm.hospeda.com.ar`). Un staging con una copia de producción no manda nada aunque tenga la clave de Brevo. |

## 5. Diseño

### 5.1 Datos (migración `087_notice_delivery.sql`)

```sql
-- Per-channel preferences, same shape as notice_preferences (kind -> boolean, missing = on).
ALTER TABLE users
  ADD COLUMN notice_push_preferences jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN notice_email_preferences jsonb NOT NULL DEFAULT '{}';

-- Delivery state. Rows created before this migration have email_due_at NULL (never mailed) and are older than the push window (never pushed).
ALTER TABLE crm_notices
  ADD COLUMN push_claimed_at timestamptz,
  ADD COLUMN pushed_at timestamptz,
  ADD COLUMN email_due_at timestamptz,
  ADD COLUMN email_claimed_at timestamptz,
  ADD COLUMN emailed_at timestamptz,
  ADD COLUMN email_failed_at timestamptz,
  ADD COLUMN email_attempts smallint NOT NULL DEFAULT 0;
-- Existing notices are already delivered as far as push goes; the partial index starts empty.
UPDATE crm_notices SET pushed_at = created_at WHERE pushed_at IS NULL;
CREATE INDEX crm_notices_push_pending ON crm_notices (created_at) WHERE pushed_at IS NULL;
CREATE INDEX crm_notices_email_due ON crm_notices (email_due_at) WHERE emailed_at IS NULL AND email_failed_at IS NULL AND email_due_at IS NOT NULL;

-- The live trigger (070:91) is FOR EACH STATEMENT and fires even when an UPDATE touches 0 rows: the sweeps would bump
-- crm_live_version:work every 30 s and every client would refetch its tasks. Only user-visible columns bump it now.
DROP TRIGGER crm_notices_live ON crm_notices;
CREATE TRIGGER crm_notices_live AFTER INSERT OR DELETE ON crm_notices FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');
CREATE TRIGGER crm_notices_live_update AFTER UPDATE OF read_at, title, body, link, kind, account_id, day ON crm_notices FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');

-- One row per device that accepted notifications.
CREATE TABLE crm_push_subscriptions (
  id bigserial PRIMARY KEY,
  user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  -- The session that turned it on: logging out deletes the session and, with it, the subscription.
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  failure_count smallint NOT NULL DEFAULT 0
);
CREATE INDEX crm_push_subscriptions_user ON crm_push_subscriptions (user_email);

-- The 08:00 summary, one per user and Argentina day (claim before sending).
CREATE TABLE crm_notice_digests (
  user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  day date NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  failed_at timestamptz,
  PRIMARY KEY (user_email, day)
);
```

- Backfill mínimo: `pushed_at = created_at` en los avisos existentes (un solo bump del trigger durante la migración). Su `email_due_at` queda nulo, así que tampoco reciben mail. El deploy no manda una ola de notificaciones ni de mails.
- El reemplazo del trigger mantiene el comportamiento visible: crear, borrar o leer un aviso sigue refrescando a los clientes; marcar entregas no.
- Regenerar `src/helpers/schema.tsx` con las columnas y tablas nuevas, y revisar el plugin snake↔camel en `db.tsx` (no hay nombres con dígitos).
- Claves de `notice_email_preferences`: los 8 tipos no diarios más `daily_summary`. Las de `notice_push_preferences`: los 10 tipos.

### 5.2 Preferencias (`src/helpers/notices.ts`)

- Nuevo tipo `NoticeChannel = 'crm' | 'push' | 'email'`. `crm` es la columna actual `notice_preferences`.
- `EMAIL_NOTICE_KEYS` = tipos no diarios + `'daily_summary'`; `DAILY_NOTICE_KINDS = ['tasks_today','task_overdue'] as const`.
- `loadNoticeChannelPreferences(executor, {userEmail})` → `{crm, push, email}` (cada una con `parseNoticePreferences`; la de mail acepta también `daily_summary`). Leer con `::text` como `loadNoticePreferences`.
- `isChannelEnabled({preferences, channel, key})`: clave ausente = prendido.
- `createNotice` agrega al INSERT `email_due_at = noticeEmailDueAt({createdAt: new Date()})` cuando el tipo no es diario (para los diarios queda `NULL`; el desfase de segundos con el `now()` de la transacción es tolerable). Suma un parámetro opcional `push?: boolean` (por defecto `true`): con `false` inserta `pushed_at = now()` y el aviso nunca sale como notificación.
- `ensureDailyNotices` suma `push?: boolean` (por defecto `false`) y lo pasa a `createNotice`. `GET /_api/notices` y `GET /_api/home` no cambian (sin notificación, D11); solo el proceso de las 08:00 lo llama con `push: true`.

### 5.3 Cuándo sale el mail (`src/helpers/noticeSchedule.ts`, puro)

```ts
/** When the email fallback of a notice is due: created + 2 h, moved to 08:00 Argentina when it lands in 21:00–07:59. */
export function noticeEmailDueAt({createdAt}:{createdAt:Date}):Date
```

- `t = createdAt + 2 h`. Hora local de Argentina de `t` (usar `CRM_TIME_ZONE` de `workDates.ts`): si es `>= 21`, devuelve las 08:00 del día siguiente; si es `< 8`, las 08:00 del mismo día; si no, `t`. Construir el instante con `argentinaInstant('YYYY-MM-DDT08:00')`; para el día siguiente, exportar `addDays` de `workDates.ts` (hoy es local al módulo).
- Ejemplos (hora de Argentina): creado 10:15 → 12:15; 18:59 → 20:59; 19:00 → 08:00 del día siguiente; 23:30 → 08:00 del día siguiente (el día de `t`, 01:30); 05:00 → 08:00 del mismo día; 06:30 → 08:30.

### 5.4 Envío de notificaciones (`src/helpers/noticePush.ts`)

- Configuración: `pushConfig()` lee `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (por defecto `mailto:notificaciones@hospeda.com.ar`); devuelve `null` si falta alguna clave. `webpush.setVapidDetails(subject, publicKey, privateKey)` una vez.
- Proceso `runNoticePushSweep({now})`, cada **30 s** desde `src/server/index.ts`, solo con `noticeDeliveryAllowed()` (§5.5, D12) y `pushConfig()` presente:
  1. Reclamar (transacción corta): `UPDATE crm_notices SET push_claimed_at=now() WHERE id IN (SELECT id FROM crm_notices WHERE pushed_at IS NULL AND read_at IS NULL AND created_at > now() - interval '10 minutes' AND (push_claimed_at IS NULL OR push_claimed_at < now() - interval '2 minutes') ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING …`.
  2. Fuera de la transacción, por aviso: si el usuario está desactivado (`users.deactivated_at IS NOT NULL`) o tiene `push` apagado para ese tipo, marcar `pushed_at=now()` sin enviar. Si no, mandar a cada `crm_push_subscriptions` del usuario **cuya sesión siga vigente** (`JOIN sessions ON sessions.id = session_id AND sessions.expires_at > now()`) con `webpush.sendNotification(sub, payload, {TTL: 3600, urgency: 'high', topic: <id en base64url, máx. 32>, timeout: 10000})`.
  3. Respuesta 404 o 410: borrar la suscripción. Otro error: `failure_count += 1` (y borrar al llegar a 10). Éxito: `last_success_at=now()`, `failure_count=0`.
  4. Marcar `pushed_at=now()` siempre (un intento por aviso; la notificación vieja no sirve).
- Payload (JSON, < 3 KB): `{id, title, body, link}`. `title` recortado a 120 caracteres y `body` a 200.
- Solo se aceptan endpoints de servicios de push conocidos (FCM, Mozilla, Apple, WNS; `src/helpers/pushEndpoint.ts`), al suscribir y antes de cada envío: el servidor hace un POST a cada endpoint guardado (SSRF).
- Un aviso de más de 10 minutos que nunca se mandó (proceso caído) no se manda.
- Reclamo vencido (proceso que murió a mitad): se vuelve a reclamar a los 2 minutos. Puede repetir una notificación ya entregada; el `topic` y el `tag` por id hacen que el dispositivo la reemplace en lugar de mostrar dos.
- Antes del `UPDATE` de reclamo, un `SELECT` barato confirma que hay pendientes (el trigger ya no se dispara por columnas de entrega, pero se evita trabajo inútil).

### 5.5 Mail de respaldo (`src/helpers/noticeEmail.ts`)

- `sendNoticeEmail({to, subject, bodyHtml, bodyText})`: `fetch` a Brevo como `passwordRecoveryEmail.ts`, timeout 15 s, remitente de `app_settings`, diseño `buildHospedaEmailHtml` / `buildHospedaEmailText`. Recibe `fetch` inyectable (por defecto `globalThis.fetch`) para los tests. Devuelve `{status: 'sent' | 'retryable' | 'uncertain' | 'failed'}`:
  - `sent`: 2xx.
  - `retryable`: 429 o 503 recibidos, o un error de `fetch` cuyo `error.cause.code` prueba que el pedido no salió (`ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ENETUNREACH`).
  - `uncertain`: timeout, conexión cortada después de conectar (`ECONNRESET`, `UND_ERR_SOCKET`) u otro 5xx.
  - `failed`: otro 4xx.
- Contenido del mail de un aviso: asunto = `title`; cuerpo = `body`, botón «Abrir en el CRM» (`PUBLIC_APP_URL + link`, o `/` sin link) y pie «Te llegó porque no lo viste en 2 horas. Elegí qué te llega por mail en Configuración → Avisos» con link a `/settings`.
- Proceso `runNoticeEmailSweep({now})`, cada **5 min**, solo con `NOTICE_DELIVERY_ENABLED=1`, `BREVO_API_KEY`, `PUBLIC_APP_URL` y el host de `PUBLIC_APP_URL` en `NOTICE_DELIVERY_HOSTS` (D12; `noticeDeliveryAllowed()` en `src/helpers/noticeDelivery.ts`, compartida por el push, el mail y el resumen; la fase 2 la sacó de `noticeEmail.ts` para que el push no dependa del módulo de mail):
  1. Primero, los reclamos vencidos (`email_claimed_at < now() - interval '10 minutes'` sin `emailed_at`): un proceso murió entre el envío y la marca, así que el resultado es incierto → `email_failed_at=now()` y una línea de log. **No se reclaman de nuevo** (regla de `AGENTS.md`, como `email_outbox` con `unknown`).
  2. Reclamar como en §5.4 sobre `email_due_at <= now() AND email_due_at >= now() - interval '96 hours' AND emailed_at IS NULL AND email_failed_at IS NULL AND email_claimed_at IS NULL AND read_at IS NULL AND email_attempts < 3`, `LIMIT 50`.
  3. Por aviso: usuario desactivado o `email` apagado para el tipo → `email_failed_at=now()` (no se manda nunca). Si no, `sendNoticeEmail`.
  4. `sent` → `emailed_at=now()`. `retryable` → `email_attempts += 1`, limpiar el reclamo (`email_claimed_at=NULL`); al tercer intento, `email_failed_at=now()`. `uncertain` o `failed` → `email_failed_at=now()` **sin reintentar** (regla de `AGENTS.md` para envíos de resultado incierto).
  5. Releer `read_at` justo antes de enviar: si se leyó entre el reclamo y el envío, no se manda (y se limpia el reclamo con `emailed_at` nulo y `email_failed_at=now()`, para que no vuelva a entrar).

### 5.6 Proceso de las 08:00 (`src/helpers/noticeDigest.ts`)

- `runMorningNotices({now})` desde el mismo tick de 5 min. Corre si la hora de Argentina está entre las **08:00 y las 11:59** (después se saltea: un resumen tardío no sirve) y si todavía no corrió ese día en este proceso (memoria) — la base evita duplicados igual.
- Para cada usuario activo (`deactivated_at IS NULL`) con tareas pendientes o avisos sin leer:
  1. `ensureDailyNotices(db, {userEmail, today, push: true})`: crea los diarios (el índice único evita duplicados). Esos avisos entran en el proceso de §5.4 y salen como notificación si su `push` está prendido.
  2. Si `email.daily_summary` está prendido: `INSERT INTO crm_notice_digests (user_email, day) … ON CONFLICT DO NOTHING RETURNING`; sin fila devuelta, ya se reclamó. Armar el resumen y enviarlo con `sendNoticeEmail`; `sent` → `sent_at`; cualquier otro resultado → `failed_at` (no se reintenta el resumen).
- Los usuarios se procesan **en serie** (un mail a la vez, para no pasar el límite de Brevo). La marca en memoria de «ya corrió hoy» se fija **al terminar** el recorrido completo: si falla a mitad, el próximo tick sigue (las filas de `crm_notice_digests` evitan repetir a los que ya recibieron). Una fila reclamada por un proceso que murió antes de enviar queda sin `sent_at` y no se reintenta (resultado incierto).
- El resumen depende solo de `email.daily_summary`, no del interruptor «En el CRM» de los diarios: trae las tareas aunque el vendedor haya apagado esos avisos dentro del CRM.
- Contenido: asunto «Tu día en Hospeda: N tareas para hoy» (o «Tu día en Hospeda» si no hay tareas de hoy); secciones «Para hoy» (hasta 20 tareas: título y negocio), «Vencidas» (hasta 20, con la fecha), «Avisos sin leer» (hasta 20, de los tipos no diarios **con mail prendido** para ese usuario, más recientes primero) y botón «Abrir el CRM». Sin tareas de hoy, vencidas ni avisos sin leer, no se crea la fila ni se manda.
- Los avisos que salen en el resumen no cambian su estado: si después vencen sus 2 horas y siguen sin leer, igual reciben su mail (es la decisión D6; el resumen recuerda, no reemplaza).

### 5.7 Endpoints

| Método y ruta | Archivo | Entrada (Zod, `.strict()`) | Salida |
|---|---|---|---|
| `GET /_api/notices` | `notices.ts` (cambia) | — | agrega `channels: {push: Record<kind, boolean>, email: Record<emailKey, boolean>}` |
| `POST /_api/notices` acción `channel_preferences` | `notices.ts` (nueva acción) | `{action, channel: 'push' \| 'email', preferences: record}`; `push` acepta los 10 tipos, `email` los 8 no diarios y `daily_summary` | `{channels}` |
| `GET /_api/push/config` | `push.ts` (nuevo) | — | `{enabled: boolean, publicKey: string \| null}` |
| `POST /_api/push/subscribe` | `push.ts` | `{endpoint: url https, keys: {p256dh: base64url, auth: base64url}, userAgent?: string ≤ 300}` | `{ok: true}` |
| `POST /_api/push/unsubscribe` | `push.ts` | `{endpoint}` | `{ok: true}` |

- Todos exigen sesión (`getServerUserSession`). `subscribe` hace upsert por `endpoint` y **reasigna** la fila al usuario y a la sesión actuales (un dispositivo compartido notifica solo al último que la activó). `unsubscribe` borra solo si la fila es del usuario actual.
- El cliente llama `subscribe` en cada carga de la app cuando el permiso ya está concedido y existe una suscripción del `PushManager`: así la fila sigue a la sesión vigente después de volver a entrar.
- **Decisión del propietario (08/12/2026), navegador compartido:** el cliente guarda en `localStorage` (`hospeda-crm:push-owner`) el mail de quien activó las notificaciones en ese navegador, y solo las sesiones de esa persona reenvían la suscripción. Otro usuario que entra en el mismo navegador ve «Activar notificaciones» y no recibe nada hasta activarlas él (eso lo deja como nuevo dueño). Desactivar, cerrar sesión o una clave VAPID vieja borran el dueño.
- `push.schema.ts` con las funciones del cliente, como el resto de los endpoints; registrar las rutas a mano en `src/server/app.ts`.
- Cerrar sesión (`src/endpoints/auth/logout_POST.ts` borra la fila de `sessions`): la cascada de `session_id` borra la suscripción en el mismo request, sin depender del cliente. Una sesión vencida deja de recibir por el filtro de `expires_at` (§5.4) y su fila se borra cuando `getServerUserSession` limpia las sesiones vencidas. Además, `logout()` (`src/helpers/useAuth.tsx:139`) llama `PushManager.unsubscribe()` sin esperar (si falla, no frena la salida). El cierre de sesión desde otra pestaña (`authSync.ts`) queda cubierto por la cascada (D10).

### 5.8 PWA y service worker

- `public/manifest.webmanifest`: `name` «Hospeda CRM», `short_name` «Hospeda», `start_url` `/`, `display` `standalone`, `theme_color` `#3AA7D9`, `background_color` `#ffffff`, `lang` `es`, íconos 192 y 512 (`purpose: any maskable`) generados desde el logo actual. `<link rel="manifest">` en `index.html`.
- `public/sw.js` (JS plano, sin bundling):
  - `push`: parsear el JSON y `self.registration.showNotification(title, {body, tag: 'notice-' + id, data: {id, link}, icon: '/icon-192.png', badge: '/icon-192.png'})`.
  - `notificationclick`: cerrar la notificación; `fetch('/_api/notices', {method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'}, body: JSON.stringify({json: {action: 'read', ids: [id]}})})` (el endpoint lee SuperJSON: un JSON plano se rechaza), en paralelo con la apertura y dentro de `waitUntil`; solo se abren links del propio CRM (otro origen → `/`); enfocar una pestaña del CRM y mandarle `postMessage({type: 'notice-open', link})` para que la app cambie de pantalla con su router (navegarla desde el worker recarga la página y pierde lo escrito), o `clients.openWindow(link || '/')` si no hay ninguna.
  - `install` → `skipWaiting()` y `activate` → `clients.claim()`: toma control de las pestañas abiertas al momento (sin `fetch` handler no cambia nada más).
  - Sin `fetch` handler (D9).
- Servir `/sw.js` con `Cache-Control: no-cache` y `/manifest.webmanifest` con `Content-Type: application/manifest+json` en `cacheHeadersMiddleware` (`staticAssets.ts:12`), en una rama nueva **antes** del retorno temprano que respeta un `Cache-Control` ya puesto (mismo patrón que `/userscripts/`).
- Registro: `src/helpers/pushClient.ts` registra `/sw.js` al cargar la app solo si el permiso ya está concedido, y al tocar «Activar».

### 5.9 Configuración → Avisos (`src/pages/user-settings.tsx`)

- Bloque «Notificaciones en este dispositivo», arriba de la tabla. Estados:
  - Servidor sin push (`enabled: false`): no se muestra el bloque.
  - Navegador sin soporte: «Este navegador no muestra notificaciones.»
  - iPhone/iPad sin instalar (iOS y `navigator.standalone !== true`): «En iPhone, primero agregá el CRM a la pantalla de inicio: tocá Compartir y después "Agregar a inicio". Abrilo desde ahí y activá las notificaciones.»
  - Permiso sin pedir: botón «Activar notificaciones» (loading y bloqueo de doble toque). Pide permiso, se suscribe con `applicationServerKey = publicKey` y llama `subscribe`.
  - Activadas: «Activadas en este dispositivo» y botón «Desactivar».
  - Bloqueadas: «Las bloqueaste en el navegador. Para recibirlas, permitilas en la configuración del sitio.»
  - Error al suscribir: mensaje con «Reintentar»; el permiso concedido se conserva.
- Tabla: columnas «Cuándo», «En el CRM», «Notificación», «Mail». Cada interruptor se guarda al tocarlo (como hoy). En las filas diarias la celda «Mail» dice «En el resumen (prendido|apagado)», según `daily_summary`. Fila final «Resumen de las 8» con solo «Mail».
- Apagar «En el CRM» de un tipo deshabilita sus otras dos columnas (sin aviso no hay notificación ni mail) y lo explica en el `aria-label`. Sus valores guardados no se borran: al volver a prender «En el CRM» reaparecen como estaban.
- Texto al pie: «Las notificaciones llegan al momento a los dispositivos donde las activaste. El mail llega si no viste el aviso en 2 horas (de noche, a las 8).»

### 5.10 Variables y despliegue

- `NOTICE_DELIVERY_ENABLED=1` prende los dos procesos. `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcional). Generar las claves con `npx web-push generate-vapid-keys`.
- `NOTICE_DELIVERY_HOSTS` (lista separada por comas, por defecto `crm.hospeda.com.ar`). Para el smoke de §7.4 en otro host, se agrega ese host a mano y se saca después.
- Actualizar `.env.example`, `docs/COOLIFY_DEPLOY.md` y `buildAppEnv` en `scripts/local/lib.mjs:243-257`: en desarrollo forzar vacías `NOTICE_DELIVERY_ENABLED`, `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`, como ya se hace con `BREVO_API_KEY` (el `...dotenv` va antes de los valores propios).
- Las claves VAPID no se rotan: cambiarlas invalida todas las suscripciones.

## 6. Casos borde

| Caso | Comportamiento |
|---|---|
| Tipo apagado en «En el CRM» | No se crea el aviso: ni notificación ni mail (igual que hoy). |
| Usuario desactivado | No recibe notificación, mail ni resumen. |
| Aviso leído antes de las 2 horas | No sale mail. |
| Aviso leído entre el reclamo y el envío | Se relee `read_at` y no se manda. |
| Dos procesos al mismo tiempo (deploy) | El reclamo con `FOR UPDATE SKIP LOCKED` y la clave primaria de `crm_notice_digests` evitan envíos dobles. |
| Proceso caído más de 10 minutos | Las notificaciones viejas no se mandan; los mails sí (siguen pendientes por `email_due_at`). |
| Brevo responde 429 o 5xx | Hasta 3 intentos, uno por vuelta de 5 min. |
| Brevo no responde (timeout) o corta la conexión | Incierto: fallido sin reintentar. |
| Proceso muere entre el envío del mail y la marca | El reclamo vencido se marca fallido; no se reenvía. |
| Suscripción vencida (404/410) | Se borra. |
| Dispositivo compartido | La suscripción queda del último usuario que la activó; cerrar sesión la borra (cascada de `session_id`). Si la sesión vence sin cerrar sesión, el siguiente usuario no la hereda: solo quien la activó la reenvía (dueño guardado en el navegador). |
| Sesión vencida | El dispositivo deja de recibir (filtro por `expires_at`); al volver a entrar, la carga de la app reasigna la suscripción a la sesión nueva. |
| Vendedor abre el CRM antes de las 08:00 | Los diarios se crean sin notificación (D11); el proceso de las 08:00 no los duplica. |
| Staging con copia de producción y clave de Brevo | No manda: el host no está en `NOTICE_DELIVERY_HOSTS` (D12). |
| Brevo sin red (DNS, conexión rechazada) | Reintentable: hasta 3 vueltas. |
| Varios dispositivos | La notificación sale a todos. |
| Sin `VAPID_*` o sin `BREVO_API_KEY` | El canal correspondiente no corre; el bloque de dispositivo no se muestra si no hay push. |
| Servidor reiniciado a las 09:00 | El proceso de las 08:00 corre en el primer tick (todavía dentro de la ventana 08:00–11:59). |
| Mail del usuario inválido | Brevo responde 4xx → fallido, sin reintento. |

## 7. Tests

### 7.1 Unitarios (Vitest, junto al código)

- `noticeSchedule.spec.ts`: los seis ejemplos de §5.3, más el cambio de día y un horario en el borde exacto de las 21:00 y las 08:00.
- `notices.spec.ts`: preferencias por canal (clave ausente = prendido, claves desconocidas ignoradas, `daily_summary` solo en mail); `createNotice` arma `email_due_at` para no diarios y lo deja nulo para diarios.
- `noticePush.spec.ts`: armado del payload (recorte, link nulo), `topic` válido, manejo de 404/410/otros con `web-push` simulado.
- `noticeEmail.spec.ts`: clasificación `sent/retryable/uncertain/failed` con `fetch` simulado; contenido del mail de aviso y del resumen (secciones vacías no se muestran).
- `user-settings.spec.tsx`: tres columnas, «En el resumen» en los diarios, fila «Resumen de las 8», columnas deshabilitadas con «En el CRM» apagado, cada estado del bloque de dispositivo (con `Notification`, `PushManager` y `navigator.standalone` simulados), loading y bloqueo de doble toque en «Activar».
- `push.schema` / `notices.schema`: entradas inválidas rechazadas (endpoint no https, claves fuera de base64url, `daily_summary` en push, tipo desconocido).

### 7.2 Integración (`scripts/test-notice-delivery.ts`, `npm run test:notice-delivery`, agregado al CI junto a `test:notices`)

Con base descartable, `fetch` de Brevo simulado y `web-push` simulado (inyectado):

1. Aviso nuevo → una notificación por suscripción del usuario; `pushed_at` marcado; un segundo barrido no manda nada.
2. `push` apagado para el tipo → no se manda y queda marcado.
3. Respuesta 410 → la suscripción se borra.
4. Aviso de más de 10 minutos sin mandar → no se manda.
5. Mail: aviso con `email_due_at` vencido y sin leer → un mail; leído → ninguno; `email` apagado → ninguno y `email_failed_at`; usuario desactivado → ninguno.
6. Brevo 503 tres veces → tres intentos y después fallido; timeout → fallido al primer intento.
7. Dos barridos en paralelo sobre los mismos avisos → un solo envío por aviso.
7b. Un barrido sin pendientes y uno que solo marca entregas no cambian `app_settings` `crm_live_version:work`; leer un aviso sí lo cambia.
7c. Reclamo de mail vencido → `email_failed_at`, sin envío.
7d. `ENOTFOUND` → reintentable; `ECONNRESET` → incierto.
7e. Cerrar sesión borra las suscripciones de esa sesión; una sesión vencida no recibe.
7f. `PUBLIC_APP_URL` con un host fuera de `NOTICE_DELIVERY_HOSTS` → ningún barrido manda nada.
7g. Diarios creados desde `GET /_api/home` → sin notificación; creados por `runMorningNotices` → con notificación.
7h. El resumen no lista avisos de tipos con mail apagado.

El test inyecta `fetch` y el cliente de `web-push` en las funciones; no depende de `globalThis.fetch` ni del valor de relleno de `BREVO_API_KEY` en CI.
8. Resumen: con tareas → un mail con las secciones; segundo intento el mismo día → nada; sin tareas ni avisos → ni fila ni mail; `daily_summary` apagado → nada; crea los diarios.
9. Endpoints: `subscribe` exige sesión, reasigna el endpoint al usuario actual; `unsubscribe` de una suscripción ajena no borra; `channel_preferences` valida claves por canal.
10. Avisos existentes antes de la migración (backfill de `pushed_at`, `email_due_at` nulo) → ni notificación ni mail.

### 7.3 Navegador

- Playwright: Configuración muestra las tres columnas y guarda un interruptor de «Mail». La suscripción real a push no se prueba en CI (el navegador headless no tiene servicio de push); el service worker se prueba como unidad (§7.1) y en un smoke manual.

### 7.4 Smoke manual antes de promover (con claves VAPID de staging)

Android Chrome, computadora Chrome y Safari en Mac, iPhone instalado en inicio: activar, recibir un aviso con el CRM cerrado, tocarlo (abre y queda leído), recibir el mail a las 2 horas, cerrar sesión (deja de llegar).

## 8. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| En iPhone solo funciona instalado en inicio | Parte de los vendedores no recibe notificaciones | Guía en el bloque de dispositivo; el mail de respaldo cubre igual |
| Claves VAPID no cargadas al promover | Sin push en producción | Paso explícito en `COOLIFY_DEPLOY.md`; el bloque no se muestra sin claves |
| Cupo diario de Brevo | Mails que no salen | Un mail por aviso no leído, más un resumen por día; medir en el smoke |
| Envío doble por dos procesos | Mails o notificaciones repetidos | Reclamo con `SKIP LOCKED`; test 7.2.7 |
| Mails desde una base que no es producción | Mails reales a vendedores | Proceso apagado sin `NOTICE_DELIVERY_ENABLED=1`, sin `BREVO_API_KEY` o con un host fuera de `NOTICE_DELIVERY_HOSTS` (D12); dev fuerza vacías la flag, la clave y las `VAPID_*` |
| Refetch de todos los clientes por los barridos | Carga y parpadeo en Mis tareas | Trigger de actualización limitado a columnas visibles (§5.1); test 7.2.7b |
| Payload con nombres de negocios | Datos en el servicio de push | El contenido viaja cifrado de punta a punta (aes128gcm); solo título y cuerpo cortos |
| Mail de respaldo + resumen repiten un aviso | Algo de ruido | Decisión D6 del propietario |

## 9. Implementación por fases

Cada fase termina con typecheck, sus tests y build en verde.

### Fase 1 · Datos y preferencias
- T-001 Migración 087 (columnas, tablas, backfill de `pushed_at`, reemplazo del trigger `crm_notices_live`) y `schema.tsx`; test de que un UPDATE de entrega no bumpea `crm_live_version:work`.
- T-002 Preferencias por canal en `notices.ts` + tests unitarios.
- T-003 `noticeSchedule.ts` + tests.
- T-004 `createNotice` llena `email_due_at` y acepta `push`; `ensureDailyNotices` pasa `push` + tests.
- T-005 Acción `channel_preferences` y `channels` en `GET /_api/notices` + esquema y tests.

### Fase 2 · Push
- T-006 Dependencia `web-push` y `pushConfig()`.
- T-007 Endpoints `/_api/push/*` (+ `push.schema.ts`, rutas en `app.ts`) + tests.
- T-008 `runNoticePushSweep` + tests unitarios. Además de no mandar los pendientes de más de 10 minutos, los marca con `pushed_at = now()` (no bumpea el live), así el índice parcial `crm_notices_push_pending` vuelve a vaciarse. Sin esto, en entornos sin envío y después de una caída, el índice crece para siempre.
- T-009 Timer en `src/server/index.ts` con su parada.

### Fase 3 · Mail
- T-010 `noticeEmail.ts` (envío y clasificación) + tests.
- T-011 `runNoticeEmailSweep` + timer. **Decisión del propietario (08/12/2026): tope de 96 horas.** Un mail cuyo `email_due_at` tiene más de 96 horas no se manda nunca (se marca `email_failed_at`), así que prender el envío semanas después de la fase 1 no manda avisos acumulados. La limpieza (tope, reclamos vencidos y avisos leídos) corre en cada vuelta aunque el mail esté apagado.
- T-012 `noticeDigest.ts` (`runMorningNotices`, contenido del resumen) + tests.

### Fase 4 · Cliente
- T-013 Manifest, íconos 192/512 y `<link rel="manifest">`.
- T-014 `public/sw.js` + cabeceras en `staticAssets.ts`.
- T-015 `pushClient.ts` (registro, suscripción en cada carga con permiso, `PushManager.unsubscribe()` en `logout()`).
- T-016 Configuración → Avisos: bloque de dispositivo y tabla de tres columnas + tests.

### Fase 5 · Integración y documentación
- T-017 `scripts/test-notice-delivery.ts` y su paso en `.github/workflows/ci.yml`.
- T-018 Playwright de Configuración.
- T-019 `NOTICE_DELIVERY_HOSTS` y `noticeDeliveryAllowed()`; `.env.example`, `COOLIFY_DEPLOY.md`, `buildAppEnv` en `scripts/local/lib.mjs`.
- T-020 Cerrar el pendiente en `docs/pendientes.md`, registrar en `estado-desarrollo.md` y las decisiones estables en `decisiones.md`.

## 10. Notas de revisión interna

- Documentación externa verificada el 08/12/2026: `web-push` en https://github.com/web-push-libs/web-push (`setVapidDetails(subject, publicKey, privateKey)`, `sendNotification(subscription, payload, {TTL, urgency, topic, timeout})`, `topic` ≤ 32 caracteres base64url, cifrado `aes128gcm` por defecto, `subject` `mailto:` o `https:` y Apple rechaza `localhost`). Push en iOS: solo para webs agregadas a la pantalla de inicio, desde iOS 16.4.
- Elegido un barrido con reclamo en lugar de enviar en cada uno de los 10 lugares que crean avisos: `createNotice` corre dentro de transacciones ajenas (enviar ahí podría notificar algo que después se revierte) y el barrido se prueba en un solo lugar. Costo: hasta 30 s de demora en la notificación.
- Preferencias en dos columnas nuevas en lugar de cambiar la forma de `notice_preferences`: no hay que migrar datos existentes ni tocar el esquema actual de `preferences`.
- Sin backfill: la ventana de 10 minutos y `email_due_at` nulo dejan afuera los avisos viejos, así el deploy no manda una ola de notificaciones ni de mails.
- Revisión con contexto fresco (08/12/2026) incorporada: trigger `FOR EACH STATEMENT` que se dispara con 0 filas (§5.1), reclamos de mail vencidos que no se reenvían (§5.5), backfill de `pushed_at` para el índice parcial, clasificación de errores de red de Brevo, gate por host (D12), suscripción atada a la sesión (D10), diarios con notificación solo desde las 08:00 (D11), resumen filtrado por preferencia de mail, ruta real de logout.
- Preguntas abiertas: ninguna bloqueante. A confirmar en el smoke: el texto exacto de la guía de iPhone y el asunto del resumen.
