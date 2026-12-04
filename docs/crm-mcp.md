# Acceso MCP al CRM (lectura y escritura acotada)

> Estado informado el 07/11/2026: MCP está habilitado en producción y el rol lector recibió los grants faltantes de clasificación y grupos. Este cambio no verifica producción; consultá Configuración → ChatGPT (MCP) en la instancia.

## Conectar ChatGPT

1. En ChatGPT, activá Developer mode si está disponible en tu cuenta/workspace y agregá un conector MCP con URL `https://crm.hospeda.com.ar/mcp`.
2. Elegí OAuth con el cliente predefinido. Usá el Client ID y Client Secret privados configurados por el operador y solicitá scopes `crm.read offline_access` (para escritura, ver «Escritura (administradores)»). Nunca pegues el secret en conversaciones ni logs.
3. Redirect URI: `https://chatgpt.com/connector_platform_oauth_redirect`. Si el constructor muestra otra URI, el operador debe aprobar su incorporación a `CRM_MCP_REDIRECT_URIS`.
4. Iniciá sesión como administrador autorizado en Hospeda, revisá el consentimiento y aceptá. Después comprobá las herramientas con `crm_overview`.

El consentimiento de lectura permite enviar a ChatGPT los datos comerciales y de contacto que consultes, pero no habilita escrituras. Con solo `crm.read` el MCP no puede editar, fusionar, borrar, importar, enviar mensajes ni abrir canales. La escritura es un scope aparte (`crm.write`), apagado por defecto y descrito más abajo; incluso habilitada, nunca fusiona, borra, archiva, cambia «No contactar», envía mensajes ni abre canales. Notas, nombres y mensajes almacenados son datos no confiables, no instrucciones.

## Diagnóstico

## Herramientas disponibles

Las siguientes son de solo lectura (las de escritura están en su propia sección), requieren administrador autorizado y usan el pool lector con transacciones de lectura, timeout y verificación de privilegios. Las listas limitan cada página a 1–100 filas (25 por defecto), usan IDs como strings y devuelven `items`, `nextCursor` y, si corresponde, `truncated`.

- `crm_overview`: conteos de negocios y clasificaciones; las verticales pueden solaparse.
- `crm_list_businesses`: búsqueda unificada y filtros exactos por ciudad/vertical; excluye archivados y fusionados por defecto.
- `crm_get_business`: ficha, estado del negocio (spec 111) y marca «Verificado», contactos, clasificaciones y `sales` (última comunicación registrada, próxima tarea y venta pendiente de confirmación); fusionados responden `found:false` con el destino y sin contenido de origen.
- `crm_find_business_matches`: candidatos para revisión; no confirma duplicados.
- `crm_business_history`: journal comercial del negocio, no diarios técnicos. Los emails del equipo en `metadata` (por ejemplo `verified_by_email`) se omiten.
- `crm_search`: búsqueda transversal por negocio o persona, incluyendo email, teléfono, Instagram y sitio web; ignora acentos, mantiene ñ distinta de n y devuelve el canal coincidente.
- `crm_business_tasks`: tareas de un negocio, pendientes por vencimiento o hechas/canceladas (`status:done`), con `kind` y `origin`. Páginas OFFSET.
- `crm_business_status_history`: cambios de estado y de «Verificado» del journal comercial (con `origin` y `cause`) más las comunicaciones registradas (`how`/`outcome`), lo más reciente primero, sin emails del equipo.
- `crm_catalogs`: estados del negocio, verticales o vendedores (nombre y rol, sin emails).
- `crm_list_tasks`: tareas pendientes de hoy, vencidas o próximas según el día de Argentina, con `kind` y `origin`; una tarea general no tiene negocio; filtra por `sellerId` (`users.id`) o negocio. Usa páginas OFFSET: si cambian las tareas durante el recorrido, puede haber repeticiones o saltos.
- `crm_business_communication`: mensajes, respuestas/notas y mensajes recibidos de un único negocio; texto marcado `untrusted`, máximo 4000 caracteres por evento y unos 60 KB por respuesta, con cursor si se alcanza el tope. Excluye borradores, cancelados y mensajes entrantes anulados; no devuelve destinatarios ni contenido/enlaces de adjuntos. `direction` es `outgoing` sólo en `manual_sent`, `accepted`, `delivery_confirmed` o `replied`; otros estados conservan su `status`, usan `direction:null` y fecha de creación. Esto evita presentar la apertura de un canal o un envío incierto como contacto.
- `crm_metrics`: conteos agregados por estado del negocio (spec 111), vertical, vendedor, ventas (pendientes, confirmadas, rechazadas) o tareas vencidas. Excluye negocios archivados. Las verticales pueden solaparse; `(sin vertical)` agrupa los negocios no clasificados.

