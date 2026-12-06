# Spec 114 — Imágenes, documentos y audios de WhatsApp en el historial

Estado: **cerrada** (06/12/2026; aprobada el 05/12/2026). En producción con #428 y #429. Los seguimientos abiertos están en `docs/pendientes.md`. Tipo: cambio de producto en el user script y el CRM, con migración nueva (**084**), dos endpoints nuevos para el script, uno nuevo para el CRM y la publicación de la **versión 2.1.0** del script. Primera integración con un proveedor de IA. Respeta `AGENTS.md` (permisos y «No contactar» en todo camino de escritura, cada acción con loading y bloqueo de doble envío, **nunca inventar estados**, secretos fuera del navegador, URLs y logs) y `docs/decisiones.md` (siempre el camino más simple para el vendedor; el script nunca lee el portapapeles ni envía). Parte de la [spec 89](89-material-de-venta.md) (material de venta), la [spec 98](98-sales-material-script-panels.md) (material desde el panel), la [spec 105](105-script-adjunta-material.md) (el script adjunta el archivo) y la [spec 62](62-ai-platform-foundation-spec.md) (base de IA, propuesta, no implementada).

## 1. Problema

1. Cuando un mensaje de WhatsApp es solo una imagen, un documento, un video o un audio, el historial del CRM muestra el texto fijo `[imagen]`, `[documento: …]`, `[video]` o `[audio 0:12]`. El vendedor y el admin no saben qué se mandó ni qué dijo el cliente.
2. WhatsApp Web descifra los archivos en el navegador y los muestra con URLs `blob:` que existen solo en esa pestaña. Guardar un enlace no sirve: hay que identificar el archivo (si es material de venta) o copiar sus bytes.
3. La mayoría de lo que manda el vendedor es material de venta que ya está en el CRM. Copiarlo sería duplicarlo; alcanza con asociarlo. Cada vendedor manda el material a su manera (desde el panel del script, desde su computadora, desde el celular), así que la asociación no puede depender de un solo camino.
4. Los audios del cliente son la forma más rápida de responder en WhatsApp y hoy se pierden por completo.

## 2. Objetivos y no objetivos

### Objetivos

1. Un mensaje del vendedor con material de venta muestra el material (título, tipo, abrir) en lugar del texto fijo. La asociación es automática cuando hay evidencia y manual cuando no.
2. Una asociación automática equivocada se corrige en un paso, antes de registrar (vista previa del script) y después (historial del CRM), y el cambio queda en el registro de auditoría.
3. Un audio (enviado o recibido) que el vendedor reprodujo se registra como **texto transcripto**, marcado como audio y con su duración.
4. Una imagen sin material asociado (de cualquiera de los dos lados) se guarda como copia en R2 y el historial muestra la miniatura.
5. Nada se rompe para el vendedor que no actualiza el script: el contrato nuevo es aditivo y **`USERSCRIPT_MIN_VERSION` no sube**.

### No objetivos

- Copiar documentos (PDF, Office) o videos que no son material de venta. El documento conserva `[documento: nombre]` y el video `[video]`, ambos con «Elegir material».
- Guardar el audio original o volver a transcribir después de registrar.
- Subir un documento a mano a un mensaje del historial.
- Leer archivos que WhatsApp Web todavía no descargó (audio sin reproducir, documento sin abrir). El script nunca descarga ni reproduce nada por su cuenta.
- Instagram (la [spec 97](97-instagram-chat-panel.md) sigue igual) y el celular (el script no corre ahí).
- Cambiar qué cuenta como contacto, respuesta o entrega. Asociar un material no prueba que el cliente lo vio.
- Inferir el contenido de una imagen con IA.
- Trabajo solo de accesibilidad (diferido por el propietario).

## 3. Hallazgos

Verificado en `origin/staging` (`9fdc4f55`, 05/12/2026; script 2.0.0, migraciones hasta la 083).

### 3.1 Captura en el script

- `textOf` (`userscript/src/selectors.ts:75-94`) devuelve el texto propio de la burbuja o, si no hay texto, el texto fijo según el tipo de archivo. Un pie de foto o la descripción de un documento (`document-caption`) ganan sobre el texto fijo: el material enviado desde el panel lleva el texto del mensaje con el enlace corto como descripción y por eso ya no aparece como `[imagen]`.
- `mediaOf` (`selectors.ts:115-120`) ya clasifica `document | image | video | audio` y viaja en el lote (`ChatMessage.media`).
- La vista previa (`showPreview`, `userscript/src/ui.ts:295-330`) arma una fila `label.row` por mensaje con casilla, meta y `span.text` (primeros 280 caracteres). Como la fila es un `<label>`, un control dentro alterna la casilla si no corta el evento.

### 3.2 Registro en el CRM

