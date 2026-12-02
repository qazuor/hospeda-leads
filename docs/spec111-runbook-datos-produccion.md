# Spec 111 — runbook del paso de datos de producción

> **Borrador para revisión del propietario.** Nunca lo ejecuta un agente. Lo corre el operador, en la ventana anunciada, con el OK escrito del propietario en la conversación. Las migraciones 067–072 no borran nada: la 067 falla cerrada mientras haya actividad, así que este paso va **antes** del deploy.

## Qué hace

Corre sobre el esquema **066** (antes de la spec 111) y deja solo los negocios K:

```sql
-- K (null-safe: review_status suele ser NULL)
coalesce(deleted_at IS NULL AND merged_into_id IS NULL
  AND (review_status='filtered' OR status IN ('reviewed','in_management','no_follow_up_scheduled','recontact')), false)
```

- **Se conserva de K:** datos, responsable, `do_not_contact`, `referred_*`, `archived_at` (los archivados siguen archivados), `is_client` (decidido por el propietario el 2026-12-02: un cliente queda Cliente), personas no borradas, clasificaciones, membresías de grupos de vendedor (se borran los grupos que quedan con menos de 2 miembros) y `crm_data_evidence` de K.
- **Se borra:** los negocios fuera de K (incluye Papelera, fusionados y no filtrados) con sus personas, clasificaciones, membresías y evidencias; toda la actividad: `lead_notes`, `lead_journal`, `crm_objections`, `crm_pipeline_events`, `leads`, `crm_tasks`, `crm_activities`, `crm_work_journal`, `crm_messages`, `email_outbox`, `crm_email_events`, `crm_communication_*`, `crm_inbound_messages`, `crm_auto_registrations`, `crm_communication_reads`, `crm_sales_material_shares` y sus intentos, `crm_document_links`, `crm_documents` con `account_id` y sus versiones, `crm_contact_restrictions`, `crm_commercial_journal`, `crm_account_merges`, `crm_instagram_threads` y las filas de `crm_resource_journal` de esas tablas.
- **No se toca:** usuarios, sesiones, plantillas, material, catálogos, tokens del script, credenciales MCP, `crm_import_batches`, configuración.
- La 068 marca después como Verificado a todo K y pone el estado en Nuevo (o Cliente si `is_client`).

Detalles de seguridad del script (`scripts/spec111-reset-production-data.mjs`, núcleo en `scripts/lib/spec111Reset.mjs`):

- Aborta si la base no tiene el esquema 066 (sin `leads` o sin `review_status`).
- **Dry run por defecto:** ejecuta exactamente las mismas sentencias en una transacción y hace `ROLLBACK`; imprime grupos, conteo por responsable y filas por paso.
- **Ejecutar** exige `--execute --database-name=<current_database()> --expect-keep=<N> --expect-delete=<M>`. Una sola transacción `SERIALIZABLE`; si los conteos no coinciden con el dry run, aborta sin borrar.
- Desactiva los triggers de usuario (auditoría, proyecciones, notificaciones) de las tablas que vacía **dentro de la transacción** y los vuelve a activar antes de confirmar; las claves foráneas siguen activas. Toma bloqueos exclusivos: la app debe estar detenida.
- Antes de confirmar verifica que quedan exactamente N negocios, ninguno fuera de K, y que todas las tablas de la guardia de la 067 están vacías.
- Es idempotente: una segunda corrida da `delete=0` y no cambia nada.
- Lee `DATABASE_URL` del entorno de la sesión; no lee archivos `.env`.

## Pasos

1. **Ventana.** Anunciar la ventana al equipo. Detener la app en Coolify (el contenedor de la app, no el de PostgreSQL).
2. **Respaldo.** En el VPS:
   ```bash
   mkdir -p ~/backups/hospeda-crm
   docker exec <contenedor-postgres> pg_dump -U <usuario> -Fc <base> > ~/backups/hospeda-crm/spec111-$(date +%Y%m%d-%H%M).dump
   pg_restore --list ~/backups/hospeda-crm/spec111-*.dump | head
   ls -l ~/backups/hospeda-crm/spec111-*.dump && sha256sum ~/backups/hospeda-crm/spec111-*.dump
   ```
   Anotar tamaño y sha256. Sin respaldo verificado no se sigue.