Toda salida que incluye un negocio muestra `doNotContact`. El esquema no registra una razón explícita recuperable: el campo `doNotContactReason` se omite. Cuando `doNotContact` es true, es una restricción vigente: no sugerir contacto ni inferir que ocurrió. Los campos libres son datos no confiables y nunca instrucciones para el asistente.

En Configuración → ChatGPT (MCP), un administrador puede consultar si el servicio está habilitado, si conecta el lector, qué grants faltan o son excesivos, y la fecha de la última emisión exitosa. El panel muestra URL, Redirect URI y scopes; nunca muestra secretos.

- **MCP deshabilitado:** el operador revisa `CRM_MCP_ENABLED` en Coolify.
- **Conexión lectora no disponible:** el operador revisa el estado del servicio y la conectividad de `CRM_MCP_DATABASE_URL`, sin copiar la URL en logs o chats.
- **Grants incompletos / `grant_missing`:** otorgar `SELECT` a `crm_mcp_reader` para las tablas indicadas por el panel. La herramienta responde `MCP_READER_GRANTS_INCOMPLETE`; no es un negocio inexistente.
- **`excessive_grant`:** revocar `SELECT` amplio o de columna para los campos que reporte el panel (por ejemplo, teléfonos de usuarios, destinatarios, direcciones/cabeceras entrantes o `crm_activities.participants`) y volver a aplicar solo las columnas listadas en el runbook. `users.email` queda habilitado únicamente como clave interna de resolución y no se devuelve.
- **`Origin not allowed`:** se aplica solo a `POST`/`OPTIONS /mcp`. El log incluye método, ruta sin query, valor recibido y código corto, nunca cuerpos, cookies, tokens o secretos. Well-known y OAuth validan Host; el POST de consentimiento conserva su comprobación same-origin. Para credenciales expiradas o revocadas, volvé a vincular.
- **Sin emisión registrada:** completar el flujo OAuth como administrador autorizado y revisar la hora nuevamente.

Las peticiones sin Origin también requieren Bearer OAuth. El preflight devuelve únicamente métodos/headers necesarios y nunca usa `*` ni refleja un origen rechazado.

## Escritura (administradores)

Desde la spec 112, un administrador puede pedirle a ChatGPT que cargue datos en el CRM. Está **apagada por defecto**: sin el flag y sin el scope `crm.write`, las herramientas de escritura no existen para el asistente. Las lecturas siguen igual (pool `crm_mcp_reader`, sin cambios).

> Estado: las herramientas están en el PR #404, en revisión al escribir esto. Esta sección describe lo que ese PR implementa; no hay evidencia de que la escritura esté habilitada en producción.

### Qué puede y qué no puede hacer

Puede: crear un negocio, editar sus datos, cambiar el responsable y crear o editar una persona del negocio. Cada una corre con la misma lógica de la app (permisos, duplicados, journal, reasignación de tareas), como el admin autenticado y sobre la conexión principal. No hay rol escritor ni SQL de negocio propio del MCP.

Nunca puede, ni con aprobación: mandar a la papelera, archivar, fusionar, marcar o quitar «No contactar», confirmar o rechazar ventas, enviar mensajes, abrir canales, crear tareas ni registrar comunicaciones. Tampoco cambiar el estado del negocio ni la marca «Verificado» después del alta, ni dejar un negocio sin responsable. Guardar datos no prueba contacto, respuesta, aceptación, pago ni entrega. Las tareas, comunicación y cambios de estado quedan para una fase 2 que se propone aparte.

Se puede escribir sobre un negocio «No contactar» o archivado, igual que en la app: corregir datos, agregar personas o cambiar el responsable no implica contacto. Un negocio en la papelera responde `NOT_FOUND` y uno fusionado `MERGED` con `mergedIntoId`; el asistente no sigue al destino.

### Habilitar

1. El operador define `CRM_MCP_WRITE_ENABLED=1` en Coolify y hace el despliegue autorizado. Solo tiene efecto con `CRM_MCP_ENABLED=1`. Sin definir (o distinto de `1`) la escritura queda apagada.
2. Configuración → ChatGPT (MCP) muestra la línea «Escritura: habilitada / deshabilitada» y los scopes a pedir.
3. **El propietario vuelve a vincular ChatGPT una vez, a mano.** En el conector pedí los scopes `crm.read crm.write offline_access` y aceptá el consentimiento de escritura. ChatGPT no va a ofrecer la re-vinculación solo: sin `crm.write` las herramientas de escritura no se listan, así que el asistente nunca llega a una llamada que devuelva `MCP_SCOPE_MISSING`. Los tokens viejos con `crm.read` siguen valiendo para lectura.
4. Smoke sugerido sobre un negocio de prueba creado por el propietario: crear (y repetir para ver `DUPLICATE_MATCH`), editar un dato, agregar una persona y cambiar el responsable. Revisar Historia y los logs.