- `POST /_api/userscript/register` (`src/server/app.ts:114`) → `register` (`src/endpoints/userscript.ts:112`) → `registerUserscriptBatch` (`src/helpers/userscriptRegister.ts:119`), en una transacción con un savepoint por mensaje.
- Autenticación `scriptAuth` (`userscript.ts:47`): `Authorization: Bearer hcu_…` contra `crm_userscript_tokens`; la versión del script (`X-Hospeda-Userscript-Version`) menor a `USERSCRIPT_MIN_VERSION` (`'2.0.0'`, `src/helpers/userscriptPure.ts:1`) recibe 426.
- `registerSchema` (`userscript.ts:43`): hasta 50 mensajes, texto de hasta 10 000 caracteres, `media` opcional. **El cuerpo tiene tope de 65 536 bytes** (413): ningún archivo puede viajar por acá. Un texto vacío se rechaza (`userscriptRegister.ts:88`).
- Recibidos → `crm_inbound_messages` (`attachments` jsonb, siempre `[]`). Enviados → `crm_messages` por `completeUserscriptOpened` / `completeUserscriptManual` / `registerUserscriptSent` (`src/helpers/communicationService.ts:283-325`). Idempotencia por `external_id` en cada tabla.
- `media` se usa solo en `completeUserscriptOpened`, para marcar `crm_sales_material_shares.attach=true` cuando hay un solo envío de material elegible para ese mensaje. **No se guarda en el mensaje.**
- Permisos: `assertBusinessAccess` (`src/helpers/crmPermissions.ts:77`) de lectura al inicio del lote y de escritura para cada enviado; `assertAccountContactAllowed` (`communicationService.ts:99`) solo en los enviados. Lo recibido no se bloquea por «No contactar».

### 3.3 Material de venta

- Sistema vigente: `crm_sales_materials` + `crm_sales_material_versions` (`migrations/046_sales_material.sql:20-45`), archivos en **R2** (`object_key`, `src/helpers/r2.ts`), hasta 500 MB. La biblioteca vieja (`crm_documents`, `crm_document_versions`, `crm_document_links`) está inerte y **no se toca**.
- Subida: URL firmada de PUT (`POST /_api/sales_materials/upload_url`, `src/helpers/salesMaterialService.ts`), PUT desde el navegador (`src/helpers/salesMaterialUpload.ts`) y confirmación (`POST /_api/sales_materials`, acción `create` / `version`).
- Tipos permitidos en `src/helpers/salesMaterialTypes.ts:6-14` (imágenes jpeg/png/webp/gif, pdf, video, audio, Office).
- Envíos: `crm_sales_material_shares` (una fila por envío, con `message_id` hacia `crm_messages`, `sent_version`, `attach`, `attached_version`). `crm_sales_material_versions` no tiene ningún hash.

### 3.4 Historial

- Ficha del negocio: `src/components/business/BusinessTimeline.tsx:46-58`, una burbuja de texto plano por evento; la única acción es «Borrar nota».
- Bandeja: `src/components/inbox/InboxConversation.tsx` y `src/components/InboundMessageActions.tsx` (Responder, Registrar comunicación, Descartar). Nada se refiere a archivos.

### 3.5 IA y configuración

- No hay código ni variables de OpenAI. La spec 62 define cómo debe ser la capa de IA (servidor, catálogo cerrado de operaciones, permisos por recurso, límites, salida validada, proveedor que se puede apagar o simular); esta spec implementa la primera operación siguiendo esas reglas, sin construir la plataforma completa.
- No hay un módulo central de variables de entorno validadas; se leen de `process.env` donde se usan (patrón más cercano: `src/server/mcp/config.ts`).

### 3.6 OpenAI (verificado en developers.openai.com el 05/12/2026)

- `POST https://api.openai.com/v1/audio/transcriptions`, `multipart/form-data` con `file` y `model`, autenticación `Authorization: Bearer <OPENAI_API_KEY>`. Respuesta JSON con `text`.
- Formatos: flac, mp3, mp4, mpeg, mpga, m4a, **ogg** (formato de las notas de voz de WhatsApp), wav, webm. Tope **25 MB** por archivo.
- Modelo: **`gpt-transcribe`**. `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` y `gpt-4o-transcribe-diarize` están deprecados y se apagan el **26/02/2027**: no se usan.
- Se llama con `fetch` + `FormData` nativos de Node 22: **sin SDK, sin dependencia nueva**.

## 4. Decisiones del propietario (05/12/2026)

- **D1.** El material del vendedor se **asocia**, no se copia. Fuentes, en orden: envío registrado desde el panel, nombre del documento, parecido visual de la imagen, elección manual.
- **D2.** La asociación automática entra sin paso extra de confirmación. El vendedor la corrige con «Cambiar» en la vista previa o con «Cambiar material» en el historial.
- **D3.** Los audios se transcriben con OpenAI. El texto se guarda como mensaje marcado como audio; el audio no se guarda.
- **D4.** La transcripción ocurre **antes de registrar**, en la vista previa, para no necesitar cola ni almacenamiento del audio.
- **D5.** Las imágenes del cliente se copian a R2 y entran en esta spec, como última fase.
- **D6.** Toda imagen sin material asociado se copia, la mande quien la mande.
- **D7.** (06/12/2026) Un álbum de WhatsApp (varias fotos en un solo mensaje, un solo `data-id`) se registra como texto «[álbum: N fotos]», sin `media`, sin `mediaInfo`, sin huella y sin vínculo a material. Los stickers y los emoji dentro del texto tampoco son imagen.

## 5. Flujo

### 5.1 Vendedor, en WhatsApp Web

1. Abre el panel y toca «Registrar». La vista previa lista los mensajes nuevos, como hoy.
2. Para cada burbuja con archivo, la fila muestra un renglón extra según el caso (sección 6.4):
   - Material asociado: «📄 Presentación Hospeda 2026 · material» y «Cambiar».
   - Imagen sin material: miniatura, «Se guardará una copia» y «Elegir material».
   - Video o documento sin material: «Sin material asociado» y «Elegir material».
   - Audio reproducido: «🎤 Transcribiendo…» y después el texto; si falla, el error y «Reintentar».
   - Audio sin reproducir: «Reproducí el audio en WhatsApp para transcribirlo» y «Volver a leer».
