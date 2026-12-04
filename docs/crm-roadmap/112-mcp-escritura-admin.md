# Spec 112 — MCP para ChatGPT: escritura acotada para administradores

Estado: **aprobada** (03/12/2026). Fase 1 de escritura sobre el MCP de la spec 108 (`docs/crm-roadmap/108-mcp-chatgpt-lectura.md`). Las decisiones de alcance las tomó el propietario antes de esta spec y se registran en §Decisiones; no se reabren acá. Sin cambios de código en esta rama.

## Problema

El MCP del CRM es de solo lectura (spec 108, en producción desde el 08/11/2026; ChatGPT conectado, última rotación de refresh token el 02/12/2026). Cuando el propietario trabaja con ChatGPT y encuentra un negocio nuevo, un dato desactualizado, una persona de contacto o un responsable equivocado, tiene que salir de la conversación y cargarlo a mano en el CRM. Eso duplica trabajo y produce errores de transcripción.

Habilitar escritura sin cuidado abre riesgos concretos: saltear las reglas de duplicados y «No contactar», duplicar lógica de negocio en SQL propio del MCP, escribir con un rol con más permisos de los necesarios, que un reintento de ChatGPT cree dos negocios, o que el historial no permita distinguir qué hizo una persona y qué hizo el asistente.

## Objetivos y no objetivos

### Objetivos

1. Cuatro herramientas de escritura para administradores: crear negocio, editar datos del negocio, cambiar responsable y crear/editar una persona del negocio.
2. Reusar exactamente la lógica de dominio que usa la app (permisos, duplicados, journal, reasignación de tareas), ejecutada como el admin autenticado sobre la conexión principal. Sin rol escritor y sin SQL de negocio duplicado.
3. Escritura apagada por defecto: scope OAuth `crm.write` con consentimiento propio y flag `CRM_MCP_WRITE_ENABLED`.
4. Cada escritura queda en Historia atribuida al admin y marcada «vía asistente».
5. Respuestas estables y legibles para el modelo: éxito, coincidencias de duplicado con su H-número y canal, y errores con código.

### No objetivos

- Vendedores: el MCP sigue siendo solo para administradores.
- **Fase 2 (fuera de alcance, solo listada):** crear, posponer y completar tareas; registrar comunicación; cambiar el estado del negocio y la marca «Verificado».
- **Nunca en el MCP:** papelera, archivar, fusionar, marcar o quitar «No contactar», confirmar o rechazar ventas, enviar mensajes o abrir canales.
- Cambiar las lecturas: siguen en el pool `crm_mcp_reader` tal como están.
- Quitar el responsable (dejar un negocio sin responsable) desde el MCP.
- Escrituras de datos de producción por parte del agente como parte del rollout.

## Decisiones (propietario, previas a esta spec)

| # | Decisión |
| --- | --- |
| D1 | Solo admin: el mismo control de hoy (admin activo en `authorized_emails`, revalidado en cada request). Sin vendedores. |
| D2 | Cliente: ChatGPT, ya conectado. El propietario vuelve a vincular al agregar `crm.write`. |
| D3 | Herramientas de fase 1: `crm_create_business`, `crm_update_business`, `crm_reassign_business`, `crm_save_contact`. |
| D4 | Las escrituras reusan la lógica de dominio de la app como el admin autenticado sobre la conexión principal. Sin rol escritor ni SQL de negocio duplicado. Las lecturas no cambian. |
| D5 | Scope nuevo `crm.write`, pedido y consentido por separado. Flag `CRM_MCP_WRITE_ENABLED` (apagado por defecto). Con flag apagado o sin scope, las herramientas de escritura no se listan y una llamada falla con un error claro. |
| D6 | Duplicados: si hay coincidencia no se escribe nada y se devuelven las coincidencias (H-número y canal). Se puede reintentar con `confirmDuplicate: true`, como «Crear igual». Una coincidencia «No contactar» no se puede pasar por alto. |
| D7 | Anotaciones `readOnlyHint:false` y `destructiveHint`/`idempotentHint` según corresponda, para que ChatGPT pida aprobación en cada llamada. Ratifica la decisión del 09/11/2026: las escrituras MCP requieren confirmación explícita y nunca envían mensajes. |
| D8 | Journal atribuido al admin, marcado como hecho vía asistente (`via:'mcp'` en metadata), mostrado en Historia como «vía asistente». |
| D9 | Configuración → ChatGPT (MCP) muestra si la escritura está habilitada. Se actualizan `docs/crm-mcp.md` y `.env.example`. |

## Hallazgos

Verificado en la rama `docs/spec-112-mcp-escritura` (cortada de `origin/staging`, que coincide con `main` en código). No se consultó producción.

### Servidor MCP actual