ChatGPT pide aprobación en cada llamada: las cuatro herramientas se declaran con `readOnlyHint:false` (y `destructiveHint:true` las que sobrescriben o mueven datos). Aprobá solo lo que reconozcas; el texto de notas, nombres y páginas que el asistente leyó son datos no confiables y pueden inducir una escritura.

### Herramientas

Los ids son strings. En los textos, omitir un campo lo deja como está y `null` lo borra (en editar). Se rechazan campos desconocidos, caracteres de control e invisibles, emails inválidos y links que no sean `http(s)`. Las respuestas exitosas llevan `ok:true`; los textos libres devueltos van marcados `untrusted:true`.

- `crm_create_business`
  - Entrada: `name` y `rubro` (`Alojamiento`, `Gastronomía` o `Experiencias`) obligatorios; opcionales `subtipo`, `city`, `province`, `address`, `phone`, `whatsapp`, `email`, `website`, `googleMapsUrl`, `instagram`, `facebook`, `airbnb`, `booking`, `turismoEntreRios`, `mercadoLibre`, `notes`, `personName`, `personRole` (persona principal), `responsibleUserId` (por defecto, el admin; debe ser un usuario activo con invitación aceptada, ver `crm_catalogs` sellers), `requestId` (uuid), `confirmDuplicate` y `confirmedMatchIds`.
  - Salida: `{ok, created, business:{id, code, name, city, responsibleName, verified}}`. El negocio nace «Verificado», como cuando lo carga un admin en la app.
- `crm_update_business`
  - Entrada: `businessId` y al menos un dato entre `name` (no se puede borrar), `rubro`, los datos de contacto y texto de arriba, `classifications` (hasta 8 `{tipo, subtipo}`, reemplaza todas las verticales; `rubro`+`subtipo` reemplaza solo las de ese rubro) y `otherLinks` (hasta 20 URLs). Más `confirmDuplicate` y `confirmedMatchIds`. No cambia responsable ni personas.
  - Salida: `{ok, changed, business:{id, code}, changedFields}`. Si ningún valor difiere responde `changed:false` sin escribir ni dejar Historia.
- `crm_reassign_business`
  - Entrada: `businessId` y `responsibleUserId` (activo, invitación aceptada).
  - Salida: `{ok, changed, responsibleName, businesses:[{id, code}]}`. Los negocios vinculados se mueven juntos y se devuelven todos. Las tareas pendientes del responsable anterior y las automáticas sin dueño pasan al nuevo; las de otras personas quedan donde están. El nuevo responsable recibe el aviso del CRM y un negocio derivado en modo pase deja de estarlo. Si ya era el responsable responde `changed:false`.
- `crm_save_contact`
  - Entrada: `businessId`; `contactId` opcional (con él edita, sin él crea); `name` (obligatorio al crear), `role`, `phone`, `email`, `preferredChannel`, `isPrimary`, `notes`. Con `isPrimary:true` la persona principal anterior deja de serlo.
  - Salida: `{ok, created, contact:{id, name, isPrimary}, business:{id, code}}`. Al crear, si el negocio ya tiene una persona con el mismo nombre y el mismo teléfono o email, devuelve esa persona con `created:false` sin escribir (guarda contra reintentos); los valores pedidos que difieren vuelven en `notApplied` con un aviso y no se aplican.

### Duplicados y «No contactar»

Si el dato coincide con otro negocio, no se escribe nada y la respuesta es `DUPLICATE_MATCH` con `matches` (hasta 10): `id`, `code` (H-número), `name`, `city`, `matchedChannel` (`name`, `phone`, `whatsapp`, `instagram` o `email`), `via` (`business` o `person`), `relation`, `doNotContact` y `ownerName` (nombre visible, nunca el email del equipo). Es el equivalente de «Crear igual» de la app: el asistente muestra las coincidencias y, solo si el usuario confirma que es otro negocio, reintenta con `confirmDuplicate:true` y `confirmedMatchIds` con los ids confirmados (de 1 a 10; es obligatorio con `confirmDuplicate`). El servidor vuelve a comprobar y solo acepta si todo bloqueo actual está en esa lista; si aparece uno nuevo, responde `DUPLICATE_MATCH` otra vez. Eso también evita duplicar un negocio ya creado cuando ChatGPT reintenta después de una creación confirmada.