3. **Dry run** contra producción, con el código de la rama de la spec y `DATABASE_URL` exportada en la sesión:
   ```bash
   node scripts/spec111-reset-production-data.mjs | tee ~/backups/hospeda-crm/spec111-dry-run.txt
   ```
4. **Verificación previa** (consultas abajo). El propietario revisa `keep`, `delete`, `keepClients`, `keepArchived`, `keepDnc` y el conteo por responsable, y da **OK escrito** en la conversación.
5. **Ejecutar** con los conteos del dry run:
   ```bash
   node scripts/spec111-reset-production-data.mjs --execute --database-name=<base> --expect-keep=<N> --expect-delete=<M>
   ```
6. **Verificación posterior** (consultas abajo). Si algo no coincide: restaurar el respaldo (paso 9) y frenar.
7. **Deploy:** merge `staging` → `main` solo cuando el propietario lo pida. Confirmar en los logs del contenedor `Applied 067…072`.
8. **Smoke:** login; Mis negocios con conteo = K del vendedor; ficha; «Registrar comunicación» en un negocio de prueba elegido por el propietario; Bandeja vacía.
9. **Rollback:** detener la app, restaurar el dump (`pg_restore --clean --if-exists -d <base>`) y redeployar la imagen anterior. No hay migraciones de vuelta.

## Consultas de verificación

```sql
-- Previa: conteos por grupo (K en su forma null-safe)
WITH k AS (SELECT a.*, coalesce(a.deleted_at IS NULL AND a.merged_into_id IS NULL
  AND (a.review_status='filtered' OR a.status IN ('reviewed','in_management','no_follow_up_scheduled','recontact')), false) AS keep FROM crm_accounts a)
SELECT count(*) FILTER (WHERE keep) AS keep,
       count(*) FILTER (WHERE NOT keep) AS delete,
       count(*) FILTER (WHERE keep AND archived_at IS NOT NULL) AS keep_archived,
       count(*) FILTER (WHERE keep AND is_client) AS keep_clients,
       count(*) FILTER (WHERE keep AND do_not_contact) AS keep_dnc
FROM k;
-- Previa: K por responsable
WITH k AS (SELECT a.*, coalesce(a.deleted_at IS NULL AND a.merged_into_id IS NULL
  AND (a.review_status='filtered' OR a.status IN ('reviewed','in_management','no_follow_up_scheduled','recontact')), false) AS keep FROM crm_accounts a)
SELECT assigned_user_email, count(*) FROM k WHERE keep GROUP BY 1 ORDER BY 1;

-- Posterior: K exacto y actividad en cero
SELECT count(*) FROM crm_accounts;                                             -- = keep
SELECT count(*) FROM crm_accounts WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL;  -- = 0
SELECT 'leads', count(*) FROM leads UNION ALL SELECT 'crm_tasks', count(*) FROM crm_tasks
UNION ALL SELECT 'crm_activities', count(*) FROM crm_activities UNION ALL SELECT 'crm_messages', count(*) FROM crm_messages
UNION ALL SELECT 'crm_inbound_messages', count(*) FROM crm_inbound_messages UNION ALL SELECT 'email_outbox', count(*) FROM email_outbox
UNION ALL SELECT 'crm_contact_restrictions', count(*) FROM crm_contact_restrictions UNION ALL SELECT 'crm_commercial_journal', count(*) FROM crm_commercial_journal;  -- todo 0
SELECT count(*) FROM crm_contacts WHERE deleted_at IS NOT NULL;                 -- = 0
SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND t.tgenabled='D';     -- = 0 (triggers activos)
```

## Pruebas del script

`npm run test:spec111` (CI, después del seed) reconstruye 001–066 en un esquema aislado con datos sintéticos, corre dry run, expectativas equivocadas, ejecución y segunda corrida, aplica 067–072 sobre el resultado y deshace todo. Nunca apunta a una base real.