1. **Un solo scope fijo.** `src/server/mcp/config.ts:1` define `scope='crm.read'`. `oauth.ts:15-16` publica `scopes_supported:[scope,'offline_access']`. `oauth.ts:27-28` rechaza cualquier scope distinto de esos dos. El texto de consentimiento (`oauth.ts:40`) promete «No podrá editar, fusionar, borrar ni enviar mensajes».
2. **El access token no lleva los scopes consentidos.** El código guarda `scopes` en `crm_mcp_credentials` (`oauth.ts:48`; columna `scopes text` en `migrations/015_readonly_mcp.sql:9`), y el refresh rotado hereda `row.scopes` (`oauth.ts:76`). Pero el access token se firma siempre con la constante `scope` (`oauth.ts:74`), la respuesta devuelve esa constante (`:78`) y `access()` exige `p.scope===scope` y devuelve solo `userId` (`oauth.ts:23`). Para distinguir `crm.write` hay que firmar los scopes reales y devolverlos desde `access()`.
3. **Revalidación de admin.** `oauth.ts:19-22` (`admin()`) y `:71` vuelven a comprobar rol `admin`, `deactivated_at IS NULL` y `authorized_emails.active` en cada request y en cada intercambio de token.
4. **Registro de herramientas por request.** `routes.ts:38-60` crea un `McpServer` nuevo por POST, después de `access()` (`:40`). Por eso registrar herramientas según el flag y el scope es directo. `routes.ts:43` lo llama `hospeda-crm-readonly`. `routes.ts:44` comparte una sola constante `annotations` de solo lectura. `routes.ts:41` arma el `WWW-Authenticate` con `scope="crm.read"`. `routes.ts:18` limita el cuerpo a 64 KB.
5. **Wrapper de errores.** `routes.ts:45` (`wrap`) corre `missingGrants` del lector antes de cada herramienta y convierte errores con `classifyToolError`/`toolError` (`safe.ts:1-17`). Los códigos son de lectura (`grant_missing`, `reader_unsafe`, …), y `permission_denied` se describe como «Falta configurar el acceso de lectura». Las escrituras necesitan su propio wrapper: no dependen de los grants del lector y tienen otros códigos.
6. **Lecturas aisladas.** `data.ts:12-21` abre transacciones `READ ONLY` y rechaza un rol con privilegios de escritura. Las escrituras no pasan por `read()`.
7. **Diagnóstico.** `src/endpoints/mcp_diagnostics.ts:11-22` devuelve `enabled`, `configOk`, grants, `lastTokenIssuedAt` y `scopes:[scope,'offline_access']` (`:20`). El tipo está en `mcp_diagnostics.schema.ts:2`. El panel es `src/components/McpDiagnostics.tsx:12-14` («Estado de solo lectura…»), montado en `src/pages/settings.tsx:124,187`.
8. **Tests y documentación.** `scripts/test-mcp.ts:41,53,70` fija el challenge con `crm.read`, el scope pedido y la lista exacta de herramientas. `src/server/mcp/contracts.spec.ts` cubre los contratos de salida. `.env.example:48-54` todavía dice «not enabled in production». `docs/crm-mcp.md:13` afirma que el MCP no permite editar.

### Lógica de dominio que se reusa

9. **Crear ya es una función con actor explícito.** `src/endpoints/commercial.ts:123-151` exporta `createAccount(trx,user,input)`, y `src/helpers/businessRequests.ts:10,112-113` ya la llama con otro actor fuera de una request HTTP. Eso es precedente directo. Incluye: rubro obligatorio (`:128-129`), responsable = actor salvo que un admin elija otro (`:130-132`), chequeo de parecido en servidor (`:137-139`), bloqueo No contactar sin excepción, admin incluido (`:140`), alta como «Verificado» por el actor (`:141`), journal `account_created` (`:145`) e **idempotencia por `requestKey`** (uuid; `:124-127`).
10. **Editar está en una función no exportada.** `editAccount(trx,user,input)` (`commercial.ts:160-197`) recibe actor explícito, pero no se exporta. Exige `nombre` (lo escribe siempre, `:189`, y el schema lo requiere en `commercial.schema.ts:26`). Rechaza `personName` (`:163`). Solo un admin cambia el responsable (`:165-166`), y lo hace delegando en `updateBusinessFields` (`:195`). Journal `account_updated` con before/after (`:194`).
11. **Guardar persona está embebida en el `switch`.** `contact_save` vive inline en `post()` (`commercial.ts:268-283`): `lockedAccount` + `assertAccountWritable`, manejo de `isPrimary` con journal `contact_primary_changed` (`:274-278`), insert/update y journal `contact_created|contact_updated` (`:281`). El servidor no chequea duplicados ni No contactar para el teléfono de la persona: el aviso «Entendido» es solo del cliente (`src/components/CommercialEditor.tsx:91-94,149`) y el servidor solo guarda `personPhoneDncAcknowledged` en el journal (`:281`).
12. **El handler HTTP solo agrega sesión y transacción.** `post()` (`commercial.ts:211-219`) hace `getServerUserSession`, `commercialMutation.parse`, `db.transaction()` y `setWorkActor(trx,user)` (`src/helpers/workAudit.ts:5-7`, que fija `crm.actor_email` para los triggers). El MCP necesita lo mismo con el actor cargado desde `users.id`.
13. **Reasignar.** `updateBusinessFields(trx,ids,{assignedUserEmail},actor)` (`src/helpers/updateBusinessFields.ts:44-72`) amplía a los negocios vinculados (`:45-50`), controla `assertAccountWritable` y `assertActiveAssignee` (`:53-54`), escribe `responsibleFields` (referido en modo pase deja de estar referido, `:30-33`), journal `account_updated` (`:68`) y llama `afterResponsibleChange` (`:20-25`). Esa función mueve las tareas pendientes con `reassignPendingTasks` (`src/helpers/businessWorkflow.ts:105-112`): las del responsable anterior y las automáticas sin dueño, regla del propietario del 02/12/2026, spec 111 `:343`. Además avisa `business_assigned` al nuevo responsable. Ya la usan `commercial.ts:195`, `leads_bulk_POST.ts:44` y `businessRequests.ts:158`. **No hace falta extraer nada.**
14. **Errores del dominio.** `WorkflowError(message,status,code,extra)` (`src/helpers/workflowHttp.ts:15-16`) con códigos `DUPLICATE_BLOCKED`, `DO_NOT_CONTACT`, `RUBRO_REQUIRED`, `REQUEST_KEY_REUSED`. `CrmForbidden` lo lanza `crmPermissions.ts`. `assertActiveAssignee` (`src/helpers/activeAssignee.ts:6-11`) y `setAccountClassifications` (`src/helpers/accountClassification.ts:44`) lanzan `Error` plano con mensaje para el usuario.