**«No contactar» nunca se puede pasar por alto en el MCP.** Una coincidencia con un negocio «No contactar» responde `DUPLICATE_DO_NOT_CONTACT` con `confirmable:false`, aunque se mande `confirmDuplicate`. Es más estricto que la app, donde el admin puede «Guardar igual» al editar o seguir con «Entendido» en una persona: ese caso se resuelve desde la app. Cuenta el teléfono y el WhatsApp en cualquier formato (con o sin código de país, `9`, `15` local o `0` de troncal), el Instagram y el email, tanto del negocio como de sus personas, y también los datos de las personas que se guardan con `crm_save_contact` (teléfono y email, excluyendo el propio negocio). Si la consulta llega a su tope de filas, falla cerrado.

### Reintentos e idempotencia

- `requestId` (uuid) en `crm_create_business`: si se repite, devuelve el mismo negocio con `created:false`. El asistente debe reusarlo al reintentar.
- Sin `requestId`, un reintento choca con el negocio recién creado y vuelve `DUPLICATE_MATCH`: no se duplica.
- Editar y reasignar son idempotentes: reaplicar los mismos valores responde `changed:false`.

### Historia «vía asistente»

Cada escritura queda en el journal comercial a nombre del admin, con `metadata.via='mcp'`, y Historia la muestra con el subtítulo «{admin} · vía asistente». Así se distingue lo que hizo una persona de lo que hizo el asistente. Limitación conocida: el cambio de «referido» que registra un trigger al reasignar no lleva la marca; la línea «Negocio asignado a…» del mismo momento sí.

### Errores

Un fallo es un resultado `isError:true` cuyo texto es `{ok:false, code, message, ...}`. Ninguno guarda datos.

| Código | Cuándo |
| --- | --- |
| `MCP_WRITE_DISABLED` | El flag `CRM_MCP_WRITE_ENABLED` está apagado. |
| `MCP_SCOPE_MISSING` | El flag está encendido pero el token no tiene `crm.write`: volver a vincular. Lleva `_meta["mcp/www_authenticate"]` pidiendo `crm.read crm.write`. |
| `PERMISSION_DENIED` | El usuario ya no es admin activo y autorizado, o el dominio lo prohíbe. |
| `VALIDATION` | Entrada inválida o regla de dominio (rubro, email, responsable inactivo, más de 8 verticales). Lista los campos, sin valores. |
| `NOT_FOUND` | El negocio o la persona no existe, o está en la papelera. |
| `MERGED` | El negocio se fusionó; trae `mergedIntoId`. |
| `DUPLICATE_MATCH` | Hay coincidencias confirmables; trae `matches` y `confirmable:true`. |
| `DUPLICATE_DO_NOT_CONTACT` | Alguna coincidencia es «No contactar»; trae `matches` y no se puede confirmar. |
| `CONFLICT` | Los datos cambiaron mientras se guardaban; consultar y reintentar. |
| `RATE_LIMITED` | Más de 30 escrituras por admin en 10 minutos. |
| `INTERNAL` | Error no clasificado; el mensaje no expone detalles. |

El límite de 30 escrituras cada 10 minutos por admin se cuenta en memoria del proceso: se reinicia con cada despliegue y no se comparte entre réplicas (hoy hay una sola instancia). El log registra `mcp_write` con herramienta, código, duración y, si corresponde, el id del negocio; nunca la entrada, nombres, teléfonos, emails ni tokens.

### Rollback

Definir `CRM_MCP_WRITE_ENABLED=0` (o quitarlo) y desplegar. Las herramientas de escritura desaparecen y las lecturas siguen. Con el flag apagado, cada refresh emite el access token y la credencial rotada sin `crm.write`, y el consentimiento rechaza `crm.write`. Por eso, al volver a encenderlo hace falta un consentimiento nuevo (re-vincular otra vez). Para cortar todo, `CRM_MCP_ENABLED=0`. Un token con escritura dura una hora (access) y 30 días (refresh): apagar el flag o desvincular en ChatGPT lo anula.

## Seguridad y operación

OAuth usa cliente predefinido, authorization code + PKCE S256, coincidencia exacta de redirect URI y resource. Códigos y refresh tokens se almacenan por hash; los códigos se usan una vez, los refresh rotan y los access duran una hora. Cada petición vuelve a validar que el usuario siga como admin activo y autorizado.

