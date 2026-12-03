# Spec 111 — runbook del paso de datos de producción

> **Borrador para revisión del propietario.** Nunca lo ejecuta un agente. Lo corre el operador, en la ventana anunciada, con el OK escrito del propietario en la conversación. Las migraciones 067–074 no borran nada: la 067 falla cerrada mientras haya actividad, así que este paso va **antes** del deploy.

## Regla (propietario, 2026-12-02)

- **No se borra ningún negocio.** Todos pasan al modelo nuevo con sus condiciones: Papelera sigue en Papelera, fusionado sigue fusionado (con su registro de fusión), archivado sigue archivado, cliente pasa a Cliente, filtrado o revisado pasa a Verificado.
- Cada negocio conserva sus datos, datos de contacto, personas (`crm_contacts`, también las borradas), clasificaciones, grupos de vendedor, No contactar (`do_not_contact` y las restricciones por canal de `crm_contact_restrictions`), derivación (`referred_*`), evidencias (`crm_data_evidence`) y **su historial de cambios** (`crm_commercial_journal`: filtrado, fusión, archivado, cambios de datos y de personas).
- **Se borra toda la actividad:** gestiones y todo lo que cuelga de ellas, tareas, actividades, notas, journals de gestión, trabajo y comunicación, mensajes, correo saliente y sus eventos, respuestas y correcciones, mensajes recibidos, autorregistros, hilos de Instagram, envíos de material, objeciones, eventos de pipeline, documentos de negocio y sus vínculos.
- **Excepción: «La Comarca».** Es la única conversación de venta real. Sus mensajes se conservan y aparecen en su Historia y en la Bandeja. Sus gestiones, tareas, notas y actividades se borran como las de cualquier otro negocio.

### Estado nuevo de cada negocio (lo pone la 068, sin cambios)

La 068 no mira la actividad: nunca infiere contacto, respuesta ni venta.

| Antes (066) | Estado nuevo | Verificado |
| --- | --- | --- |
| `is_client = true` (cualquier estado) | Cliente | Sí si además cumple la fila de abajo; si no, no |
| `review_status = 'filtered'` o `status` en `reviewed`, `in_management`, `no_follow_up_scheduled`, `recontact` | Nuevo | Sí (`verified_at` = momento de la migración) |
| `status` `new`, `archived` o nulo, sin filtrar | Nuevo | No |
| `archived_at`, `deleted_at`, `merged_into_id`, `do_not_contact`, `referred_*` | sin cambio | — |

Papelera, fusionados y archivados siguen esta misma tabla: un negocio filtrado que está en Papelera queda Verificado y en Papelera. El dry run imprime cuántos negocios caen en cada fila.

### Qué se conserva de «La Comarca»

- Se busca por nombre: todo negocio cuyo nombre normalizado (minúsculas, sin acentos, la ñ se mantiene) contiene «la comarca» es una coincidencia. Una coincidencia fusionada cuenta como el negocio que la absorbió (el final de su cadena de fusiones, donde hoy vive la conversación); las que están en Papelera se ignoran. Tiene que quedar exactamente un candidato; si hay cero o más de uno, el script **aborta** e imprime todas las coincidencias. Si el propietario reconoce a La Comarca entre ellas, se repite con `--comarca-id=<id>` (tiene que ser una de las coincidencias).
- Se conservan, de La Comarca y de los negocios fusionados en ella:
  - los mensajes enviados con evidencia (`crm_messages` en `manual_sent`, `accepted`, `delivery_confirmed`, `replied`, los que muestra la Historia);
  - los de resultado incierto (`submitting`, `unknown`): no se ven en la Historia, pero sin ellos la Bandeja dejaría responder de nuevo un correo que quizá ya salió, y AGENTS prohíbe reenviar un envío de resultado incierto;
  - todos sus mensajes recibidos (`crm_inbound_messages`, con su estado: lo que estaba Por revisar sigue Por revisar);
  - la fila de `email_outbox` de cada correo conservado y sus eventos (`crm_email_events`), para que una respuesta enviada siga contando como respondida y una incierta siga bloqueando;
  - sus marcas de leído (`crm_communication_reads`) y la auditoría de esos mensajes en `crm_resource_journal`.