### Duplicados (política «opción 4», PR #395, `docs/decisiones.md:12-18`)

15. **Al crear:** `findSimilarBusinesses` (`src/helpers/businessDuplicates.ts:203-211`), con `findContactConflicts` sin límite y con tope `CONFLICT_ROW_CAP` que falla cerrado (`:131-155`). Para comparar teléfonos usa `exactPhoneSql` (`:142`). Devuelve `DuplicateCandidate` (`businessDuplicateMatch.ts:175`: `id`, `code` H-número, `name`, `city`, `relation`, `reason` = canal `name|phone|whatsapp|instagram|email`, `via` `business|person`, `doNotContact`, `ownerName?`) y un `DuplicateBlock` (`:209`, `:235`). **Admin:** `confirmDuplicate` siempre pasa el bloqueo de parecido (`commercial.ts:138-139`), pero `findNewDncBlocker` (`business_duplicate_check.ts:73`) rechaza después con `DO_NOT_CONTACT`, sin confirmación posible (`commercial.ts:140`). **Vendedor:** solo confirma si todos los bloqueos son negocios propios y activos.
16. **Al editar:** solo cuentan los valores de contacto que **cambiaron**, normalizados (`commercial.ts:173-174`). Una coincidencia No contactar por nombre+ciudad rechaza siempre, admin incluido (`:177-178`, `findNewDncMatches` en `business_duplicate_check.ts:80`). Una coincidencia No contactar por teléfono, WhatsApp o Instagram entra en `editDuplicateBlock` (`businessDuplicateMatch.ts:313-329`), y ahí **el admin sí puede confirmar** (`confirmable:true`, `:320-322`); el vendedor no.
17. **Diferencia con D6.** D6 dice que una coincidencia No contactar no se puede pasar por alto. En la app eso es cierto al crear, pero no al editar por dato de contacto: el admin puede «Guardar igual» (hallazgo 16). En la persona, la app avisa y deja seguir con «Entendido» (hallazgo 11). Esta spec aplica D6 tal como está escrita: en el MCP ninguna coincidencia No contactar es confirmable. Para eso hace falta un parámetro en `editAccount` y un chequeo en el guardado de persona (ver §Bloque A y Pregunta 1).

### Journal e Historia

18. **Varios escritores del journal.** `crm_commercial_journal` tiene `metadata jsonb` (`migrations/004_commercial_foundation.sql:56-65`). Las herramientas de fase 1 escriben por `journal()` en `commercial.ts:102-104`, `setAccountClassifications` (`accountClassification.ts:53`) y `updateBusinessFields` (`updateBusinessFields.ts:39,68`). Hay además un trigger que registra `leandro_referral_changed` cuando una reasignación quita el modo pase (`migrations/077_referral_mode.sql:90-105`). Ese trigger no ve metadata de la aplicación.
19. **Historia.** `src/helpers/businessHistoryServer.ts:64-79` proyecta el journal a `business_created`, `person`, `data_updated` y `assignment`, y `:127-130` arma cada ítem. El tipo es `TimelineItem` (`src/endpoints/business_timeline_GET.schema.ts:22-46`) y el texto sale de `timelineLine` (`src/helpers/businessRecord.ts:163-168`): subtítulo con el nombre del actor. `account_classifications_changed` no se muestra en Historia. La reasignación de tareas no se registra en el journal: la línea «Negocio asignado a …» la representa.

## Diseño

### Flujo de una llamada de escritura

