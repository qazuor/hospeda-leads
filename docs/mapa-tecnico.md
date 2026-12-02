# Mapa técnico para continuar el CRM

Consultar archivos reales: este mapa orienta y no reemplaza la lectura de contratos ni permisos.

## Dónde trabajar

| Área | Ubicación |
|---|---|
| Rutas API y middleware (registro de rutas, salud, estáticos) | `src/server/app.ts` (desde #114; `src/server/index.ts` solo arranca el servidor) |
| MCP | `src/server/mcp/` |
| Páginas y estilos de página | `src/pages/` |
| Componentes compartidos | `src/components/`, `src/components/ui/` |
| Contratos cliente/servidor | `src/endpoints/` (schemas Zod, tipos y serializers SuperJSON) |
| Presencia de usuarios | `src/endpoints/presence.ts`, `presence.schema.ts`, `src/helpers/usePresenceHeartbeat.ts`, `src/components/OnlineUsersIndicator.tsx`, `userscript/src/presence.ts`; rutas en `src/server/app.ts`; tabla `user_presence` desde la migración 063 |
| Negocios y personas (alta, edición, archivo, Papelera, derivación, No contactar) | `src/endpoints/commercial.ts`, `commercial.schema.ts` |
| Listado/proyección heredada compatible | `src/endpoints/leads_GET.ts`, `src/helpers/businessTable.ts` |
| Columnas agrupadas de Negocios (definiciones, líneas visibles, popover de tabla y editor) | `src/helpers/businessColumnGroups.ts`, `src/endpoints/business_column_groups.ts`, `src/components/BusinessColumnGroupsEditor.tsx`, `src/components/BusinessColumnGroupCell.tsx`; renderizado de tabla/grilla en `src/pages/business-list.tsx`; preferencias en `businessListPreferences.ts` |
| Tareas (Mis tareas, Hecha, Posponer con motivo, calendario) | `src/endpoints/work.ts`, `work.schema.ts`, `src/components/tasks/` |
| Comunicación e email entrante | `src/endpoints/communication.ts`, `src/endpoints/inbound.ts`, `src/helpers/inboundEmail.ts`, `src/helpers/emailReply.ts`, `src/helpers/emailReplyPure.ts`, `src/helpers/smtpTransport.ts`, `src/helpers/communicationService.ts` (respuestas, tareas resueltas por respuesta y delegación atada a tarea), `src/components/ResponseRecordDialog.tsx`, `src/components/TaskContactDialog.tsx` y `src/components/CommunicationPanel.tsx` |
| Email entrante F1 | `src/endpoints/inbound.ts`, `src/helpers/inboundEmail.ts`, migración `037_inbound_messages.sql`, Worker Cloudflare en `workers/inbound-email/` |
| Instagram Direct | `src/endpoints/inboundInstagram.ts`, `src/helpers/instagram.ts`, `src/helpers/instagramMeta.ts`, migración `045_instagram_direct.sql`; webhook verificado con HMAC sobre el cuerpo crudo y token cifrado AES-GCM |
| User script WhatsApp F3 | `src/endpoints/userscript.ts`, `src/helpers/userscriptPure.ts`, pantalla `/userscript`, migración `039_userscript.sql`, estático público `dist/userscripts/` |
| Recursos/versiones/descarga | `src/endpoints/resources.ts`, miniaturas/visor y biblioteca |
| Calidad e importación | `src/endpoints/dataQuality.ts`, `businessImport.ts` y schemas |
| Clasificaciones de negocios | Tabla `crm_account_classifications`; reglas/escritura única en `src/helpers/accountClassification.ts`; parser CSV en `src/helpers/classificationImport.ts`; carga de verticales adicionales vía `scripts/load-account-classifications.mjs` (dry run por defecto) |
| Búsqueda global de entidades | `src/endpoints/search.ts`, `search.schema.ts`, paleta del header |
| Historial global | `src/endpoints/lead_journal_GET.ts`, `src/helpers/globalHistoryServer.ts`, `auditChanges.ts`, `src/pages/history.tsx` |
| DB/mapeo de identificadores | `src/helpers/db.tsx`, `src/helpers/schema.tsx` |
| Permisos/autenticación | Helpers de sesión/usuario y guards compartidos; comprobar también el endpoint afectado |
| Permisos de negocio (lectura/escritura, archivado, No contactar, datos de contacto 8A) | `src/helpers/crmPermissions.ts`: `assertAccountViewable` (solo lecturas; el responsable ve su negocio archivado/No contactar), `assertAccountReadable`/`assertAccountWritable` (escrituras; no aflojar) y `assertContactDataWritable` (8A) |
| Quién registra/levanta No contactar (D1) | `src/helpers/doNotContactPermission.ts` (+ `.spec.ts`) |
| Cancelación de tareas al quedar No contactar (D3) | `src/helpers/recontactTask.ts` (`cancelPendingTasksForDnc`, `cancelRecontactTaskFor`) |
| Duplicados al crear negocio y aviso de teléfono No contactar (D2) | `src/endpoints/business_duplicate_check.ts` (+ `.schema.ts`) |
| Spec 111: estado del negocio (fuente de verdad), etiquetas y transiciones | `src/helpers/businessStatus.ts`, `src/helpers/communicationOutcome.ts`, `src/helpers/registerCommunication.ts` |
| Spec 111: «Registrar comunicación», estado manual, venta, verificación, notas, historia | `src/endpoints/business_communication_POST.ts`, `business_status_POST.ts`, `business_sale_POST.ts`, `business_verification_POST.ts`, `business_notes_POST.ts`, `business_timeline_GET.ts` (+ `.schema.ts`) |
| Spec 111: Mis negocios, Inicio, Agregar negocio (parecidos), pedidos al admin | `src/endpoints/my_businesses_GET.ts`, `home_GET.ts`, `business_duplicate_check.ts` (`/_api/business/similar`), `business_requests.ts`, `src/helpers/businessDuplicates.ts` (SQL), `src/helpers/businessDuplicateMatch.ts` (parte pura compartida con el cliente) |
| Spec 111: cola «Para revisar» del admin (ventas, pedidos, avisos de que no existe) | `src/endpoints/admin_review.ts` (+ `.schema.ts`), `src/components/admin/AdminReviewQueue.tsx` |
| Spec 111: Papelera y archivados de negocios | `src/endpoints/business_removed.ts` (+ `.schema.ts`) (reemplaza la lista de `/_api/commercial`) |
| Spec 111: Bandeja | `src/endpoints/inbox_businesses.ts`, `inbox_threads.ts`, `inbox_thread.ts`, `src/helpers/inboxQueries.ts`, `inboxPure.ts` (la búsqueda `/_api/inbox/search` se quitó: no tenía llamadores) |
| Spec 111: seguimientos de envíos sin confirmar / sin registrar | `src/helpers/communicationFollowUps.ts` (separado de `communicationService.ts`) |
| Spec 111: paso de datos de producción (Fase 7, solo operador) | `scripts/lib/spec111Reset.mjs`, `scripts/spec111-reset-production-data.mjs`, `scripts/test-spec111-reset.mjs`, `docs/spec111-runbook-datos-produccion.md` |
| Vocabulario y su guardia | `src/content/vocabulary.ts`, `src/helpers/vocabularyGuard.spec.ts` (términos prohibidos) |
| Guía en pantalla y exportada | `src/content/user-guide.json` (fuente), `scripts/export-user-guide.mjs` (genera `docs/guia-de-uso.md`; regenerar tras cambiar la fuente), `src/content/userGuideLabels.spec.ts` (cada etiqueta citada debe existir en la UI) |
| Concurrencia al editar una tarea (#180): versión `expectedUpdatedAt`, 409 y reintento ya aplicado | `src/helpers/taskSaveConflict.ts` (+ `.spec.ts`); servidor en `task_save` de `src/endpoints/work.ts`; aviso y «Cargar la versión más reciente» en `src/components/WorkEditor.tsx` |
| Navegación por rol | `src/helpers/appNavigation.ts` |
| Evolución de esquema | `migrations/` (Spec 87: `044_delegated_messages.sql`), `scripts/migrate.mjs` |
| Unitarias | `*.spec.ts` / `*.spec.tsx` según configuración de Vitest |
| Integración | `scripts/test-*.ts`, `scripts/test-*.mjs` y comandos de `package.json` |
| Navegador | `tests/browser/`, `playwright.config.ts`; ayudante de transiciones/esperas en `tests/browser/support/transitions.ts` |
| Checks/deploy | `.github/workflows/ci.yml`, `.github/workflows/deploy-vps.yml`, `Dockerfile` |

## Compatibilidad importante

Desde la spec 111 no existen gestiones: las migraciones 067–074 arman el modelo nuevo (la 067 borra `leads`, sus notas, eventos, catálogos y todas las columnas `lead_id`; la 074 devuelve lo que apartó el paso de datos de producción en `spec111_carryover`). Algunos endpoints conservan el prefijo `leads_` (`/_api/leads`, `leads_bulk`, `leads_duplicates`) solo por compatibilidad de URL; leen y escriben negocios (`crm_accounts`). Endpoints quitados por la 111: `pipeline`, `/_api/inbox/search`, el historial por gestión y la lista de archivados/Papelera de `/_api/commercial` (ahora `business_removed`).

Kysely transforma snake_case a camelCase mediante el plugin existente. Hay overrides para nombres con dígitos, por ejemplo recordatorios. SQL raw, JSON de snapshots y TypeScript pueden llevar nombres distintos; mantener la traducción exacta. No imprimir snapshots completos en logs de producción.

`crm_accounts.origin`, `source_reference` y `subscription_label` vienen de la migración 017; `review_status` y `recontact_at` se borraron en la 068 (el filtrado pasó a la marca `verified_at`).

## UI compartida

- `src/components/ui/CrmLayout.module.css`: paneles, encabezados, filas de acciones, filtros, formularios, footer y estados vacíos.
- Wrappers Mantine (`Button`, `Badge`, `Dialog`, selects, fechas y archivos) conservan contratos de componentes existentes.
- Estilos generales/tokens en `src/base.css`; verificar ruta exacta antes de editar si se reorganiza.
- `CrmResponsiveNavigation` mantiene opciones/callbacks de navegación desktop y selector móvil.
- `Disclosure`, `CrmEmptyState`, `QueryLoadingNotice` y `QueryErrorNotice` aportan presentación compartida; el caller conserva consultas y acciones.
- Reutilizar normalizadores de búsqueda, fechas y helpers de permisos antes de crear equivalentes.

## Migraciones recientes

| Migración | Propósito |
|---|---|
| 004 | Fundación comercial negocio/personas/gestiones |
| 006 | Tareas y actividades |
| 007 | Pipeline/reactivación |
| 008 | Recuperación de contraseña |
| 009 | Calidad/procedencia |
| 010 | Comunicación/recursos |
| 011–012 | UX y trabajo contextual |
| 013 | Importación de negocios |
| 014 | Inicio explícito de gestiones y compatibilidad |
| 015 | Credenciales MCP; no activa el servicio |
| 016 | Papelera propia de negocios |
| 017 | Campos para recuperación selectiva de metadatos |
| 018 | Estado del negocio (`crm_accounts.status`, `recontact_at`, `referred_to_leandro`), aditivo y nullable |
| 019 | Flujos de gestión: `is_client`, tipo de gestión, catálogos de etapas y motivos por tipo |
| 020 | Backfill idempotente del estado de negocio (se detiene ante etapas no clasificadas); no aplicado en producción |
| 021 | Trigger de auditoría de cambios de estado del negocio |
| 022 | Modelo de Comunicación; elimina datos atribuibles a secuencias de prueba |
| 023 | Trigger que conserva el archivado al actualizar otros campos del negocio |
| 024 | Índices de rendimiento (sin `CONCURRENTLY`) y retiro de `leads_nombre_idx` |
| 025 | Rellena `sessions.expires_at` |
| 026 | Versiones en vivo por dominio (37 triggers) |
| 027 | Lista única de resultados (CHECKs ampliados) y `continuation_reason` (motivo de «No agendar nada») |
| 028 | Guarda `crm_contact_outcome_since`: desde ahí se rastrea «Anotá cómo salió» |
| 029 | Índice de eventos de etapa por negocio (línea «Qué pasó») |
| 030 | Índices de usuario para Primeros pasos y contactos sin resultado |
| 031 | Índice parcial de negocios No contactar (aviso de teléfono, D2) |
| 032 | Extensión `pg_trgm` e índices GIN de trigramas sobre la expresión exacta de `normalizeSearchSql` (`crm_accounts`, `crm_contacts`, `crm_activities`, `lead_notes`) para la búsqueda sin acentos; si cambia la expresión en `searchSql.ts`, hace falta una migración nueva (`scripts/test-search.ts` lo verifica) |
| 033 | Índice parcial de tareas completadas por día de Argentina (`doneToday` de Hoy) |
| 034 | Índices GIN de trigramas de `leads` (nombre, opportunity_name, service_interest, contact_name, origen) y `crm_accounts.origin`, sobre la misma expresión que 032. Los usan Ctrl+K «Gestiones» y el `q=` del listado de negocios, que buscan cada tabla por separado con `idSetSearchSql` (`searchSql.ts`; fuentes del listado en `businessSearchSql`, `businessTable.ts`) |
| 037 | Registro de emails entrantes y estado de revisión |
| 038 | Transporte SMTP para respuestas en hilo y vínculo con el email entrante |
| 066 | Tabla `crm_account_classifications`, backfill desde el par anterior del negocio; helper único `accountClassification.ts` |

El migrador lleva checksums. Aplicar migraciones no ejecuta la limpieza ni recupera campos históricos automáticamente.

## Lecturas recomendadas según tarea

- Visual: [sistema visual](ui-visual-system.md), [UI transversal](crm-roadmap/52-transversal-ui.md), suites visuales existentes.
- Flujo vendedor: [guía](guia-de-uso.md), [validación UX](usability-validation.md), documentos 44–48 del roadmap.
- Datos: [recuperación](business-metadata-recovery.md), [limpieza](management-cleanup-runbook.md), [importación](BUSINESS_IMPORT.md).
- Modelos: [revisión](message-model-review-runbook.md), documento 42 del roadmap.
- Infraestructura: [Coolify](COOLIFY_DEPLOY.md), [MCP](crm-mcp.md), [desarrollo local](desarrollo-local.md).
- Rendimiento: [plan, resultados y notas de deploy de octubre 2026](rendimiento-y-arquitectura-2026-10.md); harness en `scripts/perf/` (sin gestiones desde la spec 111: seed de negocios con estado, consultas de «Mis negocios», listado avanzado, Inicio y Tareas).