3. Toca «Registrar N mensajes». El script sube primero las copias de imágenes (sección 7.3) y después manda el lote con el bloque `media` de cada mensaje.

### 5.2 En el CRM

1. En la ficha del negocio y en la bandeja, la burbuja muestra:
   - Material: tarjeta con tipo, título y «Abrir» (la vista del material que ya existe), más «Cambiar material».
   - Copia de imagen: miniatura; al tocarla se ve grande. Más «Asociar material».
   - Audio: «🎤 Audio 0:12 · transcripto» y el texto.
   - Sin nada: el texto fijo de siempre y «Elegir material» (solo en documentos, imágenes y videos).
2. «Cambiar material» / «Elegir material» abre un selector con búsqueda del material de venta (el mismo del panel). «Quitar material» deja el mensaje sin asociación. Cada cambio queda en la auditoría del negocio.

## 6. Arquitectura

### 6.1 Datos (migración 084)

`migrations/084_message_media.sql`:

```sql
-- One row per WhatsApp message that carried a file. Exactly one of inbound_message_id / message_id is set.
CREATE TABLE crm_message_media (
 id uuid PRIMARY KEY,
 inbound_message_id uuid UNIQUE REFERENCES crm_inbound_messages(id) ON DELETE CASCADE,
 message_id uuid UNIQUE REFERENCES crm_messages(id) ON DELETE CASCADE,
 account_id bigint NOT NULL REFERENCES crm_accounts(id),
 kind text NOT NULL CHECK(kind IN ('image','document','video','audio')),
 file_name text CHECK(file_name IS NULL OR length(file_name)<=300),
 duration_seconds integer CHECK(duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 3600),
 transcribed boolean NOT NULL DEFAULT false,
 dhash text CHECK(dhash IS NULL OR dhash ~ '^[0-9a-f]{16}$'),
 material_id uuid REFERENCES crm_sales_materials(id),
 material_version integer,
 match_source text CHECK(match_source IS NULL OR match_source IN ('share','file_name','dhash','manual')),
 matched_by_email text, matched_at timestamptz,
 copy_object_key text UNIQUE, copy_mime text, copy_bytes integer CHECK(copy_bytes IS NULL OR copy_bytes BETWEEN 1 AND 2097152),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((inbound_message_id IS NULL)<>(message_id IS NULL)),
 CHECK((material_id IS NULL)=(match_source IS NULL))
);
CREATE INDEX crm_message_media_account ON crm_message_media(account_id);
CREATE INDEX crm_message_media_material ON crm_message_media(material_id) WHERE material_id IS NOT NULL;
-- Perceptual hash of image material versions (64-bit dHash, 16 hex chars). Null for non-images and until computed.
ALTER TABLE crm_sales_material_versions ADD COLUMN dhash text CHECK(dhash IS NULL OR dhash ~ '^[0-9a-f]{16}$');
-- Pending image copies uploaded by the script, confirmed by /register. Swept like crm_sales_material_uploads.
CREATE TABLE crm_message_media_uploads (
 id uuid PRIMARY KEY, object_key text NOT NULL UNIQUE, account_id bigint NOT NULL REFERENCES crm_accounts(id),
 external_id text NOT NULL, actor_email text NOT NULL, mime text NOT NULL CHECK(mime='image/jpeg'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 2097152),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','discarded')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX crm_message_media_uploads_pending ON crm_message_media_uploads(status,expires_at) WHERE status='pending';
-- One row per successful transcription: rate limit, cost tracking and proof of origin for /register. Never the text or the audio.
CREATE TABLE crm_message_transcriptions (
 id uuid PRIMARY KEY, user_email text NOT NULL, account_id bigint NOT NULL REFERENCES crm_accounts(id),
 external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 300),
 duration_seconds integer CHECK(duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 600),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_message_transcriptions_user_time ON crm_message_transcriptions(user_email,created_at DESC);
```

- Agregar las tablas a `src/helpers/schema.tsx` (tipos generados) y los nombres a los overrides del plugin de nombres si hiciera falta.
- Una transcripción no necesita columna aparte: el texto queda en `text_body` del mensaje (como cualquier mensaje) y `kind='audio'`, `transcribed=true` lo marca.
- Por qué una tabla aparte y no columnas en las dos tablas de mensajes: enviados y recibidos viven en tablas distintas; una sola tabla evita duplicar columnas, índices y lógica, y deja `crm_inbound_messages.attachments` para el email.

### 6.2 Selección automática de material (`src/helpers/messageMediaMatch.ts`, puro)

```ts
/** Picks the sales material for a captured media message. Pure: callers pass the candidates. */
export function pickMaterial(input: {
  readonly kind: MediaKind;
  readonly shares: readonly { materialId: string; version: number | null }[];
  readonly fileName: string | null;
  readonly dhash: string | null;
  readonly candidates: readonly { materialId: string; version: number; fileName: string | null; title: string; dhash: string | null }[];
}): { readonly match: { materialId: string; version: number; source: MatchSource } | null };
```

Reglas, en orden; la primera que da **exactamente un** material gana:

1. `share`: los envíos de material del mismo mensaje (`crm_sales_material_shares.message_id`) con `attach=true`, o, si no hay adjunto, con `sent_version` no nulo. Dos materiales distintos → sigue sin asociar (no se adivina).
2. `file_name` (solo `document`): nombre normalizado (minúsculas, sin tildes, sin espacios repetidos, ñ distinta de n como en la búsqueda) igual al `file_name` de la versión vigente de un material activo (no archivado, no borrado, `kind` distinto de `internal`). Si no hay coincidencia exacta, el nombre sin extensión igual al título normalizado. Más de uno → sin asociar.
3. `dhash` (solo `image`): distancia de Hamming ≤ **10** contra el `dhash` de la versión vigente de los materiales de imagen activos. Gana el más cercano solo si el segundo está a **4 o más** bits de distancia; si no, sin asociar.
4. Si nada da uno solo → sin asociar.

Los umbrales (10 y 4) son constantes exportadas con nombre y se ajustan con imágenes reales en la fase 2 (sección 11).

### 6.3 Huella de imagen (dHash) (`src/helpers/dhash.ts`, compartido con el script)

- Algoritmo: dibujar la imagen en un `canvas` de 9×8 en grises (luminancia `0.299R+0.587G+0.114B`), para cada fila comparar cada píxel con el de su derecha (8 comparaciones × 8 filas = 64 bits), 1 si el izquierdo es más brillante. Resultado en 16 caracteres hexadecimales.
- `hammingDistance(a, b)` sobre los 64 bits.
- La parte pura (de una matriz de luminancias a los bits) es testeable sin `canvas`; la parte de `canvas` es una función chica que se prueba en el navegador.
- Materiales nuevos: al subir una imagen (crear o nueva versión), el navegador calcula el dHash del archivo local y lo manda con la confirmación; el servidor lo valida con Zod (`/^[0-9a-f]{16}$/`) y lo guarda en la versión.
- Materiales existentes: botón de admin «Calcular huellas de imágenes» en la pantalla de Material de venta. Pide la lista de versiones vigentes de imagen sin `dhash` (`GET /_api/sales_materials/dhash_pending`), baja cada una por la URL firmada de lectura que ya existe, calcula y guarda (`POST /_api/sales_materials/dhash`, admin). Muestra progreso y deja seguir si una falla. **Requiere que el CORS del bucket R2 permita GET desde el origen del CRM**: verificarlo primero (tarea T-002). Si no lo permite, el arreglo es de configuración del bucket (con OK del propietario), no de código.

### 6.4 Script

- `mediaOf` se mantiene. Se agrega `mediaDetails(row)` en `selectors.ts` que devuelve, según el tipo:
  - `document`: `fileName` (texto visible del nombre en la tarjeta, sin tamaño ni páginas; el formato exacto del DOM se valida en WhatsApp Web real en T-010).
  - `image`: el elemento `img` con `src` `blob:` o `data:`. Si solo hay una vista borrosa (`data:` de miniatura), igual se usa.
  - `audio`: `durationSeconds` (de `data-duration` o del texto `0:12`) y el elemento `audio` si tiene `src` `blob:` (si no tiene, el audio no se reprodujo).
- Imagen: `dhashFromImage(img)` (canvas) y `compressImage(img)` → JPEG de lado mayor 1280px, calidad 0.8, tope 2 MB (si pasa, se baja la calidad hasta 0.5; si aún pasa, no se copia y queda `[imagen]`).
- Audio: `fetch(blobUrl)` → `Blob` (`audio/ogg`), subido a `transcribe`.
- La vista previa (sección 5.1) arma el renglón extra **fuera** del `<label>` de la fila, para que tocar «Cambiar» no alterne la casilla.
- «Cambiar» / «Elegir material» en la vista previa usa el buscador de materiales del panel que ya existe (`GET /_api/userscript/materials`) y guarda la elección en el mensaje (`media.materialId`, `media.matchSource='manual'`).
- El script envía en el lote, por mensaje, el bloque `media` (sección 7.1). Un servidor viejo lo ignora (`registerSchema` no es estricto).
- Versión **2.1.0** en `userscript/src/version.ts`. `USERSCRIPT_MIN_VERSION` queda en `2.0.0`.

### 6.5 Transcripción (`src/helpers/transcription.ts`)

```ts
/** Transcribes one audio clip with OpenAI. Returns a typed result; never throws for provider errors. */
export async function transcribeAudio(input: {
  readonly audio: Blob; readonly fileName: string; readonly language: 'es';
  readonly fetchImpl?: typeof fetch; readonly apiKey: string; readonly model: string;
}): Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: TranscriptionFailure }>;
```

- `TranscriptionFailure`: `'disabled' | 'too_large' | 'unsupported' | 'rate_limited' | 'provider_busy' | 'provider_error' | 'timeout' | 'empty'`. `rate_limited` es solo el límite propio (60 por hora y 2 en curso por usuario); un 429 del proveedor es `provider_busy` (cambio del 06/12/2026, fase 3).
- Envía `FormData` con `file`, `model` (`OPENAI_TRANSCRIBE_MODEL`, por defecto `gpt-transcribe`) y `language=es`. Timeout de 60 s con `AbortSignal.timeout`.
- Respuesta validada con Zod (`{ text: string }`); texto recortado; vacío → `empty` (nunca se guarda un texto vacío como transcripción).
- HTTP 429 → `provider_busy`; 400 de formato → `unsupported`; otro 4xx/5xx o red → `provider_error`. El cuerpo del error del proveedor se registra recortado en el log del servidor, nunca la clave ni el audio.
- Configuración: `OPENAI_API_KEY` (sin ella, `disabled`), `OPENAI_TRANSCRIBE_MODEL` (opcional). Leídas en un `transcriptionConfig()` con validación Zod, siguiendo el patrón de `src/server/mcp/config.ts`. Documentarlas en `.env.example` y `docs/COOLIFY_DEPLOY.md`.