1. `routes.ts`: `access()` devuelve `{userId,scopes}`. `writeAllowed = config().writeEnabled && scopes.includes('crm.write')`.
2. Si `writeAllowed`, se registran las cuatro herramientas con el wrapper `writeWrap`. Si no, no se registran. Un filtro (`src/server/mcp/writeGate.ts`, `gateWriteCalls`) envuelve `transport.onmessage` después de `server.connect` y mira cada mensaje JSON-RPC (también los de un lote), sin leer el cuerpo HTTP crudo: un `tools/call` a una de las cuatro herramientas recibe un resultado `isError:true` con `MCP_WRITE_DISABLED` (flag apagado) o `MCP_SCOPE_MISSING` (flag encendido, token sin scope). Este último lleva `_meta["mcp/www_authenticate"]` pidiendo `scope="crm.read crm.write"` (con `error_description` en ASCII, RFC 6750 §3) para que ChatGPT ofrezca volver a vincular (spec 108, hallazgo 11). Así el error es claro aunque el SDK respondería «tool not found».
3. `writeWrap` abre `db.transaction()` en la conexión principal y hace `SET LOCAL statement_timeout TO '10s'`. Carga el actor con `SELECT id,email,display_name,role FROM users JOIN authorized_emails … WHERE users.id=$1 AND role='admin' AND deactivated_at IS NULL AND active FOR SHARE`: si no está, devuelve `PERMISSION_DENIED`. Después hace `setWorkActor(trx,actor)`, valida la entrada con Zod, aplica la puerta del negocio (ver abajo), llama a la función de dominio con `{...actor,via:'mcp'}` y mapea el resultado.
4. La puerta del negocio (solo en update, reassign y contact) bloquea el negocio con `lockAccounts`. Inexistente o en papelera → `NOT_FOUND`. Fusionado → `MERGED` con `mergedIntoId`: no se sigue al destino, igual que las lecturas (`readTools.ts:39`).

### Reglas transversales

- **Solo admin**, revalidado por `access()` y otra vez dentro de la transacción (punto 3).
- **Sin envíos:** ninguna herramienta crea mensajes, borradores, aperturas de canal, tareas ni comunicaciones. Las descripciones lo dicen y dicen que guardar datos no prueba contacto.
- **Texto no confiable.** Lo que llega en la entrada puede venir de contenido que el modelo leyó (web, mensajes). Se valida con Zod `.strict()` y límites de largo, se recortan los espacios, se rechazan caracteres de control (salvo `\n` en notas), los emails pasan `z.string().email()`, los links tienen que ser `http(s)` y el Instagram pasa por `canonicalInstagramProfile`. Se guarda como dato y nunca se interpreta. La salida repite solo los campos guardados, marcados `untrusted:true` cuando son libres.
- **Límites:** cuerpo de 64 KB (ya existe) y como máximo 30 escrituras por admin cada 10 minutos, con un contador en memoria por proceso (Coolify corre una instancia; se reinicia en cada deploy). Si se excede → `RATE_LIMITED`, sin escribir.
- **Logs:** un evento `mcp_write` con `{tool,code,durationMs,accountId?}`. Nunca entrada, nombres, teléfonos, emails, tokens ni mensajes de error crudos. Un error no clasificado registra `mcp_write_error` con `code:'INTERNAL'` y nada más.
- **Mapeo de errores:** `WorkflowError` 400 → `VALIDATION` (mensaje del dominio, una línea, máximo 300 caracteres). 404 → `NOT_FOUND`. `DUPLICATE_BLOCKED` → `DUPLICATE_MATCH` o `DUPLICATE_DO_NOT_CONTACT`. `DO_NOT_CONTACT` → `DUPLICATE_DO_NOT_CONTACT`. `REQUEST_KEY_REUSED` → `VALIDATION`. `CrmForbidden` → `PERMISSION_DENIED`. `BusinessFieldsConflict` → `CONFLICT`. `ZodError` → `VALIDATION` con las rutas de los campos, sin valores. Cualquier otro `Error` → `INTERNAL` sin mensaje. Los casos de `Error` plano con mensaje útil (responsable inactivo, verticales inválidas) se prevalidan en el adaptador antes de llamar al dominio.

### Forma de respuesta

Éxito: `{ok:true, ...}`. Falla: resultado `isError:true` cuyo texto es el JSON `{ok:false, code, message, ...extra}`. Los códigos de escritura van en mayúsculas y no cambian los de lectura de `safe.ts`.

| Código | Cuándo |
| --- | --- |
| `MCP_WRITE_DISABLED` | Flag apagado. |
| `MCP_SCOPE_MISSING` | Token sin `crm.write`. |
| `PERMISSION_DENIED` | El actor ya no es admin autorizado, o el dominio lo prohíbe. |
| `VALIDATION` | Entrada inválida o regla de dominio (rubro, email, responsable inactivo, >8 verticales). |
| `NOT_FOUND` / `MERGED` | El negocio o la persona no existe o está en papelera / el negocio está fusionado (`mergedIntoId`). |
| `DUPLICATE_MATCH` | Hay coincidencias confirmables: no se escribió nada. Devuelve `matches` y `confirmable:true`. |
| `DUPLICATE_DO_NOT_CONTACT` | Alguna coincidencia es No contactar: no se puede confirmar. Devuelve `matches`. |
| `CONFLICT` | Los datos cambiaron durante la operación (grupo vinculado, etc.). |
| `RATE_LIMITED` / `INTERNAL` | Límite excedido / error no clasificado. |

`matches[]` = `{id, code:'H123', name, city, matchedChannel:'name'|'phone'|'whatsapp'|'instagram'|'email', via:'business'|'person', relation:'mine'|'other'|'unassigned'|'archived', doNotContact, untrusted:true}`, con un máximo de 10 (`DUPLICATE_CANDIDATE_LIMIT`). Nunca lleva emails del equipo: `ownerName` es el nombre visible.