- Se borran: borradores, aperturas sin confirmar, fallidos, rechazados, cancelados, anulados y «no se envió» de `crm_messages`; sus gestiones, tareas, actividades, notas, `crm_communication_journal`, respuestas y autorregistros. En los mensajes conservados se ponen en nulo los vínculos a esas filas (`activity_id`, `task_id`, `delegated_task_id`, `response_id`, `lead_id`).

### Otros detalles de lo que se conserva

- Documentos: se borran los documentos propios de un negocio (`crm_documents` con `account_id` y `library = false`) y sus versiones. Los de biblioteca (`library = true`) se conservan aunque tengan negocio, y los generales también.
- Restricciones de contacto: se conservan todas con `lead_id` en nulo. Una restricción que era de una gestión y no tenía persona (`contact_id` nulo) pasa a valer para todo el negocio. Es la dirección segura: nunca se contacta a quien pidió no ser contactado.

### Historial del negocio

- Vive en `crm_commercial_journal` (filtrado, fusión, archivado, cambios de datos y de personas, No contactar, asignación). No tiene `lead_id` ni claves hacia gestiones, tareas o mensajes: solo negocio y persona, que se conservan todos. Se conserva completo.
- Lo de gestiones, tareas y mensajes vive en otros journals (`lead_journal`, `crm_work_journal`, `crm_communication_journal`, `crm_resource_journal` de mensajes, autorregistros, envíos y documentos), que se borran.
- `crm_account_merges` (registro de cada fusión) se conserva. Cada registro tiene que coincidir con el `merged_into_id` de su origen: el dry run aborta si alguno no coincide (la 074 fallaría en el deploy) y hay que consultar al propietario.
- Dónde se ve: la página Historial lee `crm_commercial_journal` completo. La Historia de la ficha muestra los cambios de estado nuevos, Verificado, No contactar, derivación y asignación; los cambios con estados viejos (`reviewed`, `in_management`…) no tienen estado nuevo y no aparecen ahí, pero siguen en Historial.

### Por qué hay una migración 074

La 067 (ya mergeada, inmutable) exige vacías `crm_commercial_journal`, `crm_account_merges`, `crm_messages`, `crm_inbound_messages`, `email_outbox` y `crm_email_events`, y que ningún negocio esté en Papelera o fusionado. La 068 además falla al actualizar un negocio fusionado (guardia de la 009). Para cumplir la regla sin tocar esas migraciones, el script **aparta** esas filas en la tabla `spec111_carryover` (marcas de Papelera y fusión de cada negocio, registros de fusión, historial del negocio y mensajes de La Comarca) y deja las columnas vacías. La **074** las devuelve con sus mismos ids, verifica que no falte ninguna y que cada fusión coincida con su `merged_into_id`, y renombra la tabla a `spec111_carryover_done`. Esa tabla se borra después del OK del propietario al smoke, con una migración futura o a mano (`DROP TABLE spec111_carryover_done;`). En una base sin `spec111_carryover` (CI, base nueva) la 074 no hace nada.

Entre el paso de datos y la 074 los negocios en Papelera o fusionados se ven como vivos y el historial está vacío. Por eso la imagen nueva tiene que estar lista **antes** del paso de datos, el deploy va **inmediatamente después**, y la imagen vieja no puede volver a arrancar en el medio (ver «Ventana y deploy»).

## Detalles de seguridad del script

`scripts/spec111-reset-production-data.mjs`, núcleo en `scripts/lib/spec111Reset.mjs` y `scripts/lib/spec111ResetCli.mjs`:

- Aborta si la base no tiene el esquema 066 (sin `leads` o sin `review_status`).
- **Dry run por defecto:** ejecuta exactamente las mismas sentencias en una transacción y hace `ROLLBACK`. Imprime La Comarca y sus coincidencias, conteos de negocios, conteo por responsable, la tabla de estados de la 068, filas borradas por tabla, filas apartadas para la 074 y la línea exacta para ejecutar.
- **Ejecutar** exige `--execute --database-name=<current_database()> --expect-businesses=<N> --expect-comarca=<id> --expect-deleted=<tabla:n,…> --expect-carried=<origen:n,…>`, copiados del dry run. Una sola transacción `SERIALIZABLE`. Total de negocios y La Comarca se comparan antes de tocar nada; las filas por tabla, antes de confirmar: cualquier diferencia aborta y no se guarda nada.
- **Si ya existe `spec111_carryover`** (una corrida anterior confirmada), el script aborta. Solo si la 074 todavía no se aplicó y hay que repetir el paso se usa `--resume`, que primero valida la tabla: ningún origen desconocido, ninguna fila apartada que también esté de nuevo en su tabla y ningún negocio apartado que haya desaparecido. Si no es consistente, aborta: rollback con el respaldo. Con `--resume`, las marcas de Papelera o fusión puestas después de la primera corrida se apartan también (gana el valor más nuevo de cada columna), así que no se pierde ninguna.
- Desactiva los triggers de usuario (auditoría, proyecciones, notificaciones) de las tablas que escribe **dentro de la transacción** y los vuelve a activar antes de confirmar; las claves foráneas siguen activas. Toma bloqueos exclusivos: la app debe estar detenida.
- Antes de confirmar verifica: mismo total de negocios, ninguno con Papelera o fusión en la fila, todas las tablas de la guardia de la 067 vacías y ninguna restricción con `lead_id`.
- Una segunda corrida con `--resume` da `--expect-deleted=` y `--expect-carried=` vacíos y no cambia nada.
- Lee `DATABASE_URL` del entorno de la sesión; no lee archivos de entorno del proyecto.

## Ventana y deploy

Coolify despliega solo cada push a `main` (`docs/runbook-promocion-produccion.md`), y el contenedor corre `node scripts/migrate.mjs` antes de arrancar. Con datos sin preparar, la imagen nueva falla en la guardia de la 067 y no aplica ninguna migración de la spec: no borra nada.

1. **Antes de la ventana:** el propietario pide el merge `staging` → `main`. Coolify construye la imagen nueva; su arranque falla en la 067 (esperado). Confirmar en Coolify que la imagen quedó construida y que la app vieja sigue sirviendo. **(verificar en Coolify cómo queda el despliegue fallido: si el contenedor nuevo queda reiniciándose, detenerlo antes del paso de datos.)**
2. **En la ventana**, antes del respaldo: detener la app desde Coolify («Stop», no `docker stop`). Comprobar en el VPS que no queda ningún contenedor de la app corriendo ni reiniciándose: `docker ps -a --filter name=<app>`. No reiniciar Docker ni el VPS durante la ventana.
3. **Después del paso de datos**, sin esperar: desplegar desde Coolify la última imagen de `main` («Redeploy» o «Restart» de ese despliegue). **(verificar en Coolify si «Restart» reusa la imagen construida o reconstruye; cualquiera de las dos sirve, la otra solo tarda más.)** Si por error arranca la imagen vieja después del paso de datos, detenerla de inmediato y hacer el rollback antes del deploy.

## Pasos

1. **Ventana.** Anunciar la ventana al equipo. Imagen nueva lista (sección anterior, punto 1). Detener la app (punto 2).
2. **Respaldo.** En el VPS:
   ```bash
   mkdir -p ~/backups/hospeda-crm
   docker exec <contenedor-postgres> pg_dump -U <usuario> -Fc <base> > ~/backups/hospeda-crm/spec111-$(date +%Y%m%d-%H%M).dump
   pg_restore --list ~/backups/hospeda-crm/spec111-*.dump | head
   ls -l ~/backups/hospeda-crm/spec111-*.dump && sha256sum ~/backups/hospeda-crm/spec111-*.dump
   ```
   Anotar tamaño y sha256. Sin respaldo verificado no se sigue.