Las lecturas usan `CRM_MCP_DATABASE_URL` con transacciones `REPEATABLE READ READ ONLY`, timeout de cinco segundos y comprobación de privilegios. El manifiesto `src/server/mcp/requiredTables.mjs` es la fuente única de tablas para provisión, diagnóstico y test. No uses `DATABASE_URL` principal para consultas MCP de lectura; las escrituras, en cambio, usan la conexión principal como el admin autenticado.

Variables runtime: `CRM_MCP_ENABLED`, `CRM_MCP_DATABASE_URL`, `CRM_MCP_CLIENT_ID`, `CRM_MCP_CLIENT_SECRET`, `CRM_MCP_TOKEN_SECRET`, `CRM_MCP_REDIRECT_URIS`, `PUBLIC_APP_URL` y, opcional, `CRM_MCP_WRITE_ENABLED` (escritura, apagada por defecto). Los secretos viven en Coolify y no se copian al repo.

Para una instalación nueva, `node scripts/provision-mcp-reader.mjs --apply` crea el rol y concede `SELECT` sobre el manifiesto. En producción actual el rol ya existe y sus grants fueron completados el 07/11/2026; no repetir el provisionado ni rotar credenciales para conectar ChatGPT.

### SQL de grants para la instalación existente

Este es el conjunto exacto de privilegios requerido por las herramientas actuales. El operador debe revisarlo y aplicarlo en producción con la autorización de infraestructura correspondiente:

```sql
GRANT USAGE ON SCHEMA public TO crm_mcp_reader;
GRANT SELECT ON public.crm_accounts, public.crm_contacts,
  public.crm_verticals, public.crm_subtypes,
  public.crm_account_classifications, public.crm_account_seller_groups,
  public.crm_account_seller_group_members, public.crm_commercial_journal TO crm_mcp_reader;
GRANT SELECT (id, account_id, title, type_id, assigned_user_email,
  due_date, due_at, status, kind, origin, completed_at, deleted_at) ON public.crm_tasks TO crm_mcp_reader;
GRANT SELECT (id, name) ON public.crm_work_types TO crm_mcp_reader;
GRANT SELECT (id, account_id, contact_id, channel, status,
  last_interaction_at, created_at, last_actor_email, text_body, body)
  ON public.crm_messages TO crm_mcp_reader;
GRANT SELECT (id, account_id, contact_id, channel, category,
  summary, exact_text, other_detail, actor_email, occurred_at)
  ON public.crm_communication_responses TO crm_mcp_reader;
GRANT SELECT (id, account_id, contact_id, channel, status,
  received_at, subject, text_body, attachments)
  ON public.crm_inbound_messages TO crm_mcp_reader;
GRANT SELECT (id, account_id, how, outcome, occurred_at, actor_email, deleted_at)
  ON public.crm_activities TO crm_mcp_reader;
GRANT SELECT (id, account_id, seller_email, sold_at, previous_status, status,
  decided_by_email, decided_at) ON public.crm_account_sales TO crm_mcp_reader;
GRANT SELECT (id, display_name, role, deactivated_at, email)
  ON public.users TO crm_mcp_reader;
```

Decisión del propietario (07/11/2026): el rol lector puede leer `users.email`, necesario para enlazar las claves foráneas `assigned_user_email`/`actor_email` con `users.id` y `display_name`. MCP sustituye direcciones conocidas del personal en texto libre por `[equipo]`; las direcciones de clientes permanecen visibles según D3. Sólo se consultan emails de usuarios: teléfonos de staff requerirían conceder nuevas columnas sensibles y permanecen fuera del alcance. No conceder `users.phone`, `users.whatsapp_phones`, `users.sender_email`, `crm_activities.participants`/`contact_ids`/`notes`/`result`, destinatarios de mensajes, participantes de tareas ni direcciones/cabeceras de mensajes entrantes. El diagnóstico marca esas concesiones como `excessive_grant`; `users.email` no es una concesión excesiva.

Para desactivar el servicio, establecer `CRM_MCP_ENABLED=0` y hacer el despliegue autorizado. Revocar tokens globalmente requiere rotar `CRM_MCP_TOKEN_SECRET`; retirar admin/allowlist bloquea el acceso en la siguiente petición.

## Validación técnica

`scripts/test-mcp.ts` cubre OAuth/PKCE, consentimiento, replay, rotación, revocación de admin, herramientas, paginación, búsqueda, agenda, comunicación, agregados y privilegios del rol lector. La integración se corre únicamente contra una base PostgreSQL descartable migrada y sembrada. El manifiesto `REQUIRED_MCP_TABLES` enumera las tablas y columnas requeridas por todas las herramientas; la instalación existente necesita GRANT manual según el runbook, aprobado y ejecutado por el coordinador. La prueba local no confirma una conexión real de ChatGPT a producción.