### Confirmación de duplicados e idempotencia

- `confirmDuplicate:true` exige `confirmedMatchIds` (de 1 a 10 ids). El servidor vuelve a correr el chequeo y solo acepta si todo bloqueo actual está en `confirmedMatchIds`. Si aparece uno nuevo, responde otra vez `DUPLICATE_MATCH` sin escribir. Es el equivalente de «Crear igual queda atado a los datos que se confirmaron» (`decisiones.md:18`). También cubre un reintento de ChatGPT después de una creación confirmada que sí se guardó: el negocio recién creado aparece como bloqueo nuevo y no se crea un segundo.
- `crm_create_business` acepta un `requestId` (uuid) opcional, que se pasa como `requestKey` a `createAccount`. La idempotencia ya existe en `commercial.ts:124-127`, así que no cuesta nada. Si se repite, devuelve el mismo negocio con `created:false`. La descripción le pide al modelo reusar el `requestId` al reintentar.
- Sin `requestId`, un reintento de una creación no confirmada choca con el negocio recién creado (nombre, teléfono) y vuelve `DUPLICATE_MATCH`. No se duplica.
- Edición y reasignación son idempotentes: reaplicar los mismos valores no cambia datos. `editAccount` igual escribe un `account_updated` sin campos cambiados, que Historia descarta (`businessHistoryServer.ts:129`). Para no ensuciar el journal, el adaptador devuelve `changed:false` sin llamar al dominio cuando ningún campo difiere.
- Crear una persona sin `contactId`: si el negocio ya tiene una persona activa con el mismo nombre normalizado y el mismo teléfono o email, devuelve esa persona con `created:false` sin escribir. Es una guarda solo del MCP, para reintentos.

## Herramientas

Ids como string `^[1-9][0-9]{0,17}$` (el `id` de `routes.ts:13`). Textos `trim()`. `null` borra el campo y omitirlo lo deja como está.

### `crm_create_business`

Anotaciones: `readOnlyHint:false, destructiveHint:false, idempotentHint:false, openWorldHint:false`.

| Campo | Tipo |
| --- | --- |
| `name` | string 1–300, obligatorio |
| `rubro` | enum `Alojamiento`/`Gastronomía`/`Experiencias` (`myBusinessRubros`), obligatorio |
| `subtipo` | string ≤200, opcional |
| `city`, `province`, `address` | string ≤200 / ≤200 / ≤500, opcional |
| `phone`, `whatsapp` | string ≤50 con al menos 6 dígitos, opcional |
| `email` | email ≤320, opcional |
| `website`, `googleMapsUrl`, `instagram`, `facebook`, `airbnb`, `booking`, `turismoEntreRios`, `mercadoLibre` | string ≤500 (URL `http(s)`, salvo `instagram`, que se canoniza), opcional |
| `notes` | string ≤2000 (`businessNotes`), opcional |
| `personName`, `personRole` | string 1–300 / ≤200, opcional (persona principal, como «Con quién hablaste») |
| `responsibleUserId` | id de `users` (el de `crm_catalogs sellers`), opcional. Por defecto, el admin. Tiene que ser un usuario activo con invitación aceptada |
| `requestId` | uuid, opcional |
| `confirmDuplicate` + `confirmedMatchIds` | boolean + string[] 1–10 (obligatorio si `confirmDuplicate`) |

Salida: `{ok:true, created:boolean, business:{id, code, name, city, responsibleName, verified:true}}`. Llama a `createAccount` con `assignedUserEmail` resuelto desde `responsibleUserId`. Ante `DUPLICATE_BLOCKED`, el adaptador corre `findNewDncBlocker` con los mismos valores para decidir entre `DUPLICATE_MATCH` y `DUPLICATE_DO_NOT_CONTACT`: así nunca invita a confirmar algo que el paso de la línea 140 va a rechazar.

### `crm_update_business`

Anotaciones: `readOnlyHint:false, destructiveHint:true` (sobrescribe o borra valores), `idempotentHint:true, openWorldHint:false`.

Campos: `businessId` (obligatorio). Los mismos datos que en crear, todos opcionales y aceptando `null`, salvo `name`, que acepta 1–300 sin `null`: si se omite, el adaptador manda el nombre actual porque `editAccount` lo exige. `classifications`: array ≤8 de `{tipo,subtipo|null}`, opcional (prevalidado contra el catálogo activo). `otherLinks`: array ≤20 de URLs `http(s)` (`verificationUrls`). `confirmDuplicate` + `confirmedMatchIds`. No acepta responsable (eso va por `crm_reassign_business`) ni personas. Al menos un campo de datos es obligatorio.

Salida: `{ok:true, changed:boolean, business:{id, code}, changedFields:string[]}` (claves de `BUSINESS_DATA_FIELD_LABELS`). Llama a `editAccount(trx,actor,input,{dncConfirmable:false})`.

### `crm_reassign_business`

Anotaciones: `readOnlyHint:false, destructiveHint:true` (mueve tareas pendientes de otra persona), `idempotentHint:true, openWorldHint:false`.