3. **Dry run** contra producción, con el código de `main` y `DATABASE_URL` exportada en la sesión:
   ```bash
   node scripts/spec111-reset-production-data.mjs | tee ~/backups/hospeda-crm/spec111-dry-run.txt
   ```
4. **Verificación previa** (consultas abajo). El propietario revisa: que La Comarca es el negocio correcto, el total de negocios, Papelera, fusionados, archivados, clientes, la tabla de estados, las filas borradas por tabla y los mensajes de La Comarca que se conservan. Da **OK escrito** en la conversación.
5. **Ejecutar** con la línea «Para ejecutar» del dry run:
   ```bash
   node scripts/spec111-reset-production-data.mjs --execute --database-name=<base> --expect-businesses=<N> --expect-comarca=<id> --expect-deleted=<…> --expect-carried=<…>
   ```
6. **Verificación posterior** (consultas abajo). Si algo no coincide: rollback antes del deploy (paso 9) y frenar.
7. **Deploy inmediato** (sección anterior, punto 3). Confirmar en los logs del contenedor `Applied 067…074`. Después, la consulta «Después del deploy» de abajo.
8. **Smoke:** login; Mis negocios con el conteo de cada vendedor igual al de antes; Papelera y fusionados como antes; ficha de La Comarca con sus mensajes en Historia y en la Bandeja; un negocio filtrado o fusionado con su historial en Historial; «Registrar comunicación» en un negocio de prueba elegido por el propietario. Con el OK del propietario, borrar `spec111_carryover_done`.
9. **Rollback.** `pg_restore --clean` sobre la base existente **no sirve**: después de la 069/070 hay tablas nuevas con claves hacia `crm_accounts`, `users`, `crm_tasks` y `crm_activities`, los `DROP` fallan y los datos chocan con el esquema nuevo; además `spec111_carryover` no está en el dump y sobreviviría. Siempre se restaura en una base **nueva y vacía**:
   ```bash
   # app detenida (Coolify «Stop»)
   docker exec <contenedor-postgres> dropdb -U <usuario> --if-exists <base>_rollback
   docker exec <contenedor-postgres> createdb -U <usuario> <base>_rollback
   docker exec -i <contenedor-postgres> pg_restore -U <usuario> -d <base>_rollback --exit-on-error --single-transaction --no-owner < ~/backups/hospeda-crm/spec111-<fecha>.dump
   ```
   Correr las consultas «Previa» sobre `<base>_rollback` y comparar con el dry run. Después, o se cambia `DATABASE_URL` de la app en Coolify a `<base>_rollback`, o se renombra (`ALTER DATABASE <base> RENAME TO <base>_fallida; ALTER DATABASE <base>_rollback RENAME TO <base>;`, sin conexiones abiertas). Volver a la imagen anterior a la spec y arrancar. La base fallida se guarda hasta que el propietario diga.
   - **Antes del deploy** (solo corrió el paso de datos, el esquema sigue en 066) vale lo mismo. Si se reutiliza la base vieja para un nuevo intento, primero `DROP TABLE IF EXISTS spec111_carryover;` y después la restauración en base nueva: nunca dejar `spec111_carryover` junto a datos restaurados, porque el próximo intento del script abortaría o, con `--resume`, la tomaría como verdad.
   - No hay migraciones de vuelta.

## Consultas de verificación