## 7. API

### 7.1 `POST /_api/userscript/register` (cambio aditivo)

Cada mensaje acepta, además de `media` (enum, sin cambios), un bloque opcional `mediaInfo`:

```ts
mediaInfo: z.object({
  fileName: z.string().trim().min(1).max(300).nullish(),
  durationSeconds: z.number().int().min(0).max(3600).nullish(),
  transcribed: z.boolean().optional(),          // text holds a transcription produced by /transcribe
  transcriptionId: z.string().uuid().nullish(),  // proof issued by /transcribe for this externalId
  dhash: z.string().regex(/^[0-9a-f]{16}$/).nullish(),
  uploadId: z.string().uuid().nullish(),         // image copy from /media_upload
  materialId: z.string().uuid().nullish(),       // manual choice in the preview
}).optional()
```

- Por cada mensaje registrado con `media` no nulo se crea una fila en `crm_message_media` dentro del mismo savepoint. Mensaje ya existente (idempotencia) → no se duplica ni se pisa la asociación.
- `materialId` presente → asociación `manual` si el material está activo y su `kind` no es `internal`; si no, se ignora y corre la selección automática. Sin `materialId` → `pickMaterial` (sección 6.2).
- `transcribed=true` solo se acepta con un `transcriptionId` válido, emitido para ese mismo usuario y `externalId` en las últimas 24 h (sección 7.2); si no, se guarda como texto común con `transcribed=false`. Así una transcripción no se puede fabricar desde el cliente.
- `uploadId` → la subida pendiente tiene que ser del mismo usuario, negocio y `externalId`; se pasa a `completed` y su `object_key` se copia a `copy_object_key`. Una imagen asociada a material igual conserva la copia (D6 + respaldo).
- El texto del mensaje sigue siendo obligatorio: para un audio transcripto es la transcripción; para el resto, el texto fijo de siempre.
- Respuesta por mensaje: se agrega `media: { materialId, title, matchSource } | null` para que el script muestre lo que quedó.

### 7.2 `POST /_api/userscript/transcribe` (nuevo)