Campos: `businessId`, `responsibleUserId` (obligatorios). Prevalida que el usuario esté activo y con invitación aceptada (si no, `VALIDATION`). Si ya es el responsable efectivo → `changed:false`.

Salida: `{ok:true, changed:boolean, responsibleName, businesses:[{id, code}]}`, incluidos los negocios vinculados que se movieron juntos. La descripción explica que las tareas pendientes del responsable anterior en esos negocios pasan al nuevo, que las de otras personas quedan donde están, que el nuevo responsable recibe un aviso y que un negocio referido en modo pase deja de estarlo. Llama a `updateBusinessFields(trx,[businessId],{assignedUserEmail},actor)`, como `commercial.ts:195`.

### `crm_save_contact`

Anotaciones: `readOnlyHint:false, destructiveHint:true` (al editar sobrescribe), `idempotentHint:false, openWorldHint:false`.

Campos: `businessId` (obligatorio), `contactId` (opcional: si viene, edita), `name` 1–300, `role` ≤200, `phone` ≤50, `email` ≤320, `preferredChannel` ≤50, `isPrimary` boolean (por defecto false; si es true, la persona principal anterior deja de serlo), `notes` ≤2000. Antes de guardar, si el teléfono es nuevo o cambió, corre `findDncPhoneBusinessesForPeople` (`business_duplicate_check.ts:101`) excluyendo el negocio: si hay coincidencias, devuelve `DUPLICATE_DO_NOT_CONTACT` con nombre y ciudad de esos negocios, sin opción de confirmar.

Salida: `{ok:true, created:boolean, contact:{id, name, isPrimary}, business:{id, code}}`. Llama a la nueva `saveContact(trx,actor,input)`.

## Bloques

### A. Preparación del dominio (sin cambio de comportamiento en la app)

1. `commercial.ts`: exportar `editAccount` y agregarle `options:{dncConfirmable?:boolean}` (por defecto `true`, como hoy). `editDuplicateBlock` recibe `dncConfirmable` (por defecto `admin`) y, cuando es `false`, una coincidencia No contactar devuelve `confirmable:false`.
2. Extraer el cuerpo de `contact_save` (`commercial.ts:269-282`) a `export async function saveContact(trx,user,input)`. El `case` pasa a llamarla. Son unas 15 líneas que se mueven sin cambio de lógica.
3. `via`: agregar `via?:'mcp'` opcional al tipo de actor de `commercial.ts:30`, `accountClassification.ts`, `updateBusinessFields.ts` y `editDuplicateBlock` donde haga falta. Los cuatro `insertInto('crmCommercialJournal')` de hallazgo 18 agregan `...(actor.via?{via:actor.via}:{})` a `metadata`. **Sin migración.** El trigger de referido (`077`) no lo lleva: es una limitación aceptada, porque la línea de asignación del mismo momento sí lo lleva.
4. Tests: `businessDuplicateMatch.spec` (`dncConfirmable:false`), regresión de `contact_save` sin cambios, `via` presente solo cuando el actor lo trae.

Tamaño estimado: unas 60 líneas cambiadas. La extracción es chica porque crear y reasignar ya son funciones con actor explícito.

### B. OAuth, flag y gating (sin herramientas nuevas)

1. `config.ts`: `writeScope='crm.write'` y `writeEnabled = env.CRM_MCP_WRITE_ENABLED==='1'` (solo tiene efecto con MCP habilitado).
2. `oauth.ts`: `scopes_supported` agrega `crm.write` solo con el flag. `authorizeParams` acepta `crm.write` solo con el flag. El consentimiento muestra un texto aparte si se pide escritura («ChatGPT podrá crear y editar negocios y personas y cambiar responsables, con tu aprobación en cada caso. No podrá borrar, archivar, fusionar, cambiar «No contactar», confirmar ventas ni enviar mensajes.»). El access token lleva `scope` = scopes consentidos sin `offline_access` y la respuesta del token también. `access()` acepta tokens cuyo `scope` contenga `crm.read` (los tokens viejos con `crm.read` siguen valiendo) y devuelve `{userId,scopes}`.
3. `routes.ts`: filtro de `tools/call` (Diseño, punto 2). El nombre del servidor pasa a `hospeda-crm`. El challenge `WWW-Authenticate` no cambia para lectura.
4. Diagnóstico y panel: `mcp_diagnostics` agrega `writeEnabled:boolean`, y `scopes` incluye `crm.write` cuando corresponde. `McpDiagnostics.tsx` muestra «Escritura: habilitada / deshabilitada» y una línea que explica que hay que volver a vincular ChatGPT con `crm.read crm.write offline_access`.
5. Tests: unitarios de `authorizeParams` con el flag encendido y apagado, de los scopes del token, de `access()` con tokens viejos y nuevos, y de `McpDiagnostics.spec`/`mcp_diagnostics.spec`.

### C. Herramientas de escritura

1. `src/server/mcp/write.ts` (nuevo): `writeWrap`, carga del actor, puerta del negocio, mapeo de errores, rate limit y logs.
2. `src/server/mcp/writeTools.ts` (nuevo): schemas Zod, adaptadores de las cuatro herramientas, `matches` y respuestas. Cada archivo queda por debajo de 500 líneas.
3. `routes.ts`: registro condicional con anotaciones por herramienta.
4. Depende de A y B.