```sql
-- Previa: negocios por condición (no se borra ninguno)
SELECT count(*) AS total,
       count(*) FILTER (WHERE deleted_at IS NOT NULL) AS papelera,
       count(*) FILTER (WHERE merged_into_id IS NOT NULL) AS fusionados,
       count(*) FILTER (WHERE archived_at IS NOT NULL) AS archivados,
       count(*) FILTER (WHERE is_client) AS clientes,
       count(*) FILTER (WHERE do_not_contact) AS no_contactar
FROM crm_accounts;
-- Previa: candidatos a La Comarca
SELECT id, nombre, ciudad, assigned_user_email, deleted_at IS NULL AND merged_into_id IS NULL AS vivo
FROM crm_accounts WHERE nombre ILIKE '%comarca%' ORDER BY id;
-- Previa: mensajes de La Comarca (<id> del dry run)
SELECT status, count(*) FROM crm_messages WHERE account_id = <id> GROUP BY 1;
SELECT status, count(*) FROM crm_inbound_messages WHERE account_id = <id> GROUP BY 1;
-- Previa: historial que se conserva
SELECT count(*) FROM crm_commercial_journal;
SELECT count(*) FROM crm_account_merges;

-- Posterior (antes del deploy): mismo total, actividad en cero, todo lo apartado presente
SELECT count(*) FROM crm_accounts;                                              -- = total previo
SELECT source, count(*) FROM spec111_carryover GROUP BY 1 ORDER BY 1;           -- = «Después» del script
SELECT 'leads', count(*) FROM leads UNION ALL SELECT 'crm_tasks', count(*) FROM crm_tasks
UNION ALL SELECT 'crm_activities', count(*) FROM crm_activities UNION ALL SELECT 'crm_messages', count(*) FROM crm_messages
UNION ALL SELECT 'crm_inbound_messages', count(*) FROM crm_inbound_messages UNION ALL SELECT 'email_outbox', count(*) FROM email_outbox
UNION ALL SELECT 'crm_commercial_journal', count(*) FROM crm_commercial_journal;  -- todo 0 (lo conservado está apartado)
SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND t.tgenabled='D';     -- = 0 (triggers activos)

-- Después del deploy (074 aplicada)
SELECT to_regclass('spec111_carryover'), to_regclass('spec111_carryover_done');  -- NULL y spec111_carryover_done
SELECT count(*) FILTER (WHERE deleted_at IS NOT NULL) AS papelera,
       count(*) FILTER (WHERE merged_into_id IS NOT NULL) AS fusionados,
       count(*) FILTER (WHERE status='client') AS clientes,
       count(*) FILTER (WHERE verified_at IS NOT NULL) AS verificados FROM crm_accounts;  -- = previa y tabla de estados
SELECT count(*) FROM crm_commercial_journal;                                     -- = previa
SELECT count(*) FROM crm_messages WHERE account_id = <id>;                       -- = mensajes conservados
```

## Pruebas del script

`npm run test:spec111` (CI, después del seed) reconstruye 001–066 en un esquema aislado con negocios sintéticos (Papelera, fusionado, archivado, cliente, filtrado, nunca tocado, «Cabañas La Cómarca» con mensajes enviados, inciertos y recibidos, y un duplicado fusionado en ella), personas, evidencias y restricciones también en Papelera y fusionados, actividad en varios negocios e historial (filtrado, fusión, archivado, cambio de teléfono). Prueba: La Comarca con cero y dos coincidencias (aborta), `--comarca-id`, La Comarca fusionada en otro negocio, fusiones inconsistentes, dry run sin cambios, expectativas equivocadas, ejecución, carry-over viejo sin `--resume` (aborta) y con `--resume` inconsistente (aborta), segunda corrida sin cambios, marcas nuevas sin pérdida, una 074 que falla y deshace, y 067–074 sobre el resultado: negocios con sus marcas y estados, fusiones e historial con sus ids, mensajes, recibidos, correo saliente y eventos idénticos columna por columna, y la Historia de La Comarca. Después corre el CLI real (dry run con ROLLBACK, ejecución, carry-over viejo) en un esquema descartable que se borra. `test-spec111-migration.mjs` prueba además que la 074 no hace nada sin `spec111_carryover`. Nunca apunta a una base real.