- `scriptAuth`. `multipart/form-data`: `file` (audio, ≤ 25 MB, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/webm`, `audio/wav`), `accountId`, `externalId`, `durationSeconds` (≤ 600).
- Valida con Zod los campos y `assertBusinessAccess(…, write=false)` sobre el negocio. No pide «No contactar»: transcribir no es contactar; el registro posterior aplica las reglas de siempre.
- Límite: **60 transcripciones por hora por usuario**, contadas en `crm_message_transcriptions`. Pasado el límite → 429 con `reason: 'rate_limited'`.
- Sin `OPENAI_API_KEY` → 200 con `{ ok: false, reason: 'disabled' }` (no es un error del vendedor).
- Éxito → `{ ok: true, text, transcriptionId }`. Se guarda `crm_message_transcriptions(id, user_email, account_id, external_id, duration_seconds, created_at)` **sin el texto ni el audio**, para el límite, el costo y la prueba de origen de 7.1.
- Falla → `{ ok: false, reason }`. El script muestra el motivo y «Reintentar».
- Cuerpo máximo de esta ruta: 26 MB (el tope global de 64 KB aplica solo a `/register`).

### 7.3 `POST /_api/userscript/media_upload` (nuevo)

- `scriptAuth`. `multipart/form-data`: `file` (`image/jpeg`, ≤ 2 MB), `accountId`, `externalId`. `assertBusinessAccess(…, write=false)`. Cuerpo máximo de la ruta: 2,5 MB.
- **La imagen pasa por el CRM** (cambio del 06/12/2026 respecto de la primera versión de esta spec, que hacía un PUT firmado del script a R2). Motivo: el CORS del bucket de producción solo permite `https://crm.hospeda.com.ar`, y el `@connect` del script solo lista el CRM; sumar el host de R2 haría que Tampermonkey pida un permiso nuevo a cada vendedor. Es lo mismo que ya hace el material de la spec 105: el CRM hace de intermediario.
- El servidor valida los bytes (firma JPEG `FF D8 FF`; el tipo declarado no alcanza), sube el objeto a R2 con `src/helpers/r2.ts` bajo `message-media/<accountId>/<uuid>.jpg`, crea `crm_message_media_uploads` con `expires_at = now() + 1 h` y devuelve `{ uploadId }`.
- Límite: **120 subidas por hora por usuario** (cuenta todas las filas de `crm_message_media_uploads` del usuario, con cualquier estado), reservado bajo un lock advisory por usuario, más un tope de 2 subidas en curso por usuario que se verifica **antes** de leer el cuerpo. Pasado el límite → 429 con `reason: 'rate_limited'`. Tipo o firma inválidos → 415; más de 2 MB → 413 (`too_large`); R2 caído o sin configurar → 503 y no queda fila.
- El script sube las copias y después registra con `uploadId`; `register` la pasa a `completed` y guarda `copy_object_key` en la fila de medios. Un negocio fusionado no cambia la clave del objeto: la copia sigue válida.
- Limpieza: el barrido que ya limpia `crm_sales_material_uploads` también borra de R2, y después quita la fila, de las subidas que vencieron sin confirmar y de las `discarded` por una anulación (con al menos 1 hora de antigüedad, para que sigan contando en el límite). Las `completed` no se tocan. Un error de R2 deja la fila para el próximo barrido.

### 7.4 `GET /_api/message_media/view?id=` (nuevo, CRM)

- Sesión del CRM. `assertBusinessAccess(…, write=false)` sobre `account_id`. Negocio borrado → 404.
- Redirige (302) a una URL firmada de R2 que vence en 5 minutos. Nunca devuelve la clave del objeto.

### 7.5 `POST /_api/message_media/material` (nuevo, CRM)

- Sesión del CRM. Entrada Zod: `{ mediaId, materialId: uuid | null, revision }` (con control de concurrencia sobre `updated_at`).
- `assertBusinessAccess(…, write=true)`. El material tiene que estar activo y no ser `internal`.
- Actualiza `material_id`, `material_version` (vigente), `match_source='manual'`, `matched_by_email`, `matched_at`. `null` quita la asociación.
- Escribe en la auditoría del negocio («Material asociado al mensaje: Folleto 2027» / «… cambiado de A a B» / «… quitado»).
- No escribe `crm_sales_material_shares`: asociar a posteriori no es un envío nuevo ni cambia `sent_version`.
- Tríada de endpoint: `src/endpoints/messageMediaMaterial.schema.ts`, `src/endpoints/messageMediaMaterial.ts` y la ruta en `src/server/app.ts`.

### 7.6 Lectura en el historial

- Los endpoints que arman la ficha y la bandeja suman, por evento de WhatsApp, `media: { id, kind, fileName, durationSeconds, transcribed, material: { id, title, kind } | null, hasCopy, matchSource } | null` con un `LEFT JOIN` a `crm_message_media`. Sin consultas por fila.

## 8. Errores y casos borde

| Caso | Comportamiento |
| --- | --- |
| Audio sin reproducir | Fila con «Reproducí el audio en WhatsApp para transcribirlo» y «Volver a leer». Si se registra igual, queda `[audio 0:12]`. |
| Transcripción falla o está apagada | Se registra `[audio 0:12]`, `transcribed=false`. Nunca texto inventado. |
| Transcripción vacía | `empty` → igual que una falla. |
| Límite de transcripciones | «Llegaste al límite de transcripciones de esta hora. El audio se registra sin transcribir.» |
| Imagen que no se puede leer en canvas (CORS, sin cargar) | Sin dHash ni copia; queda `[imagen]` con «Elegir material». |
| Subida de copia falla | Se registra el mensaje sin copia y se avisa en la vista previa; «Reintentar» antes de registrar. |
| Dos materiales con la misma huella o nombre | Sin asociar; queda «Elegir material». |
| Material archivado o borrado después | La asociación se mantiene y la tarjeta dice «Material archivado»; «Abrir» sigue el comportamiento actual de material archivado. |
| Mensaje ya registrado (otro vendedor o reintento) | No se duplica la fila de `crm_message_media` ni se pisa una asociación manual. |
| Negocio «No contactar» | Los enviados se rechazan como hoy (con su `media`). Los recibidos y su transcripción se registran. |
| Script viejo (2.0.0) | Sigue funcionando igual que hoy, sin `mediaInfo`. |
| Doble toque en «Registrar» o «Cambiar material» | Botón bloqueado mientras corre (regla de `AGENTS.md`). |
| Error al guardar «Cambiar material» | Se conserva la elección en el selector y se ofrece «Reintentar». |

## 9. Seguridad y privacidad

- La clave de OpenAI vive solo en el servidor. El script nunca la ve.
- La voz del cliente se manda a OpenAI (decisión D3 del propietario). El audio no se guarda en el CRM; el texto queda en el mensaje como cualquier otro texto.
- Copias de imágenes: bucket privado, URL firmada de 5 minutos, mismo permiso de lectura que el negocio.
- Sin datos personales en logs: no se registran textos transcriptos, audios ni claves de objeto.
- Toda escritura nueva valida permisos en el servidor; el script no decide nada que el servidor no verifique.

## 10. Pruebas

### Unitarias (Vitest, junto al código)

- `dhash.spec.ts`: bits desde una matriz conocida; imagen recomprimida o achicada a la mitad da distancia ≤ 10 contra la original (fixtures chicos en el repo); imágenes distintas dan distancia > 20; `hammingDistance` en extremos.
- `messageMediaMatch.spec.ts`: cada fuente por separado; orden de prioridad; dos envíos de materiales distintos; nombre exacto vs por título; normalización (tildes sí, ñ distinta de n); umbral 10 y margen de 4; material archivado, borrado o `internal` excluido.
- `transcription.spec.ts` con `fetch` simulado: éxito; vacío; 429; 400; 500; timeout; sin clave; nunca loguea la clave.
- Script `userscript.spec.ts`: `mediaDetails` para documento (nombre limpio), imagen (`blob:` y `data:`), audio reproducido y sin reproducir (fixtures de DOM); renglón extra de la vista previa por caso; «Cambiar» no alterna la casilla; el lote lleva `mediaInfo`.

### Integración (`scripts/test-message-media.ts`, base desechable)

- `register` con `media` crea la fila; idempotencia; asociación por `share`, por nombre y por huella; `materialId` manual; material `internal` rechazado.
- `transcriptionId` ajeno, vencido o de otro `externalId` → `transcribed=false`.
- `transcribe`: sin clave → `disabled`; límite por hora; permiso de lectura requerido; tamaño y tipo inválidos.
- `media_upload` + `register` con `uploadId`; `uploadId` de otro usuario rechazado; vencimiento.
- `message_media/material`: permiso de escritura, auditoría, concurrencia, quitar.
- `message_media/view`: sin permiso → 403; negocio borrado → 404.
- «No contactar»: enviado rechazado, recibido aceptado.
- Agregar la suite a `package.json` y al orden de `.github/workflows/ci.yml`.

### Navegador (Playwright)

- Ficha con un mensaje con material, uno con copia de imagen y un audio transcripto: tarjeta, miniatura que se agranda, etiqueta de audio.
- «Cambiar material» de punta a punta, con loading y error con reintento.

### Manual (antes de publicar el script)

- En WhatsApp Web real: nombre de PDF, imagen nítida y borrosa, nota de voz reproducida y sin reproducir, video. Anotar el resultado en la sección 13.

## 11. Fases

1. **Datos y contrato.** T-001 migración 084 + `schema.tsx`. T-002 verificar CORS de R2 para GET. T-003 `dhash.ts` + pruebas. T-004 `messageMediaMatch.ts` + pruebas. T-005 `registerSchema` con `mediaInfo` y escritura en `crm_message_media` (sin script todavía) + integración.
2. **Material del vendedor.** T-006 dHash al subir material (cliente + confirmación). T-007 botón de admin «Calcular huellas» + endpoints. T-008 lectura `media` en ficha y bandeja. T-009 tarjeta de material y «Cambiar/Elegir material» en el CRM + endpoint 7.5. T-010 `mediaDetails` en el script (validar DOM real). T-011 renglón extra y «Cambiar» en la vista previa. Ajustar umbrales con imágenes reales.
3. **Audio.** T-012 `transcription.ts` + configuración + pruebas. T-013 endpoint `transcribe` + tabla de control + límite. T-014 script: subir audio, mostrar texto, reintentar. T-015 etiqueta de audio en el historial.
4. **Copia de imágenes.** T-016 `media_upload` (la imagen pasa por el CRM, ver 7.3) + barrido de subidas vencidas y descartadas. T-017 script: comprimir en el navegador (canvas, JPEG, lado mayor 1280 px, calidad 0,8 a 0,5, tope 2 MB) y subir al registrar, con cola de 2. T-018 endpoint `view` + miniatura y vista grande en el CRM.
5. **Cierre.** T-019 suite de integración en CI + Playwright. T-020 publicar script 2.1.0 (notas de versión, `userscript/README.md`). T-021 docs: `estado-desarrollo.md`, `pendientes.md`, `decisiones.md` (D1–D6), `guia-de-uso.md`, variables en `COOLIFY_DEPLOY.md`.

Cada fase es un PR a `staging`. Las fases 3 y 4 dependen de la 1, no entre sí.

## 12. Riesgos

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| WhatsApp cambia el DOM (nombre del documento, `data-duration`, `img`) | Media sin detalles; vuelve el texto fijo | Selectores con alternativas y fallback al comportamiento actual; diagnóstico redactado existente. |
| La imagen de la burbuja es una vista borrosa | Huella menos precisa, copia de baja calidad | Margen de 4 bits para no asociar mal; «Elegir material» siempre disponible. |
| CORS de R2 no permite GET | No se calculan huellas de materiales existentes | Verificar en T-002; ajuste de configuración con OK del propietario. |
| Costo de OpenAI | Gasto inesperado | Límite por usuario y hora, tope de 10 minutos, tabla de control para medir. |
| OpenAI cambia o apaga el modelo | Transcripción falla | Modelo configurable por variable; la falla deja el texto fijo, no rompe el registro. |
| Asociación automática equivocada | Historial con material incorrecto | Reglas que no adivinan ante empates; corrección en un paso con auditoría. |

## 13. Resultado de la validación manual

DOM de WhatsApp Web verificado el 06/12/2026 en un chat real (T-010). Fila: `#main [data-id]`; burbuja: `[data-testid=msg-container]`.

- **Emoji en texto:** `<img src="data:image/gif…" width=20 height=20 alt="😀">` dentro del texto. Antes se leía como imagen (error): ahora se ignoran los `img` `data:` chicos (GIF o ancho ≤ 40) y los que están dentro del texto, y el texto conserva el emoji por su `alt`.
- **Sticker:** `[data-testid=sticker-container]` / `grouped-sticker-item` (aria-label «Sticker con: …»). No es media: queda `[sticker]`.
- **Documento:** `[data-testid=document-thumb][role=button]` con `title='Ver "nombre.pdf"'`; dentro de `document-thumb-details`: icono `document-PDF-icon`, el nombre en un `span` sin atributos, `span[title="12 páginas"]`, `span[data-testid=type][title=PDF]` y `span[title="107 kB"]`. `fileName` sale del `title` de la tarjeta (sin `Ver "` ni la comilla final); si falta, del `span` del nombre. Nunca tamaño ni páginas.
- **Nota de voz:** `[data-testid=ptt_audio_body]`, botón «Reproducir mensaje de voz», sin `<audio>` hasta reproducir. Duración: `aria-valuemax` del `[role=slider]` (94 = «1:34»); si no, un texto `m:ss` dentro del cuerpo del audio (fuera de `msg-meta`). Texto `[audio 1:34]`. No existe `data-duration` (se acepta solo por compatibilidad).
- **Álbum (D7):** `[data-testid=image-album]` con aria-label «Tú Álbum de archivos multimedia 9 fotos», 4 celdas `media-album-grid-cell` y el contador `media-album-overflow-count-container` («+6») dentro de la última celda; un `data-id` para todo el álbum. N sale del aria-label; si no, celdas visibles menos la que lleva el contador más el «+N».
- **Imagen sola:** `[data-testid=image-thumb]` / `media-url-provider` con un `img` `blob:` y un `data:image/jpeg` borroso. El dHash se calcula del `img` `blob:` más grande con `naturalWidth` > 40; si el canvas no lo puede leer, no se manda huella.

Pendiente de validar en real: el dHash de una imagen cargada (canvas sin contaminar) y los umbrales con imágenes reales (sección 6.2).

### Prueba manual del script 2.1.0 — 06/12/2026

Contra un CRM local (base desechable, bucket R2 `hospeda-crm-dev`, clave real de OpenAI) con el script compilado para `http://localhost:3001`, en el WhatsApp Web real del propietario:

- PDF enviado: «[documento: Hospeda_para_vendedores.pdf]», asociado por nombre de archivo; la ficha muestra la tarjeta con «Cambiar material». ✅
- Nota de voz reproducida (recibida de 0:36 y enviada de 1:22): transcripción real; la ficha muestra «🎤 Audio 1:22 · transcripto». ✅
- Nota de voz sin reproducir: «[audio m:ss]» con el aviso «Reproducí el audio en WhatsApp para transcribirlo». ✅
- Imagen suelta enviada: miniatura y «Se guardará una copia» en la vista previa; 4 copias JPEG (~200 kB) subidas a R2; miniatura y vista grande en la ficha. ✅
- Sticker: «[sticker]». ✅
- Álbum recibido (23 fotos, segunda pasada): «[álbum: 23 fotos]», recibido, por el lado de la grilla; sin media. JPEG mandadas como archivo: «[documento: N.jpeg]», sin copia (solo se copian las fotos). ✅
- Errores encontrados y arreglados en #426:
  - El álbum se descartaba. Su fila tiene `data-id="album-…"`, sin cola ni `msg-container`, y `data-testid=image-album` y el aria-label están en la fila misma, no adentro. Con la dirección arreglada, además se habría tratado como imagen.
  - Los audios, documentos y álbumes tomaban la fecha de hoy. Ahora toman la del mensaje vecino.
  Tras el arreglo: «[álbum: 9 fotos]», enviado, sin copia, con fecha correcta. ✅
- Observado, sin arreglar:
  - Un mensaje borrado («Eliminaste este mensaje») aparecía en la vista previa y el servidor lo rechazaba por vacío. Ya pasaba antes de la spec; arreglado después: el script ya no ofrece filas sin texto ni media.
  - Los mensajes ya registrados quedan en la caché local del script (`hospeda-userscript-external-ids`) y la vista previa los esconde.
  - WhatsApp no dibuja las filas lejanas, así que solo se leen los mensajes cercanos a lo visible.

## Notas de revisión interna

- Reforzado: `transcriptionId` como prueba de origen para que el cliente no pueda marcar como transcripto un texto cualquiera; renglón extra fuera del `<label>` de la vista previa; el material asociado a posteriori no crea un envío en `crm_sales_material_shares`.
- Se eligió una tabla `crm_message_media` común a enviados y recibidos en lugar de columnas en dos tablas o de usar `crm_inbound_messages.attachments` (que no existe del lado de los enviados).
- Documentación externa verificada: https://developers.openai.com/api/docs/guides/speech-to-text y https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create (05/12/2026), changelog de deprecaciones del 26/08/2026.
- Abierto para la implementación (no bloquea): el formato exacto del nombre en la tarjeta de documento y el CORS de R2.

### Audio (fase 3, 06/12/2026)

Al reproducir una nota de voz, WhatsApp Web no agrega ningún `<audio>` al DOM: llama `play()` sobre un `HTMLAudioElement` desconectado con `src` `blob:` (audio/ogg con `codecs=opus`), que se puede leer desde la página y sigue disponible después de pausar. El script engancha `HTMLMediaElement.prototype.play` por `unsafeWindow` y asigna el `blob:` a la fila cuyo botón «Reproducir mensaje de voz» (dentro de `ptt_audio_body`) se tocó.

### Copia de imágenes (fase 4, 06/12/2026)

- La copia viaja script → CRM → R2 (sección 7.3). El script no habla con R2 ni necesita permisos nuevos de Tampermonkey.
- Solo se copia una imagen sin material asociado (ni automático ni elegido a mano). Si el vendedor elige un material después, no se sube copia. Si la subida falla, la vista previa muestra el error y «Reintentar»; tocar «Registrar» de nuevo registra ese mensaje sin copia. Un CRM viejo (404 en la ruta) se trata como «sin copia», sin error.
- `GET /_api/message_media/view` responde 302 a una URL firmada de R2 de 5 minutos. La URL firmada contiene la clave del objeto (un UUID bajo `message-media/<negocio>/`): no se puede evitar con una URL firmada de R2. Lo que se garantiza es que el CRM nunca la devuelve en el cuerpo de una respuesta ni en un JSON de historial.