### D. Historia «vía asistente»

1. `businessHistoryServer.ts:75-78`: agregar `'via',j.metadata->>'via'` al `jsonb_build_object`. En `:127-130`, `business_created`, `person`, `data_updated` y `assignment` llevan `viaAssistant:boolean`.
2. `TimelineItem`: `viaAssistant?:boolean` en esos cuatro tipos. `timelineLine`: el subtítulo pasa a «{actor} · vía asistente», o «vía asistente» si el nombre está oculto.
3. `crm_business_history` (lectura) ya devuelve `metadata` redactada: `via` no es email y queda visible. No hace falta cambiarlo.
4. Depende de A.

### E. Documentación, entorno y CI

`docs/crm-mcp.md` (sección de escritura, códigos, re-vinculación y rollback), `.env.example` (`# CRM_MCP_WRITE_ENABLED=1`, apagado por defecto, y quitar «not enabled in production»), `docs/decisiones.md` (D1–D9), `estado-desarrollo.md` y `pendientes.md` al cierre. Script `test:mcp-write` en `package.json` y en `.github/workflows/ci.yml` después de `test:mcp`.

| PR | Bloque | Depende de |
| --- | --- | --- |
| 1 | A | — |
| 2 | B | — (en paralelo con 1) |
| 3 | D | 1 |
| 4 | C | 1, 2 |
| 5 | E | 3, 4 |

Todos a `staging`, con typecheck, tests enfocados y build en verde antes de abrir.

## Tests

**Unitarios (Vitest, junto al código):**
- `writeTools.spec.ts`: schemas (`.strict()`, límites, emails, URLs, Instagram, caracteres de control, `confirmDuplicate` sin `confirmedMatchIds` → error, update sin campos → error), anotaciones por herramienta y mapeo `DuplicateCandidate` → `matches` sin `@`.
- `write.spec.ts`: gating (`writeEnabled` × scopes → registra / `MCP_WRITE_DISABLED` / `MCP_SCOPE_MISSING` con `_meta`), mapeo de cada tipo de error (un `Error` plano devuelve `INTERNAL` sin filtrar el mensaje), rate limit y logs sin PII (con un spy de `logLine`).
- `oauth` y diagnóstico: como en §B.5. `businessRecord.spec.ts`: subtítulo «vía asistente». `contracts.spec.ts`: contrato de `matches`.

**Integración (`scripts/test-mcp-write.ts`, al estilo de `test-mcp.ts`, en una base descartable):**
1. Flag apagado: `tools/list` no muestra las cuatro herramientas, y `tools/call` devuelve `MCP_WRITE_DISABLED` sin escribir.
2. Flag encendido y token `crm.read`: no se listan y la llamada devuelve `MCP_SCOPE_MISSING`. Con `crm.read crm.write` se listan las 16 herramientas.
3. Admin desactivado o fuera de `authorized_emails` entre dos llamadas: 401. Vendedor: no puede autorizar (como hoy).
4. `crm_create_business`: éxito (H-número, «Verificado», responsable, persona principal); `requestId` repetido → `created:false`; duplicado por teléfono → `DUPLICATE_MATCH` sin fila nueva; `confirmDuplicate` con `confirmedMatchIds` correctos → crea; con un bloqueo nuevo fuera de la lista → `DUPLICATE_MATCH`; coincidencia No contactar → `DUPLICATE_DO_NOT_CONTACT`, que se mantiene con `confirmDuplicate`.
5. `crm_update_business`: éxito con `changedFields`; sin cambios → `changed:false` y ningún journal nuevo; teléfono de otro negocio → `DUPLICATE_MATCH` y luego confirmación; teléfono de un negocio No contactar → `DUPLICATE_DO_NOT_CONTACT`, aun confirmando; fusionado → `MERGED`; en papelera → `NOT_FOUND`.
6. `crm_reassign_business`: tareas pendientes del responsable anterior y automáticas sin dueño pasan al nuevo, las de un tercero quedan; el vinculado se mueve; aviso `business_assigned`; usuario inactivo → `VALIDATION`.
7. `crm_save_contact`: crear, editar, `isPrimary` desmarca al anterior, reintento con los mismos datos → `created:false`, teléfono de negocio No contactar → `DUPLICATE_DO_NOT_CONTACT`.
8. Journal: cada escritura deja `metadata.via='mcp'`, con `actor_email` y `actor_name` del admin. `business_timeline` devuelve `viaAssistant:true`.
9. Lectura intacta: el pool lector sigue sin privilegios de escritura y `missingGrants` no cambia.

`scripts/test-mcp.ts` se actualiza solo en lo que B cambia (lista de herramientas con el flag apagado y scope en la respuesta del token).

## Rollout

1. Mergear los PRs a `staging` con CI en verde. La promoción a `main` y el deploy los decide el propietario. Se despliega con `CRM_MCP_WRITE_ENABLED` sin definir: comportamiento idéntico al actual.
2. El propietario define `CRM_MCP_WRITE_ENABLED=1` en Coolify y redeploya.
3. El propietario vuelve a vincular ChatGPT pidiendo `crm.read crm.write offline_access` y acepta el consentimiento de escritura. Verifica el panel: escritura habilitada y token emitido.
4. Smoke del propietario sobre un negocio de prueba creado por él: crear (y repetir para ver `DUPLICATE_MATCH`), editar un dato, agregar una persona y cambiar el responsable. Revisa Historia («vía asistente») y los logs, sin datos personales. El agente no escribe datos de producción en ningún paso.
5. Rollback: `CRM_MCP_WRITE_ENABLED=0` (o sin definir) y redeploy. Las herramientas desaparecen y las lecturas siguen. Con el flag apagado, cada refresh emite el access token y la credencial rotada sin `crm.write`, y el POST de consentimiento rechaza `crm.write` (`invalid_request`). Por eso, al volver a encenderlo hace falta un consentimiento nuevo. Para cortar todo, `CRM_MCP_ENABLED=0` como en la spec 108.

## Riesgos

- **Inyección de instrucciones:** un texto leído por el modelo puede inducir una escritura. Mitigación: aprobación de ChatGPT en cada llamada (D7), solo cuatro operaciones reversibles, ninguna que contacte, validación estricta y journal «vía asistente».
- **Confirmación ciega de duplicados:** el modelo podría mandar `confirmDuplicate:true` sin preguntar. Mitigación: `confirmedMatchIds` atado a las coincidencias devueltas, y No contactar nunca confirmable.
- **Divergencia con la app:** como se reusa el dominio, cualquier cambio de reglas en la app aplica también al MCP. Los tests de integración del MCP detectan regresiones de contrato.
- **Rate limit en memoria:** no se comparte entre réplicas. Hoy hay una sola instancia; si se escala, hay que moverlo a la base.
- **Re-vinculación manual (aceptado por el propietario):** sin `crm.write` las herramientas de escritura no se listan, así que ChatGPT no va a llegar solo a la llamada que devuelve `MCP_SCOPE_MISSING` con `_meta["mcp/www_authenticate"]` y no va a mostrar la re-vinculación automáticamente. El propietario vuelve a vincular una vez a mano pidiendo `crm.read crm.write offline_access`.
- **Apagar el flag quita la escritura de las credenciales:** un refresh con el flag apagado guarda la credencial rotada sin `crm.write`. Al reencender el flag, la conexión sigue solo con lectura hasta un consentimiento nuevo.
- **Token con escritura robado:** dura 1 h (access) y 30 días (refresh). Revocación: apagar el flag, o desvincular en ChatGPT (`/mcp/oauth/revoke`).

## Decisiones sobre las preguntas abiertas (propietario, 03/12/2026)

1. **No contactar más estricto que la app (hallazgo 17): confirmado.** En el MCP, una edición o una persona cuyo teléfono, WhatsApp, Instagram o email coincide con un negocio No contactar se bloquea siempre (`DUPLICATE_DO_NOT_CONTACT`), aunque en la app el admin pueda «Guardar igual» o seguir con «Entendido». Ese caso se resuelve desde la app.
2. **Escribir sobre un negocio No contactar o archivado: permitido**, igual que en la app (`crmPermissions.ts:46-51`). Corregir datos, agregar personas o cambiar el responsable no implica contacto.
3. **Alta «Verificado»: se mantiene.** Un negocio creado vía asistente nace «Verificado», como cuando lo carga un admin en la app (`commercial.ts:141`).

## Notas de revisión interna

- Las referencias `archivo:línea` corresponden a esta rama. Los números de `updateBusinessFields.ts` y `businessHistoryServer.ts` se verificaron leyendo el archivo; conviene revalidarlos al implementar porque `staging` se mueve.
- No se verificó en producción el `scopes` de la credencial actual de ChatGPT. Por el código (hallazgo 2), un refresh rotado conserva `crm.read offline_access`, así que hace falta volver a vincular (D2).
- Hay que confirmar al implementar el comportamiento del SDK `@modelcontextprotocol/sdk` ante un `tools/call` a una herramienta no registrada y el soporte de ChatGPT para `_meta["mcp/www_authenticate"]` en un resultado de herramienta. Si ChatGPT no lo usa, el texto del error igual indica que hay que volver a vincular.
- Alternativa descartada para `via`: un trigger `BEFORE INSERT` en `crm_commercial_journal` que lea un GUC `crm.via` (sería la migración 079). Cubriría también las filas que escriben triggers (referido; en fase 2, los cambios de estado de `068`). Se descartó para la fase 1 porque D8 prefiere metadata sin migración. **Hay que reevaluarla al planificar la fase 2**, porque los cambios de estado se registran por trigger.
- El adaptador de crear corre `findNewDncBlocker` una vez más ante `DUPLICATE_BLOCKED`. Es una consulta extra solo en el camino de error, aceptable.
- `businessRequests.ts:10` ya importa `createAccount` desde `endpoints/commercial`. El MCP sigue el mismo camino y no se crea una capa de servicio nueva (KISS). Si `commercial.ts` (328 líneas) se acerca a 500 con los cambios, mover `createAccount`/`editAccount`/`saveContact` a `src/helpers/businessWrites.ts` en el mismo PR A.
- `safe.ts:17` describe `permission_denied` como un problema del lector. Las escrituras no reusan `toolError`, para no mezclar los mensajes.
