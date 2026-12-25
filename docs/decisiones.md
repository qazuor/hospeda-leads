# Decisiones estables del CRM

## Vendedores leen todos los negocios, escriben solo los suyos — 19/12/2026 (propietario)

Reemplaza la matriz «Ver ficha» de la spec 111 para los negocios ajenos vivos.

- **Listas.** Un vendedor lista todos los negocios vivos (no eliminados, no fusionados, no archivados), en el modo básico y en el avanzado, como un admin. El modo básico arranca en «Mis negocios» y su selector «Responsable» ofrece «Mis negocios», «Todos» y «Sin responsable»; el avanzado ofrece las vistas «Todos», «Mis negocios» y «Sin responsable» y el filtro «Responsable». Se quitó la condición «Responsable: vos (fijo)» y el subtítulo es el conteo simple. Exportar, Papelera y reasignación masiva siguen siendo solo de admin.
- **Ficha en solo lectura.** `assertBusinessVisible` deja pasar a un vendedor en un negocio vivo, no archivado y no fusionado de otra persona (de otro vendedor, sin responsable, del admin o «No contactar»). Datos, personas, notas, historia, conversaciones y tareas se leen. Archivado de otro vendedor sigue siendo 403 con `requestKind: 'assign'`; el archivado propio y el eliminado no cambian.
- **Escrituras sin cambios.** Siguen cerradas en el servidor (`assertAccountWritable`, `canModifyBusiness`, notas, datos de contacto). La lista marca `canModify=false` en las filas ajenas y la ficha devuelve `canModify=false` y un bloque `access` (`readOnly`, `unassigned`, `requestKind`, `responsibleIsAdmin`, `handedOverByMe`, `requestPending`).
- **«Reclamar este negocio».** La ficha ajena muestra un aviso («A cargo de otro vendedor», «Sin responsable» o «A cargo del admin», nunca un nombre) con el botón que manda el pedido existente (`transfer` o `assign`, un admin decide). Con un pedido pendiente muestra ese estado; en «No contactar» no hay botón. Sin acciones de contacto ni de registro en la ficha ni en las filas ajenas.
- **Opción A (propietario, mismo día): el vendedor ve quién es el responsable de cualquier negocio.** La ficha devuelve el `assignedUserEmail` y el `responsibleName` reales del responsable (vendedor o admin) y el aviso dice «A cargo de <nombre>»; las listas ya lo mostraban. Reemplaza, solo para el responsable del negocio, la regla B-1 de la spec 111 de no nombrar a otros vendedores. Motivo: el propietario eligió utilidad, y el vendedor ya lee notas y conversaciones del negocio.
- **Privacidad que se mantiene (N14, B-1).** Un vendedor no recibe el nombre ni el email de quien tiene una tarea ajena, ni de quien marcó una venta o avisó que no existe, ni `referredOriginalOwnerEmail`, `verifiedByEmail` o `deletedByEmail` ajenos. La Historia sigue sin nombrar admins. Las columnas de próximo paso y «Te respondió» cuentan solo lo propio.

## Spec 115 — avisos como notificación del sistema y por mail — 08/12/2026

Detalle en `docs/crm-roadmap/115-avisos-push-y-mail.md`.

- **Canales.** Web Push con una PWA mínima (manifest, íconos del isotipo y `sw.js` sin caché offline) y mail de respaldo por Brevo. Configuración → Avisos tiene tres columnas por tipo («En el CRM», «Notificación», «Mail»), prendidas por defecto. Apagar «En el CRM» deshabilita las otras dos sin borrar sus valores.
- **Cuándo sale.** La notificación sale al momento; una que no salió en 10 minutos ya no sale. El mail sale si el aviso sigue sin leer a las 2 horas; si eso cae entre las 21:00 y las 08:00 de Argentina, a las 08:00. Los diarios no tienen mail propio: van en el «Resumen de las 8» (08:00–11:59, uno por día, sin reintento) y se notifican solo cuando los crea ese proceso.
- **Nunca reenviar lo incierto.** Un mail con timeout, conexión cortada u otro 5xx queda fallido; solo se reintenta (hasta 3 veces) cuando el pedido no salió (429, 503, DNS, conexión rechazada). Un reclamo abandonado se marca fallido. Al apagar el servidor se liberan los mails todavía no intentados.
- **Tope de 96 horas (propietario).** Un mail con más de 96 horas de atraso no se manda nunca: prender el envío después no manda avisos acumulados.
- **Compuerta de envío.** Solo se manda con `NOTICE_DELIVERY_ENABLED=1` y el host de `PUBLIC_APP_URL` en `NOTICE_DELIVERY_HOSTS` (por defecto `crm.hospeda.com.ar`); en desarrollo `buildAppEnv` fuerza vacías las claves. Las claves VAPID no se rotan.
- **Suscripción atada a la sesión.** Cerrar sesión la borra (cascada) y una sesión vencida no recibe. Solo se aceptan endpoints de servicios de push conocidos (FCM, Mozilla, Apple, WNS).
- **Navegador compartido (propietario).** El navegador recuerda quién activó las notificaciones y solo las sesiones de esa persona reenvían la suscripción; otro usuario ve «Activar notificaciones».
- **Las marcas de entrega no tocan la versión en vivo** de `work`: el trigger de `crm_notices` ignora las columnas de entrega.

## Spec 112 — MCP de escritura acotada para administradores — 03/12/2026

Detalle en `docs/crm-roadmap/112-mcp-escritura-admin.md` y operación en `docs/crm-mcp.md`.

- **D1. Solo admin.** El mismo control que la lectura: admin activo en `authorized_emails`, revalidado en cada request y dentro de la transacción de cada escritura. Sin vendedores.
- **D2. Cliente ChatGPT, ya conectado.** El propietario vuelve a vincular una vez al agregar `crm.write`.
- **D3. Fase 1 con cuatro herramientas:** `crm_create_business`, `crm_update_business`, `crm_reassign_business`, `crm_save_contact`. Tareas, comunicación, estado del negocio y «Verificado» quedan para una fase 2 que se propone aparte.
- **D4. Se reusa la lógica de dominio de la app** (`createAccount`, `editAccount`, `saveContact`, `updateBusinessFields`) como el admin autenticado y sobre la conexión principal. Sin rol escritor ni SQL de negocio duplicado. Las lecturas no cambian.
- **D5. Scope `crm.write` con consentimiento propio y flag `CRM_MCP_WRITE_ENABLED`, apagado por defecto.** Con flag apagado o sin scope, las herramientas no se listan y una llamada responde `MCP_WRITE_DISABLED` o `MCP_SCOPE_MISSING`.
- **D6. Duplicados.** Si hay coincidencia no se escribe nada y se devuelven las coincidencias (H-número y canal). Se reintenta con `confirmDuplicate:true` y `confirmedMatchIds` atado a las coincidencias mostradas; si aparece un bloqueo nuevo, vuelve `DUPLICATE_MATCH`. Una coincidencia «No contactar» no se puede confirmar.
- **D7. Aprobación en cada llamada.** Anotaciones `readOnlyHint:false` (y `destructiveHint`/`idempotentHint` según corresponda). Ratifica la decisión del 09/11/2026: las escrituras MCP requieren confirmación explícita y nunca envían mensajes.
- **D8. Journal atribuido al admin y marcado `via:'mcp'` en `metadata`** (sin migración), mostrado en Historia como «vía asistente».
- **D9. Configuración → ChatGPT (MCP) muestra si la escritura está habilitada;** se actualizan `docs/crm-mcp.md` y `.env.example`.
- **Nunca en el MCP:** papelera, archivar, fusionar, marcar o quitar «No contactar», confirmar o rechazar ventas, enviar mensajes o abrir canales.
- **Decisión del propietario 1 (03/12/2026): «No contactar» más estricto que la app.** En el MCP una edición o una persona cuyo teléfono (en cualquier formato), WhatsApp, Instagram o email coincide con un negocio «No contactar» se bloquea siempre (`DUPLICATE_DO_NOT_CONTACT`), aunque en la app el admin pueda «Guardar igual» o seguir con «Entendido». Ese caso se resuelve desde la app.
- **Decisión del propietario 2 (03/12/2026): escribir sobre un negocio «No contactar» o archivado está permitido,** igual que en la app. Corregir datos, agregar personas o cambiar el responsable no implica contacto.
- **Decisión del propietario 3 (03/12/2026): el alta vía asistente nace «Verificado»,** como cuando la carga un admin en la app.
- **Flag apagado quita `crm.write` de las credenciales.** Con `CRM_MCP_WRITE_ENABLED` apagado, cada refresh emite el access token y guarda la credencial rotada sin `crm.write`, y el POST de consentimiento rechaza `crm.write`. Al reencender el flag hace falta un consentimiento nuevo.
- **Re-vinculación manual aceptada.** Sin `crm.write` las herramientas de escritura no se listan, así que ChatGPT no ofrece volver a vincular solo. El propietario lo hace una vez pidiendo `crm.read crm.write offline_access`.
- Límite de 30 escrituras por admin cada 10 minutos, contado en memoria del proceso (una sola instancia en Coolify; si se escala hay que moverlo a la base).

## Spec 111 — decisiones del dueño N14, N15, N1, N2 y N16 — 02/12/2026

- **N14. Tareas de un negocio.** Una tarea sobre un negocio solo puede ser para su responsable efectivo (el asignado y, si está derivado, también el dueño original) o para el admin que la crea. Las tareas generales (sin negocio) siguen pudiendo ir a cualquiera o a «Todos los vendedores». El servidor lo exige al crear, al asignar a varios y al reasignar (`/_api/work`, 400 `TASK_ASSIGNEE_NOT_RESPONSIBLE`); «Nueva tarea» del admin preselecciona al responsable, oculta «Todos los vendedores» y explica por qué. Las tareas viejas ya asignadas a otra persona no se reescriben.
- **N14, privacidad en la lista de tareas.** En `GET /_api/work` un vendedor solo recibe su propio email y nombre de responsable; para la tarea de otra persona ambos llegan en null y `assigneeKind` dice `admin` o `seller` («La tiene el admin» / «La tiene otro vendedor»). En «Nueva tarea» con negocio, si el responsable está inactivo la tarea queda para el admin y se avisa «El responsable está inactivo».
- **N15. Notas en «No contactar».** Una nota no es un contacto: «Agregar nota» queda habilitada en negocios «No contactar» para su responsable (y el admin), en la ficha, la Bandeja y las listas. El servidor usa `assertAccountNoteWritable` (archivado, Papelera, fusionado y negocios ajenos siguen cerrados). Todos los caminos de contacto siguen bloqueados.
- **N1. Ciudad en el paso 1 de «Agregar negocio».** La búsqueda pide la ciudad junto con el nombre, teléfono o Instagram y la manda a `/_api/business/similar`, así el bloqueo por nombre casi igual (≥ 85) en la misma ciudad aparece antes del formulario; la ciudad pasa al formulario. Teléfono, WhatsApp, email e Instagram siguen bloqueando en cualquier ciudad.
- **N2. «Es otro negocio, pedirle al admin».** Antes de enviar se abre un diálogo con «¿Por qué es otro negocio?» opcional (hasta 500 caracteres). El motivo se guarda dentro de `crm_business_requests.new_business` como `reason` (sin columna nueva; en blanco no se guarda) y el admin lo lee en la tarjeta de «Para revisar». Aprobar el pedido solo usa los datos del borrador.
- **N16. Instagram en «¿Cómo fue?».** «Registrar comunicación» ofrece En persona / Llamada / WhatsApp / Instagram / Otro (migración 076, valor `instagram` en `crm_activities.how`, actividad tipo `message` con `channel='social'` como el resto de las actividades de Instagram, tarea «Volver a escribir por Instagram» si no atendió). En un negocio sin teléfono con Instagram viene preseleccionado Instagram; sin ninguno de los dos, «Otro». Registrar Instagram es solo lo que declara el vendedor, como las demás opciones: no prueba respuesta, interés ni pago.

## Spec 111 — Duplicados al editar y negocio propio al crear — 03/12/2026 (propietario, «opción 4»)

- **Editar un negocio.** Si el teléfono, WhatsApp, email o Instagram que cambió coincide con otro negocio vivo, el servidor responde 409 `DUPLICATE_BLOCKED` con la lista y `confirmable`; el vendedor o el admin pueden reenviar con `confirmDuplicate` («Guardar igual»). El aviso promete la revisión en «Duplicados» solo si todas las coincidencias son de campos del negocio (`via: 'business'`) y ninguno de esos pares está marcado «No son duplicados»: el teléfono o el email de una persona no forman par allí, y entonces el aviso solo dice «Si son negocios distintos, podés guardarlo igual.». El aviso nunca nombra a otras personas.
- Excepción: si alguno de los negocios que coinciden es No contactar, el vendedor no puede confirmar (`confirmable:false`, aviso «No podés guardar ese dato: es de un negocio que pidió no ser contactado…»); el admin sí puede «Guardar igual».
- **Crear un negocio («Agregar negocio»).** Si todos los negocios que bloquean son del propio vendedor, activos (no archivados), sin No contactar y por un dato de contacto, el aviso pasa a «Este dato ya está en tu negocio H12 · X. ¿Es otro negocio tuyo?» y puede «Crear igual» (`confirmDuplicate`). Cualquier otro bloqueo (otro vendedor, sin responsable, del admin, archivado, No contactar o nombre casi igual en la misma ciudad) sigue igual, con sus pedidos. El admin crea como antes.
- El servidor decide quién puede confirmar (`editDuplicateBlock` y `duplicateBlock` en `src/helpers/businessDuplicateMatch.ts`); el cliente solo muestra lo que el 409 o la búsqueda dicen.
- Revisión de 334c7880: la confirmación del vendedor se decide con una consulta sin límite de filas (`findContactConflicts`: No contactar al editar; todo lo que no es propio, activo y contactable al crear), nunca con la lista cortada a 50/10. Al editar, el control No contactar corre siempre con los valores nuevos: por nombre y ciudad rechaza (también al admin) y por teléfono, WhatsApp o Instagram se suma a la lista avisada. En «Agregar negocio», «Crear igual» queda atado a los datos que se confirmaron y se pierde si cambian.

## Spec 111 — Duplicados en «Agregar negocio» — 02/12/2026 (propietario, pregunta abierta 2)

- Teléfono, WhatsApp, Instagram y email iguales a los de otro negocio bloquean la creación en cualquier ciudad. El teléfono o el email de una persona del negocio cuentan como del negocio.
- El nombre bloquea solo si su puntaje de parecido (`nameSimilarityScore`, 0–100) llega a `NAME_BLOCK_SCORE` (una sola constante; el propietario la fijó en 85 el 2026-12-02) y el negocio está en la misma ciudad normalizada. Normalización: minúsculas, sin acentos, ñ ≈ n (solo en esta comparación; la búsqueda general mantiene ñ ≠ n), sin `de, del, la, las, el, los, y, e`. Puntaje por palabra: igual 100, abreviatura o prefijo de 3+ letras 90, error de tipeo chico `100 × (1 − distancia / largo)` (hasta 0 errores con 3 letras, 1 hasta 6, 2 desde 7), si no 0. Se promedian las palabras del nombre más corto emparejadas con palabras distintas del otro, en cualquier orden, y se restan 5 puntos por cada palabra de más del nombre largo (máximo 20). Ese puntaje es el «NN% parecido» de la pantalla; los trigramas solo prefiltran y ordenan en SQL. Con 85, contra «Cabañas del Río» bloquean «cabanios del rio» (88), «Cabañas Rio» y «Rio Cabañas» (100), «Cab. del Río» (95) y «cabanas del rio» (100); «Cabañas del Sol», «Hotel del Río» y «Cabañas Los Aromos» (50) solo avisan. Con 85, «Hotel» contra «Hostel» (83) solo avisa.
- Detalles de implementación que quedan fijos hasta que el propietario diga otra cosa: un nombre de una sola palabra contra uno más largo puntúa 0 (para que «Cabañas» no bloquee todos los «Cabañas …» de la ciudad) y una palabra con números solo coincide consigo misma («Cabañas 2» ≠ «Cabañas 3»).
- El aviso de bloqueo dice con qué negocio choca (nombre, código y ciudad) y qué coincidió; nunca nombra al otro vendedor.
- Salida del vendedor: «Es otro negocio, pedirle al admin» crea un pedido `new_business` en `crm_business_requests` (migración 073) sobre el negocio que bloquea, con los datos del formulario. El admin lo ve en «Para revisar» como «Pedido de alta»: «Crearlo para {vendedor}» lo crea a su nombre y Verificado; «Es el mismo» no crea nada. Un No contactar con el mismo teléfono o WhatsApp no tiene salida (sigue el mensaje de No contactar). El admin sigue pudiendo «Crear igual».
- La parte pura del algoritmo vive en `src/helpers/businessDuplicateMatch.ts` (compartida con el cliente); el SQL en `src/helpers/businessDuplicates.ts`.

## Spec 111 — CRM sin gestiones — 02/12/2026

- Las decisiones D1–D24 del propietario están en `docs/crm-roadmap/111-rediseno-flujo-de-venta.md` (§Decisiones). Resumen: el negocio es el único objeto comercial (no hay gestiones, etapas ni resultados); el estado del negocio (Nuevo, Contactado, Interesado, Vendido · por confirmar, Cliente, No le interesa) es la única fuente de verdad y cambia con «Registrar comunicación»; Verificado y No contactar son marcas aparte; Cliente solo lo confirma un admin; «No le interesa» agenda la retomada.
- La acción para pasar un negocio al administrador se llama «Derivar al admin». La interfaz y la guía nunca nombran a la persona que administra.
- El script de WhatsApp exige como mínimo la versión 2.0.0 (`USERSCRIPT_MIN_VERSION`); las anteriores reciben «Actualizá el script desde el CRM.».
- Se quitó la confirmación manual de envíos («Sí, se envió» / «No se envió») del flujo de la ficha: lo que pasó se registra con «Registrar comunicación»; WhatsApp e Instagram se confirman solos con el script o el eco de Meta.
- Respuestas provisorias, **pendientes de confirmación del propietario**: clientes filtrados → Cliente en el paso de datos; archivar solo admin; avisos arriba de «Tus números». (El bloqueo por nombre parecido ya está decidido: ver la sección siguiente.)
- Paso de datos de producción: script aparte, dry run por defecto, ejecución con nombre de base y conteos esperados, una transacción `SERIALIZABLE`, antes del deploy que aplica 067–074. Las migraciones nunca borran datos.
- **Regla de datos (propietario, 02/12/2026; reemplaza la regla K):** no se borra ningún negocio, nunca. Papelera, fusionados (con su registro de fusión), archivados, clientes, filtrados y no tocados pasan al modelo nuevo con sus condiciones, datos, personas, clasificaciones, grupos, No contactar (también las restricciones por canal), derivación, evidencias y su historial (`crm_commercial_journal`). Se borra toda la actividad. Única excepción: los mensajes de «La Comarca» (la única conversación de venta real) se conservan y se ven en su Historia y Bandeja; sus gestiones, tareas y notas se borran. El estado nuevo lo pone la 068 sin mirar la actividad: Cliente si `is_client`, si no Nuevo; Verificado si estaba filtrado o revisado. Como la 067 es inmutable y su guardia no admite esas filas, el script las aparta en `spec111_carryover` y la migración 074 las devuelve (detalle en el runbook). De La Comarca se conservan también los envíos de resultado incierto (`submitting`, `unknown`) con su correo y eventos, para que nunca se pueda reenviar algo que quizá salió. El rollback restaura siempre en una base nueva.

## Privacidad de correos del personal en MCP — 07/11/2026

- El rol lector de MCP puede leer `users.email` para resolver responsables y actores a `users.id`/`display_name`, mediante igualdad exacta de email, respetando la clave foránea. Los correos del personal nunca aparecen en la salida de ninguna herramienta MCP; si no hay coincidencia, el ID/nombre de responsable o actor queda `null`.
- `users.email` es una columna permitida, no una concesión excesiva. Siguen prohibidas las columnas sensibles no requeridas, incluidos `lead_journal.actor_email` y `actor_user_id`.

## Presencia de usuarios en el CRM — 05/11/2026

- «En línea» significa que el usuario tiene el CRM abierto en una pestaña visible y el servidor recibió su heartbeat en los últimos 120 segundos. El cliente envía cada 60 segundos solo visible, al cargar si ya está visible y al volver a primer plano, con un límite de un envío cada 20 segundos.
- La presencia se guarda por usuario y fuente (`crm`, `whatsapp`, `instagram`) en `user_presence`; un heartbeat por fuente actualiza como máximo cada 20 segundos. El CRM informa solo pestañas visibles; WhatsApp Web e Instagram informan actividad del userscript visible. La lista admin agrega fuentes vistas en los últimos 120 segundos, excluye usuarios desactivados y no prolonga ni modifica sesiones.

## Recorrido comercial y catálogo de mensajes v3 — 02/11/2026

- El negocio se registra y crea su propia ficha; la prueba de 30 días empieza al publicarla y la suscripción se elige al terminar. Ofrecer que Hospeda arme la ficha es un rescate: solo si el cliente dice que no entiende cómo hacerlo, luego de que se registre.
- El primer contacto pide permiso con una pregunta sencilla y no adjunta material. La presentación se comparte en el mensaje posterior a un sí. La bienvenida no pide material.
- Los mensajes llevan links reales del sitio (verificados el 02/11/2026): registro `/es/auth/signup/`, planes por rubro, presentación por rubro, preguntas frecuentes e Instagram. El primer mensaje por chat solo nombra el dominio `hospeda.com.ar`: un link largo desde un número desconocido parece spam.
- La migración 036 ya está aplicada y no se reescribe; 058 conserva el catálogo v3 y 060 reemplaza el catálogo con v4.
- Catálogo v4: los materiales activos requeridos para «Envío de la información» son «Presentación corta · Alojamientos», «Presentación corta · Comer y salir», «Presentación corta · Experiencias», «Cómo funciona Hospeda» y «3 formas de estar en Hospeda». Proveedores enlaza el directorio. Si existen materiales activos, 060 falla si falta o está duplicado cualquiera de esos títulos; si no hay materiales activos, omite las referencias.

## Cuenta propia del user script — 01/11/2026

- WhatsApp compara la cuenta abierta en WhatsApp Web con cualquiera de hasta cinco números asignados al usuario del CRM; si no hay números asignados, usa `WHATSAPP_ACCOUNT_PHONE` como fallback global. Si ambos faltan, se conserva el comportamiento actual. El status mantiene `whatsappAccount` para scripts viejos: entrega el número si hay uno y `null` si hay cero o varios. Instagram sigue usando `INSTAGRAM_ACCOUNT_USERNAME`.

Estas decisiones provienen del propietario y del comportamiento revisado. Cambiarlas requiere tratar el cambio como funcional, no esconderlo en una corrección estética. El estado de implementación y los pendientes están en documentos separados.

## Entidades y recorrido comercial

- Un negocio es una cuenta comercial. Puede tener varias personas y varias gestiones independientes.
- Alta manual/importación crea el negocio; no fabrica una gestión, actividad, conversación ni tarea.
- Iniciar gestión es explícito. Cancelar su formulario no crea nada. El nombre inicial editable es Presentación de Hospeda; no se elige arbitrariamente una etapa histórica como etapa inicial.
- El responsable del negocio y el de cada gestión se conservan como ámbitos distintos cuando ya difieren. Una tarea delegada no cambia el responsable comercial.
- Contactar debe ser el mismo recorrido desde negocio, gestión, Hoy y próximo paso: elegir contexto/persona/canal, preparar libre o con modelo, revisar y ejecutar. Siempre termina en «¿Cómo salió?» y «¿Cómo sigue?» (ver «UX de octubre de 2026»).
- Abrir WhatsApp/email/llamada no prueba envío, respuesta ni contacto realizado. Preparar un borrador no completa una tarea.
- Después de cada contacto o resultado hay que elegir cómo sigue: agendar una tarea o «No agendar nada» con motivo (2B, 20/10/2026). Se crea en una transacción. No modifica otras tareas; la etapa de una gestión solo cambia si la persona marca la casilla sugerida (9A).
- Acuerdo comercial, condición Cliente, cierre Ganada, pago y entrega son hechos distintos. No inferir pagos ni activar servicios automáticamente.

## Permisos y comunicación

- Historial global, Papelera y administración tienen permisos de admin; operaciones comerciales siguen el alcance del usuario. Comprobar en servidor, no solo ocultar botones.
- La lectura compartida de un negocio no otorga escritura o permiso de preparar mensajes en una gestión ajena.
- No contactar bloquea el negocio completo: no se contacta por ningún canal y, para quienes no son admin, el negocio es de solo lectura (1C, #192); se cancelan sus tareas pendientes (D3). Solo un admin lo levanta. Ver «UX de octubre de 2026».
- Un delegado puede registrar el resultado de su tarea. El envío/preparación de mensajes mantiene el permiso del responsable de la gestión o admin hasta acordar otra política.
- Email y WhatsApp tienen modelos para todos los perfiles, incluido Referente. Sin perfil/vertical explícito no excluir modelos arbitrariamente; con contexto conocido respetar su segmentación.
- La biblioteca es administrada: los vendedores seleccionan materiales existentes. Un vínculo o preview no equivale a enviarlos.
- No inventar promociones, precios, garantías, trayectoria investigada ni resultados de envío en textos/modelos.

## Auditoría de estados

- Cada cambio de estado del negocio, fecha de recontacto, marca Cliente, No contactar o derivación a Leandro debe dejar evidencia en el journal del negocio y en el historial global.
- Cada cambio de etapa de una gestión debe aparecer en el historial del negocio asociado y en el historial global. Las etapas se conservan como eventos inmutables de pipeline.
- La auditoría de campos de estado del negocio vive en la base para cubrir cambios indirectos o automáticos, además de las rutas de UI/API.
- Si un estado del negocio cambia como consecuencia de otra operación, conservar al usuario que inició la operación y mostrar además que el cambio fue automático, junto con la causa cuando se conoce. Un cambio desde el control del campo se muestra como directo.

## Búsqueda, filtros y vistas

- Búsqueda ignora mayúsculas y acentos, preserva el texto original y distingue ñ de n.
- El texto libre participa como filtro AND junto a los bloques avanzados; preservar AND/OR, exclusiones y rangos.
- Click en un badge activo modifica únicamente su valor. Campo y operador permanecen fijos: un filtro Responsable continúa filtrando Responsable.
- Catálogos usan sus valores reales; no renombrar verticales/perfiles históricos ni equipararlos silenciosamente.
- Guardar vista ofrece el recorrido correspondiente a vista nueva, vista elegida o modificaciones de una vista. Conservar identidad, filtros y restricciones.
- Ctrl/Cmd+K combina navegación/acciones y búsqueda de entidades. La búsqueda de archivos cubre título/nombre y permisos; no significa OCR ni búsqueda dentro de todos los PDFs. La búsqueda devuelve resultados acotados, no un listado exhaustivo.

## Diseño y UX

- Mantine es la biblioteca elegida. Usar wrappers y clases compartidas para corregir el sistema, no una página aislada.
- Los grupos del listado de Negocios pueden limitar cuántas líneas se ven en la tabla; sin límite se muestran todos. Los datos ocultos se consultan en un popover que conserva etiquetas, editores y permisos. La grilla muestra todos los miembros porque tiene espacio.
- Header móvil de una fila con hamburguesa y menú Drawer. Mantener rutas, permisos, teclado y restauración de foco.
- Jerarquía clara, controles compactos, badges centrados, menús con espacio entre icono/texto, acciones por icono sin borde innecesario y foco visible discreto.
- No llenar cards con filas vacías; conservar contexto útil y acciones legibles en móvil.
- Auditoría visual significa operar la app: editar, filtrar, abrir menús/diálogos, guardar, cancelar, provocar errores y reintentar. Entrar a cada URL no basta.
- Pedidos visuales no autorizan cambiar endpoints, datos, permisos ni reglas comerciales.
- Loading visible en toda acción y listado; evitar doble clic/submit desde el comienzo; conservar el borrador ante error.
- Toasts pueden ofrecer destinos, reintento y Deshacer cuando sea realmente reversible. No prometer deshacer un envío o borrado definitivo.
- Fechas de calendario comercial se presentan en Argentina; no desplazar el día por una conversión UTC implícita.

## UX de octubre de 2026 — decisiones del propietario

Revisión de usabilidad para vendedores sin experiencia en CRM. Decisiones del 20 y 21/10/2026; el estado de implementación está en [estado-desarrollo.md](estado-desarrollo.md) (mergeado en `staging`, sin deploy).

- **1C (20/10) — Lectura para el responsable.** Un negocio archivado o No contactar sigue legible para su responsable (`crm_accounts.assigned_user_email`) con un banner rojo («No contactar · Pidió no ser contactado el {fecha}. Solo un administrador puede levantar el bloqueo.»); todas las acciones de contacto quedan deshabilitadas. Solo un administrador modifica o levanta el bloqueo. Desde #192 (21/10) un negocio No contactar es de solo lectura para quienes no son admin aunque no esté archivado. Quien solo tuvo una gestión sobre ese negocio no gana acceso. Crear un duplicado de un negocio No contactar se bloquea («Ese negocio pidió no ser contactado. Consultá con un administrador.»), también para admins, que levantan el bloqueo en el registro existente. Reemplaza la regla anterior de que solo un administrador consulta archivados.
- **D1 (21/10, propietario) — Quién registra «Pidió no ser contactado».** Solo el responsable del negocio, el de alguna de sus gestiones o un admin; el servidor lo exige y la interfaz oculta o deshabilita la opción con una explicación.
- **16A (20/10) — Alcance del aviso.** El banner de No contactar también refleja una respuesta registrada como «Pidió no ser contactado» (`do_not_contact_response`), no solo el cierre de una gestión.
- **D3 (21/10, propietario) — Tareas al quedar No contactar.** Se cancelan todas las tareas pendientes del negocio con el motivo «Se canceló porque el negocio quedó marcado No contactar.», que queda en el historial. Al levantar el bloqueo no se restauran.
- **D4 (21/10, propietario) — Contacto pasado de acompañamiento en un negocio No contactar.** Registrar como realizado un contacto de acompañamiento (`care`) ya ocurrido (completar un intento manual o corregir su resultado) sigue guardando lo que pasó, pero solo marca el negocio como Es cliente si lo registra un admin. Para el resto no da error: el contacto queda registrado y el negocio no cambia. En negocios sin No contactar no cambia nada.
- **2B (20/10) — Después de contactar.** Tras cualquier contacto, desde cualquier entrada, la cadena «¿Cómo salió?» → «¿Cómo sigue?» no se puede omitir: hay que agendar una tarea o elegir «No agendar nada» con motivo (presets u «Otro (contame)» con texto). 14A: se puede salir del diálogo sin anotar el resultado tras confirmar, pero el contacto queda como pendiente visible en Hoy (tarjeta «Pendientes de contacto», bloque «Anotá cómo salió», desde la spec 100 D8) y en «Requiere acción» del negocio hasta resolverlo o hasta que vence (spec 100 D1).
- **3A (20/10) — Una sola lista de resultados:** No respondió · Respondió, le interesa · Pidió que lo contacte más adelante · No le interesa · Pidió no ser contactado · Otro (contame), más los extras propios de cada propósito (p. ej. «Entrega confirmada»). Los valores antiguos se muestran mapeados; no se reescribe el historial. Migración 027.
- **9A (20/10) — Etapa sugerida.** Al elegir un resultado se ofrece la casilla «¿Pasar la gestión a {etapa sugerida}?», desmarcada por defecto. Si se marca, la gestión pasa como un cambio de etapa común hecho por la persona, con una nota neutra. Solo sugiere avanzar a etapas abiertas; los resultados de cierre no sugieren nada.
- **7A (20/10) — Recontactar con fecha.** Crea la tarea «Volver a contactar» para el responsable del negocio en esa fecha (una por negocio y fecha) y avisa «Agendamos «Volver a contactar» para el {fecha}». Cambiar la fecha mueve la tarea. Al borrar la fecha, cambiar el estado o archivar, la tarea se cancela solo si sigue pendiente y sin tocar. Al marcar No contactar se cancelan todas las tareas pendientes del negocio (D3).
- **Recontacto al cerrar una gestión (21/10, propietario, #196).** Cuando se cierra la última gestión abierta con una fecha de recontacto, el único recordatorio es la tarea de la gestión «Recontactar según lo acordado»: no se crea ni se mueve «Volver a contactar» del negocio, y la tarea del negocio que siga sin tocar en el día guardado se cancela (motivo «cambió a otro día» si el día difiere; si es el mismo, «Se canceló porque la gestión ya tiene su propia tarea de recontacto para ese día.»). Sin fecha, el cierre cancela la tarea sin tocar con el motivo habitual. En un negocio archivado el cierre no escribe fecha ni toca tareas. Al cambiar el responsable del negocio (edición, edición masiva, derivación a Leandro y su reversión), la tarea «Volver a contactar» sin tocar pasa al nuevo responsable; si se borra el responsable no se hace nada.
- **Dueño del recordatorio al cerrar (21/10, propietario).** La tarea «Recontactar según lo acordado» que crea un cierre con fecha queda a cargo del responsable del negocio (`crm_accounts.assigned_user_email`); si el negocio no tiene responsable, del responsable de la gestión y, si tampoco hay, de quien cierra. Solo cambia esa tarea; el resto de las tareas de la gestión sigue igual. Como ahora es la misma persona, la cancelación de la «Volver a contactar» sin tocar deja un único recordatorio. Al cambiar el responsable del negocio, esa tarea sin tocar también pasa al nuevo responsable.
- **Volver a guardar Recontactar después de un cierre (21/10, propietario).** Si el negocio se guarda otra vez como Recontactar con fecha y existe la tarea «Recontactar según lo acordado» sin tocar (pendiente, sin hora, sin reprogramar, a cargo del responsable del negocio, en la fecha guardada), esa tarea se mueve a la nueva fecha (misma fecha: no cambia nada) y no se crea «Volver a contactar». Si no existe, se aplica 7A.
- **Salir de Recontactar después de un cierre (21/10, propietario).** Cuando el negocio deja Recontactar (otro estado, se quita la fecha o se archiva), la tarea «Recontactar según lo acordado» sin tocar del día guardado se cancela junto con «Volver a contactar», con el mismo motivo que esa tarea para cada caso. Una tarea reprogramada, con hora, reasignada o renombrada sigue pendiente. Al cerrar con fecha, si quien cierra no es el responsable del negocio, el aviso le dice «La tarea «Recontactar según lo acordado» quedó agendada para {nombre}.».
- **8A (20/10) — Datos de contacto con gestión abierta.** Quien tiene una gestión abierta sobre el negocio puede editar teléfono, email, WhatsApp y personas (agregar o editar; no borrar personas ni cambiar la Principal), no responsable, estado ni datos estructurales. Todo queda auditado. Excluye negocios No contactar (valor por defecto del coordinador, aplicado en #172 sin objeción), para que una gestión abierta no pueda borrar un teléfono No contactar y desactivar el bloqueo de re-alta.
- **13B (20/10) — Teléfono de persona.** Si coincide exactamente con el de un negocio No contactar, solo se advierte al guardar («Este teléfono es de un negocio que pidió no ser contactado.»). El bloqueo duro queda para volver a dar de alta el mismo negocio (teléfono o WhatsApp exactos, o nombre y ciudad). **D2 (21/10, propietario):** además hay un aviso no bloqueante al contactar (Contactar, llamada, contacto desde tarea) cuando el teléfono de la persona elegida coincide con el de un negocio No contactar.
- **4A y 5A (20/10) — Vistas y navegación del vendedor.** Por defecto «Mis negocios» y «Mis gestiones», con «Todos» a un clic; el admin conserva «Todos». Menú del vendedor: Hoy (pestañas Lista, Calendario y Para retomar, que absorben Agenda y Reactivación), Negocios, Gestiones y Ayuda. «Más opciones» es solo admin y se llama «Administración».
- **6a–6d (20/10) — Vocabulario.** Se mantiene «Gestión» con una explicación; se mantienen los nombres de tipos de gestión con una línea de ayuda por tipo; «Sin seguimiento programado» pasa a «Sin tarea agendada» (solo la etiqueta; el valor no cambia). Términos: Negocio, Persona, Contactar solo como verbo, Gestión, Etapa (gestión) y Estado (negocio), Agendar tarea, Anotar lo que pasó / Anotar cómo salió, «¿Cómo salió?», Responsable del negocio / de la gestión / tarea «Asignada a», Borrar (cargada por error) y «Ya no hace falta». La fuente es `src/content/vocabulary.ts`, protegida por un test de términos prohibidos.
- **15B (20/10) — Color por rubro.** Cada vertical tiene un color fijo y estable (contraste mínimo 4,5:1, tema claro y oscuro).
- **Notas de etapa (20/10, 23:26).** Las notas de cambio de etapa de una gestión (`crm_pipeline_events.management_note`) se muestran en «Qué pasó» a todo usuario que pueda leer el negocio.
- **Ctrl/Cmd+K y archivados (21/10, valor por defecto del coordinador).** Muestra los negocios archivados («· Archivado») a su responsable actual y a admins; nunca los de Papelera ni fusionados; los colegas no ven los archivados ajenos.
- **Primeros pasos en Hoy (21/10, valor por defecto del coordinador).** «Contactá a un negocio» cuenta solo envíos confirmados (enviado manualmente, aceptado, entrega confirmada, respondido) o una actividad con resultado de contacto real. Un intento sin respuesta tilda solo «Anotá cómo salió». Abrir WhatsApp, guardar borradores o no enviar nunca cuentan.
- **Sin email diario (20/10, decisión 10B)** por ahora.
- Flujo de integración: cada PR a `staging` con CI verde y revisión fresca; nunca a `main` (decisión 11).

## Archivo, Papelera y metadatos recuperados

- Archivar: conservar un negocio válido que ya no se trabajará activamente (`crm_accounts.archived_at`).
- Papelera del negocio: eliminación lógica por registro incorrecto o fuera de alcance (`crm_accounts.deleted_at`, autor y motivo). Es independiente de Archivo.
- Papelera de gestiones: consulta su `leads.deleted_at`; no equivale a eliminar el negocio. El antiguo filtro de oportunidad eliminada sigue refiriéndose a la gestión.
- Eliminación definitiva es una operación distinta y restringida. No sustituir soft delete por archivo ni presentar ambos como un cambio de nombre.
- `origin` y `source_reference` preservan origen/ref histórica sin reemplazar `discovery_source` ni `verification_urls` actuales.
- `status` es la única fuente de verdad para distinguir Nuevo de Revisado. `review_status` se conserva como dato histórico/compatibilidad para respaldar la migración. El Estado sigue siendo la única fuente de verdad; la columna/badge Revisados edita `status` entre Nuevo y Revisado (decisión del propietario, 22/10/2026).
- `subscription_label` es etiqueta histórica; no acredita pago ni convierte a Cliente.
- `source_lead_id` es referencia histórica/técnica, no autorización para recrear las gestiones eliminadas.

## Migración del modelo de estados

- La evolución empieza con columnas aditivas; la primera migración no reescribe historiales ni elimina `review_status`.
- El nuevo `status` queda nullable durante la compatibilidad. Los históricos solo se convierten después de un preflight de solo lectura sobre una copia reciente y una lista explícita de ambiguos.
- Filtrado debe conservarse como evidencia y convertirse a Revisado uno a uno; Papelera, Archivo, cliente, No contactar, asignaciones, motivos y fechas son datos independientes que no se infieren ni se limpian en el primer deploy.
- Ningún backfill ni despliegue de migración de estados queda autorizado en producción por el pedido de implementación local. Consultar el plan 55 antes de preparar una ejecución.

## Estados de negocio y gestiones — definición aprobada

- Entre etapas abiertas de una gestión se permite cualquier cambio, incluso retroceder. Solo administradores pueden reabrir una gestión cerrada; eligen una etapa abierta y el cierre anterior permanece en el historial.
- Los catálogos de etapas y motivos son fijos en la aplicación por ahora. Los motivos de cierre se separan por vertical y resultado; `Otro` siempre requiere nota.
- Una propuesta comercial de Editor cerrada ganada pregunta si corresponde marcar el negocio como Cliente. La colaboración editorial no lo activa automáticamente.
- El acompañamiento de ficha es una gestión separada: Pendiente de iniciar → Contactado (opcional) → Trabajando en la ficha → Cerrada completada / Cerrada no completada. La completada no exige motivo; la no completada sí.
- Una fecha de recontacto acordada en una gestión crea una tarea/recordatorio visible para su responsable. `Recontactar` en el negocio con fecha crea además la tarea «Volver a contactar» (decisión 7A, 20/10/2026; ver «UX de octubre de 2026»). Sin fecha no se crea tarea.
- Al derivar a Leandro, la gestión conserva su etapa previa; Leandro puede avanzar mientras esté derivada. Si un administrador desactiva la derivación, la gestión vuelve a la etapa previa y el negocio se reasigna al responsable original u otro elegido por el administrador.
- Solo administradores desarchivan. Se restaura Revisado si existe evidencia histórica de revisión; en caso contrario, Nuevo.
- Si se cierra una gestión con `Pidió no ser contactado`, se activa No contactar y se archiva el negocio; se pregunta si cerrar también las otras gestiones abiertas.
- Los motivos específicos acordados por vertical y resultado, así como el flujo completo, están en [spec 53](crm-roadmap/53-business-and-management-state-model.md).
- El negocio marcado Cliente de la réplica local permanece como Cliente y se mapea a Revisado; no se infiere una gestión desde los journals.

## Comunicación — producto aprobado

- Comunicación es saliente y permite registrar manualmente respuestas. Email se envía por Brevo; WhatsApp prepara y abre el canal externo; llamadas, redes y Otros se registran manualmente. **Revisión del 22/10/2026 (propietario):** se suma el registro automático de entrantes según la spec 83 (`docs/crm-roadmap/83-registro-automatico-canales.md`), todavía no implementada.
- **Registro automático (22/10/2026, propietario).** Email entrante por un Cloudflare Email Worker en el catch-all de `hospeda.com.ar`, que siempre reenvía primero a la casilla del propietario y después avisa al CRM. Las respuestas desde el CRM salen por el relay SMTP de Brevo para conservar el hilo (la API no acepta `In-Reply-To`/`References`; probado el 22/10). WhatsApp e Instagram se registran con un user script de Tampermonkey que solo lee y nunca envía; un número de WhatsApp Business compartido, con código CRM (`H<id>`) en el nombre del contacto. Recibir un mensaje se registra solo; clasificarlo como respuesta lo decide una persona.
- **Spec 83, decisiones abiertas resueltas (22/10/2026, propietario).** Cliente SMTP `nodemailer`. Con No contactar activo se permite solo responder, desde "Responder", a un mensaje que el negocio inició, sin levantar la restricción ni habilitar otros envíos. Mensajes entrantes con retención indefinida. Registro desde el navegador con un user script de Tampermonkey (Chrome, Edge y Firefox), servido y actualizado desde el CRM, con versión mínima controlada por el CRM; reemplaza la extensión descomprimida elegida antes. El Worker pasa al CRM solo el correo dirigido a casillas de usuarios y a la dirección de respuesta general.
- **WhatsApp Coexistence / Cloud API:** queda como opción futura, no planificada. Su PRD se eliminó para no confundir.
- Se permiten contactos generales con propósito y contactos dentro de gestiones abiertas. Nuevo solo admite verificación; Archivado y No contactar bloquean salidas; Papelera bloquea todo hasta restauración administrativa.
- Toda respuesta entrante requiere contexto. “Pidió no contactar” bloquea el negocio completo; solo admin levanta el bloqueo. Quién puede registrarlo está en D1 («UX de octubre de 2026»). Confirmaciones y correcciones quedan auditadas.
- Las etapas y motivos de gestión son catálogos fijos. Admin administra modelos compartidos; se conservan sus versiones y se pueden restaurar.
- Se retiraron las secuencias asistidas. La limpieza de registros de prueba se limitó a los artefactos identificables al aplicar la migración 022 en la réplica local; no autoriza escrituras en producción.
- El flujo acordado está en [spec 56 — Comunicación](crm-roadmap/56-communication-product-spec.md).

## Modelo de estados de negocio y gestiones — qué está implementado

Definición de producto en la [spec 53](crm-roadmap/53-business-and-management-state-model.md) (el documento original del propietario decía «no se ha revisado ni implementado todavía»; ya no es así). Está mergeado en `staging` (PRs #99–#103) y no desplegado a producción:

- El ciclo del negocio está separado de las etapas de sus gestiones; un negocio puede tener varias gestiones abiertas.
- Estados del negocio: Nuevo, Revisado, En gestión, Sin tarea agendada (antes «Sin seguimiento programado»; solo cambió la etiqueta), Recontactar y Archivado. Recontactar admite una fecha opcional; con fecha crea la tarea «Volver a contactar» (7A). La fecha de espera de una gestión pertenece a la gestión.
- Cliente, No contactar, Derivado a Leandro y Eliminado (Papelera) son condiciones independientes del estado general. La Papelera solo la ven administradores y no permite operar hasta restaurar. Derivar cambia la gestión a Derivado a Leandro y asigna el negocio a Leandro sin cambiar el estado general; cualquiera puede derivar y solo admin desactiva (ver definición aprobada más arriba).
- Cada tipo de gestión tiene su catálogo fijo de etapas. Cerrar exige motivo (por vertical y resultado; «Otro» requiere nota). Entre etapas abiertas se permite cualquier cambio; solo un admin reabre una gestión cerrada (reglas en `d173889` y #168). La matriz de transiciones que faltaba definir quedó resuelta así.
- Los negocios históricamente Filtrados deben conservarse como Revisados sin borrar el dato ni su historial; está implementado en el código y las migraciones, pero la conversión sobre datos productivos no se ejecutó (ver «Migración del modelo de estados»).

Sigue sin hacerse: el despliegue a producción, el backfill productivo con su preflight, y la revisión visual completa. No inferir ninguno de ellos del merge a `staging`.

## Datos reales, fusiones y multivertical

- Compartir domicilio, teléfono municipal, propietario o sitio central no confirma identidad entre registros.
- Revisar posibles fusiones y verticales adicionales sobre negocios existentes antes de ejecutar cambios. No fusionar/reclasificar/reasignar por iniciativa de una auditoría estética.
- La revisión productiva multivertical depende de recuperar acceso/evidencia; fue pospuesta, no cancelada.
- La limpieza masiva de octubre fue excepcional, con autorización específica y respaldo/ensayo. No generalizar esa autorización a registros futuros ni automatizarla en migraciones.
- Respaldo y procedimiento de recuperación son independientes del deploy. Nunca restaurar un dump antiguo completo encima de producción para recuperar pocos campos.

## Estados y Comunicación — producto aprobado

- El estado del negocio y la etapa de cada gestión son independientes; un negocio puede tener varias gestiones abiertas. Cliente, No contactar, Eliminado y Derivado a Leandro son marcas separadas del estado general según la spec 53.
- Las gestiones usan catálogos fijos por tipo. Los cierres exigen motivo; la derivación a Leandro conserva historial y solo admin puede desactivarla. La migración debe preservar los negocios Filtrados como Revisados y no restaurar elementos de Papelera.
- Comunicación prepara contactos salientes y registra respuestas manualmente. Canales: Email por Brevo, WhatsApp asistido, llamadas, redes y Otros con aclaración. Ver la revisión del 22/10/2026 más arriba.
- Las salidas respetan contexto, permisos y bloqueos; respuestas entrantes se pueden registrar sin habilitar envíos. No contactar bloquea el negocio completo y solo admin levanta el bloqueo.
- Se retiran las secuencias asistidas. El usuario autorizó limpiar sus registros de prueba con una migración que limita la eliminación a artefactos atribuibles y se detiene si detecta referencias independientes.
- Especificaciones aprobadas: [estados](crm-roadmap/53-business-and-management-state-model.md) y [Comunicación](crm-roadmap/56-communication-product-spec.md).
- La autorización cubre integrar y probar el código. No implica ejecutar migraciones ni escribir en bases de datos productivas.

## Desarrollo y continuidad

- Feature/fix/docs branch, PR, CI verde y merge. Corregir fallos antes de integrar; avanzar sin confirmaciones redundantes dentro del trabajo autorizado.
- Estado comprobado del código, resultado de CI, deploy observado y confirmación del operador son evidencias diferentes; documentarlas como tales.
- `AGENTS.md` es la instrucción común; `CLAUDE.md` importa esa instrucción. Documentos de estado/decisiones/pendientes compartidos y versionados son la memoria entre herramientas.
- Registrar solamente contexto de este CRM. No copiar memorias personales del usuario ni instrucciones del portal turístico a este proyecto.

## IA en el CRM — definición funcional para las specs

- El propietario seleccionó 19 ideas para seguir definiendo y retiró las demás del inventario. El [documento 60](crm-roadmap/60-ideas-uso-ia.md) conserva esa selección.
- Se autorizó preparar una épica, una spec de base común de IA y una spec hija por idea, además de publicar la documentación para revisión. Esta autorización no aprueba implementación.
- La experiencia combinará chat general y acciones contextuales. El chat explicará cómo usar el CRM y responderá preguntas sobre el negocio que el usuario esté viendo; no buscará otros negocios.
- Todo usuario autenticado podrá usar IA, sujeto a los permisos que ya exige cada función del CRM. En el contexto de un negocio se permite enviar su ficha e historial completos si el usuario puede leerlos.
- Los prompts y respuestas de interacciones vinculadas a un negocio se guardarán en su journal. En operaciones sobre varios negocios, cada journal recibirá un prompt sin referencias a otros negocios y solo el fragmento de su negocio; el prompt original y el informe completo quedan en pantalla para quien lo generó. Las consultas generales sin negocio asociado no se guardarán en un journal de negocio.
- El informe de cartera tendrá período inicial de últimos 30 días y desglose por responsable. Sus métricas iniciales serán negocios por estado actual; gestiones por etapa/resultados; contactos y respuestas registrados en el período; tareas abiertas/vencidas actuales y tareas completadas en el período. El resumen de cambios usa fecha elegida y no guarda marca de revisión; dictado queda fuera de la primera etapa.
- La spec se mantiene agnóstica a proveedor/modelo; habrá que elegirlos antes de implementar la conexión real. Antes de enviar datos reales, verificar condiciones de privacidad, retención, entrenamiento, región y contrato.
- Configurar límites antes de habilitar el servicio, informar uso y errores y bloquear solicitudes al alcanzar el límite. Dictado queda fuera de la primera etapa.
- Estas decisiones completan la definición funcional documental; no autorizan todavía la implementación ni el acceso/escritura a datos productivos.

## Spec 83, decisiones tras F3 (23/10/2026, propietario)

- **WhatsApp abierto y el user script.** Un mensaje enviado que se registra con el script completa el intento `whatsapp_opened` más antiguo del mismo vendedor (o de cualquiera si es admin), del mismo negocio y al teléfono del chat, preparado entre 24 h antes y 10 min después del envío, con los mismos efectos que «Sí, lo envié». La evidencia del envío es el mensaje visto en el chat más la confirmación explícita en la vista previa, no la apertura del canal. Un `manual_sent` sin id de WhatsApp en esa ventana solo se vincula. La vista previa avisa antes de confirmar.
- **Email con resultado incierto.** Primero lo resuelve el webhook de Brevo si llega un evento. Si no, un administrador lo marca como enviado (`accepted`, entrega no confirmada) o no enviado (`failed`), con un motivo obligatorio de lo que revisó, y queda en el journal. Aplica a `unknown` y a `submitting` sin cambios por más de 15 minutos. Nunca se reenvía automáticamente.
- **Metadata del historial guardada como string.** Se repara con la migración 040, idempotente y limitada a `account_updated` y `business_assignment_rebalanced`. Se aplica en el deploy.

## Ficha del negocio: estructura (23/10/2026, propietario)

- La ficha `/accounts/:accountId` tiene un encabezado compacto (nombre y estado, datos con responsable, persona principal y canales, último contacto), luego Próximo paso como única tarjeta destacada, y cuatro solapas por tarea: «Historial» (por defecto), «Tareas» (oculta en solo lectura), «Comunicación» y «Gestiones · Personas · Datos».
- Los valores viejos de `?section=` siguen funcionando: `que-paso`/`history` → Historial; `work` → Tareas (Historial en solo lectura); `communication` → Comunicación; `gestiones`, `opportunities`, `personas`, `contacts`, `datos`, `documents`, `summary` → la cuarta solapa.
- La explicación de cada estado del negocio queda en la ayuda «?» junto al badge; la tarjeta de estado completa ya no se muestra en la ficha.
- Pendiente de revisar con el propietario: si conviene una variante de dos columnas en escritorio.

## Rediseño visual del CRM (24/10/2026, propietario)

- Identidad de colores vivos (referencia FlowTask): primario azul `#2563EB` sobre fondo gris azulado `#EEF2F8`, tarjetas blancas, ocho tonos (azul, celeste, verde, naranja, rojo, violeta, rosa, pizarra) en versión sólida, suave y de texto. Tipografía única Plus Jakarta Sans.
- Estados del negocio: Nuevo pizarra, Revisado celeste, En gestión azul, Sin tarea agendada naranja, Recontactar violeta, Archivado pizarra. Etapas: abiertas azul, ganadas verde, perdidas rojo. `src/helpers/tones.ts` es la fuente única.
- Botones en cuatro niveles: primario sólido, secundario neutro con borde, texto y destructivo rojo suave.
- La v1 del rediseño es solo visual/UX sobre datos y endpoints existentes. Se entrega por fases a `staging`, cada una con un mockup aprobado antes. Orden: sistema de diseño, shell (sidebar, breadcrumbs, nav inferior en el celular), ficha, listas, Hoy, kanban, drawers de alta y edición.
- Se pueden renombrar etiquetas si el propietario las aprueba en el mockup; la Ayuda, la guía y los e2e se actualizan en el mismo PR.
- Quedan para después de la v1, con análisis propio: contadores en la sidebar, KPIs con agregados nuevos, Bandeja unificada de conversaciones, drag & drop (kanban y columnas) y destacados por usuario.


## Rediseño visual v1, Fase 7: crear y editar en paneles — 25/10/2026

- Los formularios largos de alta y edición usan `DialogContent side` (panel derecho; pantalla completa en el celular). Las confirmaciones cortas siguen centradas para distinguir completar un formulario de confirmar una acción.
- El editor amplio de gestión (`_index.tsx`, 1060 px) queda como ventana grande: no entra en un panel de 560 px.

## Rediseño visual v1, Fase 4: tablero de Gestiones — 25/10/2026

- El color de cada columna sale del orden de la etapa abierta dentro de su tipo de gestión (paleta cíclica), ganada verde y perdida roja; no se cargan colores por etapa.
- El tipo de gestión del tablero lo define el filtro rápido (un único valor); el tablero no tiene selector propio. Sin un único tipo, la vista por etapas pide elegir uno; «Vista simple» sigue mostrando todos los tipos.
- En el celular el tablero es un acordeón por etapa en lugar de columnas deslizables.
- La vista previa guarda solo el id de la gestión y se deriva de la lista actual.

## Registro automático desde el user script — 26/10/2026 (propietario)

Spec 85 (`docs/crm-roadmap/85-userscript-auto-register.md`) aprobada.
- Registra solo los mensajes nuevos de chats con un único negocio emparejado, que no esté en Nuevo ni tenga No contactar. **No exige gestión abierta**, lo que reemplaza la condición «y están en gestión» del 25/10/2026.
- Interruptor global apagado por defecto (lo activa un admin) y uno por vendedor, encendido por defecto. **Revisión del propietario (28/10/2026):** el interruptor global pasa a estar **encendido de fábrica**. Sin valor guardado cuenta como activado; si un admin lo apagó, se respeta. No hay migración que lo pise.
- Solo mensajes posteriores a la activación y de las últimas 24 horas.
- Cada registro automático guarda sus efectos y se puede anular con motivo. Pueden anularlo el vendedor que lo generó o un admin, sin límite de tiempo. Anular deshace los efectos que no cambiaron después, y el automático no vuelve a registrar ese mensaje.

## Modelos desde WhatsApp y registro por texto — 25/10/2026 (propietario)

- Pegar un modelo desde el user script deja el intento en «WhatsApp abierto», igual que «Contactar»; el envío se registra recién con el mensaje enviado. El script nunca envía.
- Pegar reemplaza el texto de la caja: el modelo que pegó el script sin preguntar, cualquier otro texto solo con confirmación. Todo reemplazo cierra como no enviado el intento anterior.
- El popover de los modelos muestra la plantilla cruda (variables sin completar), para no crear borradores al mirar.
- Registrar un enviado completa un intento abierto solo si el texto se parece al preparado (al menos la mitad de las palabras en común). Un mensaje escrito a mano se registra suelto y no se atribuye al modelo. Rige también para «Contactar».

## Instagram Direct por la API oficial de Meta — 26/10/2026 (propietario)

Detalle en la [spec 88](crm-roadmap/88-instagram-direct-webhooks.md). Reemplaza el user script de Instagram que preveía la spec 83.
- Los vendedores escriben desde la cuenta oficial de Hospeda. El CRM recibe por webhook los mensajes de los clientes y las respuestas de Hospeda, y los asocia por `perfil_instagram`.
- Probado el 26/10/2026: no hace falta la revisión de Meta, pero la app tiene que estar publicada.
- **D1:** el token de la cuenta se guarda cifrado en la base y se renueva solo todos los días.
- **D2:** las respuestas de Hospeda sin negocio asociado quedan en «Sin asociar».
- **D3:** los mensajes de clientes asociados quedan «Por revisar», como el email. Nada se registra ni se clasifica solo.
- Sin envío por la API en esta fase.

## Reglas comerciales: preguntas abiertas resueltas — 26/10/2026 (propietario)

Detalle en la [spec 87](crm-roadmap/87-commercial-rules-decisions.md).
1. **Ganar y convertir en Cliente exige un mínimo de acuerdo:** «Qué se acordó» y «Persona que aceptó». Los cierres ganados que no convierten en Cliente siguen sin exigirlo. No se pide evidencia documental ni una respuesta previa.
2. **Una respuesta del cliente propone, no decide:** el diálogo lista las tareas pendientes de la gestión y el vendedor tilda las que da por resueltas. Nada se completa solo.
3. **Mensajes por delegación:** el asignado de una tarea pendiente puede preparar y enviar mensajes desde esa tarea, a ese negocio y con los mismos controles, con la constancia «por delegación de». No puede cambiar etapas ni escribir fuera de la tarea.
4. **El CRM no registra pagos:** los pagos viven en su sistema de origen. Ninguna etapa, marca ni entrega acredita pago. Si hiciera falta verlos en la ficha, la vía es una integración de solo lectura, con análisis propio.

## User script de WhatsApp: negocio no visible — 26/10/2026 (propietario)

- Si el teléfono o el código de un chat coincide con un negocio que el vendedor no puede leer (archivado y de otro responsable), el script no muestra ningún dato de ese negocio. Tampoco dice «Sin CRM» ni «Sin asociar».
- **En la lista de chats:** el chat queda sin insignia (`kind: 'hidden'`).
- **En el panel:** aparece «Este número está en un negocio que no podés ver. Consultá a un administrador antes de escribirle.» (`hiddenMatches` en `context`).
- **Tradeoff aceptado:** un vendedor puede saber que el número existe en el CRM. Se prefiere eso al riesgo de tratarlo como un contacto nuevo y escribirle a un negocio con No contactar.

## User script de WhatsApp: revisión y próximos pasos — 25/10/2026 (propietario)

- **Teléfono de chats `@lid`:** primero el código y el teléfono visibles en el DOM; solo si no hay ninguno, el teléfono del estado interno de WhatsApp (fiber de React vía `unsafeWindow`). Si no se encuentra, el chat queda sin asociar: nunca se adivina.
- **Instalación desde el CRM:** el script se instala con el botón de `/userscript` y se actualiza desde el mismo origen. El script corre también en el CRM, donde solo deja su versión en `<html>` para que la página lo detecte; no hace nada más ahí.
- **Botón en la barra de WhatsApp:** se dibuja en una capa propia, superpuesta a la barra izquierda, sin insertar nodos en el árbol de React de WhatsApp. El panel sigue arriba a la derecha.
- **Token y ajustes globales:** el token se pega en el panel («Ajustes»), no en el menú de Tampermonkey, y funciona sin un chat abierto.
- **Versión mínima 1.3.0** (subida el 27/10/2026 con el material de venta, decisión del propietario: un script 1.2.x no mostraba los avisos de material no disponible; desde el deploy, un 1.2.x recibe 426 y debe actualizar) y aviso proactivo de versión nueva (al cargar, cada 30 minutos y al volver a la pestaña). Cada token guarda la última versión reportada, aunque el CRM la haya rechazado.
- **Aprobado para las próximas specs:** registro automático también de los enviados, solo con un único negocio emparejado y gestión abierta. Esto reemplaza, para esos chats, la regla de spec 83 de que un envío por el script necesita confirmación en la vista previa. Condición: cada registro automático se marca como tal y se puede anular con motivo, deshaciendo sus efectos (por ejemplo, reabrir el `whatsapp_opened` que completó). Los templates desde WhatsApp se pegan en la caja sin enviarse: el script sigue sin enviar mensajes. Las insignias del CRM son propias; no se tocan las etiquetas de WhatsApp Business.

## Gestiones y Hoy: tipo de gestión, vencidas abiertas y mes completo — 25/10/2026

- `managementType` es campo del filtro avanzado de Gestiones (igualdad por categoría); en Negocios se rechaza porque un negocio puede tener gestiones de varios tipos.
- «Vencidas» y «Hoy» del filtro rápido «Próximo paso» implican gestiones abiertas, igual que los tiles: la clasificación se deriva del filtro en cada consulta y nunca reemplaza una elegida.
- El mini calendario de Hoy consulta `mode=month` (solo tareas pendientes, campos mínimos, la grilla visible de hasta 42 días, mismo alcance de responsable, localidad y rubro que la lista).

## Rediseño visual v1, Fase 5: Hoy — 25/10/2026

- Hoy usa los datos que ya carga (`getWork` modo día y `getInboundReview`) para los indicadores. El mini calendario pasó luego a `mode=month` (ver la decisión siguiente en el tiempo).
- Un indicador cuya sección no se muestra queda deshabilitado; un conteo desconocido se muestra «–», nunca 0.
- Los filtros de trabajo quedan siempre visibles y la ayuda de Hoy vive en el «?» del encabezado.

## Rediseño visual v1, Fase 3b: tabla de Gestiones — 25/10/2026

- Los filtros rápidos son un componente compartido (`ListQuickFilters`); cada filtro de fecha declara qué operadores le pertenecen (`on`/`between`/`empty` por defecto; «Próximo paso» suma `before` para «Vencidas»), así no pisa reglas del editor en otras listas.
- La tabla es la vista inicial de Gestiones en todos los anchos.
- Sin filtro rápido «Tipo de gestión» hasta que el servidor admita `managementType` como campo del filtro avanzado (cambio de contrato, fuera de la v1 visual).

## Rediseño visual v1, Fase 3a: lista de Negocios — 25/10/2026

- Tocar una fila abre una vista previa de solo lectura (aprobado por el propietario); el nombre sigue llevando a la ficha. La vista previa usa `getCommercialDetail` con la misma clave de consulta que las acciones de fila. «Contactar» sigue las reglas de la fila (`canActOnBusiness`) y «Editar» la regla canónica `canModifyBusiness`.
- Los filtros rápidos solo son dueños de un grupo: para campos de catálogo, el único grupo formado solo por reglas «es» sobre ese campo; para Último contacto, el único grupo con una regla `on`/`between`/`empty`. Si hay más de un candidato o reglas ajenas sobre el campo, el filtro rápido queda de solo lectura. Nunca modifica otros grupos ni exclusiones.
- Las fechas SQL `date` llegan como medianoche UTC: se comparan con `calendarDay`, no con `localDay`.
- Se quita el botón «Abrir» (ojo) de filas y tarjetas: el nombre y «Abrir ficha» lo cubren.

## Rediseño visual v1, Fase 2c — 24/10/2026

- En la ficha completa, las acciones rápidas preseleccionan email o WhatsApp. El composer compartido usa presentación flotante solo desde esa ficha y en viewport de 768 px o más; el resto conserva el diálogo actual. El panel puede minimizarse manteniendo el borrador. Escape y el cierre siguen las mismas reglas que los diálogos: respetan pickers, diálogos hijos, operaciones en curso, pasos de resultado y la guarda de cambios sin guardar. Cerrar el composer flotante termina el flujo de contacto en escritorio; el composer modal no flotante conserva el comportamiento previo del caller (desde ficha, vuelve a «Contactar»). En teléfonos se conserva el diálogo.
- En Documentos, «Agregar documento» revela el formulario de vinculación sin alterar sus avisos ni permisos. Tras vincular, el formulario se pliega, la confirmación queda visible fuera del formulario y el foco vuelve al botón. Crear un documento propio sigue en «Agregar documento o recurso».
# Vistas fijadas por usuario

Cada usuario configura por separado las vistas fijadas de Negocios y Gestiones. Las vistas ocultas por administración siguen ocultas; por defecto todas las disponibles están fijadas y «Todos» siempre queda fijada. El orden se cambia únicamente arrastrando con `@dnd-kit`. La preferencia vive en `appSettings` bajo `view_pins:<userId>`.
# Bandeja de conversaciones

- Una conversación se identifica por negocio (`account_id`), gestión (`lead_id`, NULL para General) y canal.
- «A revisar» cuenta solo inbound con `pending_review` y `is_automatic=false`; no existe estado leído/no leído. `unmatched` queda en administración. `dismissed` se conserva visible en el hilo como descartado, pero no suma pendientes ni determina actividad reciente.
- **Visibilidad (propietario, 26/10/2026): una sola regla para listas, búsqueda e hilos**, la de `reviewGET` (Hoy, «Respuestas nuevas») y la pestaña «Comunicación» del negocio. Admin ve todo. Un vendedor ve un mensaje cuando el **negocio** está asignado a él **o** la **gestión** está asignada a él: el responsable del negocio ve también lo que entra y sale por gestiones de otros vendedores en su negocio; el responsable de una gestión en un negocio ajeno ve solo esa gestión (no General ni otras gestiones). Negocio borrado: excluido para todos. Gestión en la papelera: excluida de listas, búsqueda y contadores para todos, como en Hoy; el admin puede abrir su hilo por enlace directo. Negocio archivado: como `assertAccountViewable`, solo el admin o el responsable del negocio, así las listas y la búsqueda nunca muestran algo que el hilo después rechace con 403. `scope=all` solo amplía para admin; para un vendedor equivale a `scope=mine`. Implementado una vez en `visibleRow()` de `src/helpers/inboxQueries.ts`.
- Errores: entrada inválida (Zod, cursor, rango de fechas) → 400 antes de consultar datos; negocio o gestión inexistente (o gestión de otro negocio) → 404 con mensaje en castellano; sin acceso, archivado ajeno, borrado → 403.
- Los cursores guardan el instante con microsegundos y se comparan como `texto::timestamptz`: postgres.js serializa un parámetro tipado `timestamptz` con `new Date()` y perdería los microsegundos.
- La búsqueda incluye `crm_messages.subject/body/summary` y `crm_inbound_messages.subject/text_body`, usando `normalizeSearchSql()` (acentos insensibles y ñ distinta de n). El término es literal: `%`, `_` y `\` se escapan (`ESCAPE '\'`), y los índices trigram se siguen usando.
- La migración 043 (`043_inbox_indexes.sql`; era 042 antes de integrar la 042 de registro automático) agrega solo índices trigram (sin índices de orden temporal: ninguna consulta los usaba para ordenar, y con datos sintéticos el planner recorría el índice temporal parcial en lugar de los trigram, con una búsqueda unas 10 veces más lenta). Son índices transaccionales: las escrituras en cada tabla esperan durante la construcción de su índice.
- Pantalla (B2): las acciones sobre un mensaje recibido («Responder», «Registrar respuesta», descartar) son un único componente, `InboundMessageActions`, y el registro usa `ResponseRecordDialog`; la pestaña «Comunicación» y la Bandeja usan los mismos, con las mismas mutaciones y la misma invalidación (`communication`, que incluye Hoy, e `inbox`). Las acciones de la Bandeja se arman con las filas del hilo (`inbox_thread` trae asunto, automático, mensaje vinculado, disponibilidad de respuesta y registro automático activo), así un mensaje fuera de las 200 filas de `communication` conserva sus acciones; `communication` solo alimenta el diálogo de respuesta. «Nuevo mensaje» abre el «Contactar» de siempre (`BusinessContactDialog`) con la gestión de la conversación preseleccionada.
- **Registros anulados (integración de la spec 85, 26/10/2026):** `voided` (mensaje o recibido) queda fuera de listas, contadores, última actividad y búsqueda, en ambas direcciones, igual que `cancelled`. En el hilo se oculta por defecto, como en «Comunicación»; un admin lo ve con «Anulados» (`includeVoided=1`, ignorado para vendedores), atenuado como un descartado y con la etiqueta «Registro anulado», sin acciones. «Automático» y «Anular registro» siguen la regla de la ficha: registro activo, contexto con permiso de escritura y el usuario que registró o un admin. El diálogo de anulación es un componente compartido (`AutoRegistrationVoid`).
- Pantalla (B2): el intento de respuesta a un email (id e «incierto») vive en un almacén por `QueryClient`, no en el componente: cambiar de conversación no habilita un segundo envío. «Responder» sigue bloqueado tras un resultado incierto hasta que el mensaje de respuesta (su id es el del intento) tiene un estado final; un reintento tras un fallo de red reusa el mismo id.
- Pantalla (B2): listas de negocios e hilo son consultas infinitas (`useInfiniteQuery`) con la clave de todos sus filtros; una invalidación recarga todas las páginas cargadas. En teléfono, el panel visible sale de la URL (sin negocio → lista; negocio sin conversación → conversaciones; selección completa → detalle). El nombre del negocio llega con `inbox_threads`. El mínimo de búsqueda cuenta caracteres visibles (grafemas sin espacios, tras el mismo `trim` que Zod) en cliente y servidor.
- Pantalla (B2): el resaltado de la búsqueda ubica la coincidencia con el mismo normalizador que el servidor (`normalizeSearchText`, acentos no, ñ sí) mapeado al texto original (`findSearchMatch`). El contador dice «N resultados cargados» mientras haya cursor, porque la API no devuelve un total. En la URL, `channel` es el canal de la conversación elegida; el filtro «Canal» de la lista de negocios es estado propio de la pantalla.

## Actualización en vivo y ayuda contextual — 26/10/2026

- La actualización en vivo está siempre activa y su control es solo informativo: verde activa, celeste mientras se recargan datos, rojo «Sin conexión» o «Con problemas». Se quitaron el interruptor y «Actualizar datos ahora»; una preferencia `hospeda-live-mode=off` guardada se ignora y se borra.
- La ayuda contextual es un «?» (`HelpLink`) junto al título de cada página y de las secciones que lo necesitan, y abre el artículo de la guía (`/guide#<id>`). No hay botón de ayuda en la barra superior ni popovers por página.
- Las tablas de Gestiones y Negocios comparten encabezado, íconos de orden, checkbox y estilo de la columna de selección. Las acciones de fila son íconos siempre visibles; en Negocios solo «Archivar» (admin) queda en «…».

## Comunicación en la ficha del negocio (spec 90) — 27/10/2026

- «Comunicación» del negocio es una sola conversación cronológica, con «Requiere acción» arriba y «Borradores» aparte. Las acciones de «Por revisar» están solo en «Requiere acción».
- Las restricciones técnicas por canal se editan solo en «Preferencias y restricciones de contacto» (columna izquierda); la pestaña muestra un aviso. La vista de gestión conserva el editor en su pestaña.
- Ficha apilada (contenedor ≤900 px): la columna del negocio va primero como tarjeta compacta, con «Personas» y «Datos del negocio» plegados al abrir la ficha; después, próximo paso y solapas. Reemplaza la decisión del 24/10/2026 (próximo paso y solapas primero). El plegado se decide al montar y no pisa lo que la persona abrió o cerró.
- Instagram se nombra igual en todas partes; una red social registrada a mano que no es Instagram es «Red social».

## Segunda pasada de «Comunicación» (spec 91) — 27/10/2026

- Las acciones de «Por revisar» viven solo en la burbuja; «Requiere acción» es un resumen que lleva al ítem. «¿Lo enviaste?» se muestra en las dos partes y comparte el bloqueo de doble envío (reemplazado por la spec 92: los envíos sin confirmar viven solo en «Requiere acción»).
- Las acciones secundarias de cada ítem van en «⋯»; lo pendiente (confirmar envío, «¿Cómo salió?», responder un email) queda visible.
- «Nuevo desde tu última visita» se guarda por usuario y negocio en `crm_communication_reads`: no es contacto ni actividad, no va al journal ni al historial, nunca retrocede y no acepta fechas futuras. Se marca con la hora del ítem más nuevo cargado, solo desde la vista del negocio.
- «Preparar respuesta» (nombre distinto del «Responder» por SMTP) solo prepara email o WhatsApp; con No contactar queda deshabilitado y con restricción activa (también `all`) o remitente desconocido abre el composer normal con el motivo. Nunca preselecciona un destinatario distinto del remitente: el canal propio del negocio solo se preselecciona cuando nadie más puede recibir por ese canal y, en WhatsApp, cuando coincide con `telefono` (y con `whatsapp` si está cargado).
- Un ítem registrado después de la visita pero con fecha anterior nunca se marca como nuevo: la comparación usa la fecha del ítem.

## Variables de entorno en desarrollo y pruebas — 27/10/2026 (propietario)

- `npm run dev` carga el `.env` de la raíz (ignorado por Git) en la API con `--env-file-if-exists=.env`: **todas** sus variables, sin lista previa, así que agregar una variable nueva no requiere cambios de código. Un `.env` ausente no falla. Lo exportado en la shell gana sobre el archivo (Node no pisa variables ya presentes, tampoco las vacías).
- `npm run local` incluye todas las variables del `.env` y encima aplica solo sus valores propios: `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `PORT`, `PUBLIC_APP_URL`, `NODE_ENV`, `CRM_DEV_*` y `BREVO_API_KEY` vacía (nunca se envían emails reales desde una base de desarrollo). Precedencia: valores propios de `npm run local` > `.env` > shell base.
- Los scripts `test:*` y `db:seed:test` cargan `.env.test` (ignorado por Git, plantilla `.env.test.example`) con `--env-file-if-exists=.env.test` y **nunca** `.env`. CI no tiene `.env.test` y exporta su entorno, así que no cambia.
- Producción (`npm start`, Docker, Coolify) no lee ningún archivo `.env`: las variables se configuran en Coolify.
- «Conversación» es una ventana de chat (pedido del propietario tras probar): un marco con encabezado y pie fijos y un cuerpo con scroll propio. Todo el desplazamiento (abrir en el último, «Ir al último», «Ver anteriores», ir a un ítem de «Requiere acción») ocurre en el cuerpo; la página no salta. Alto: crece con el contenido hasta `clamp(420px, 100dvh − 90px, 900px)` en escritorio y `max(360px, min(70dvh, 100dvh − 150px))` en móvil, solo CSS.
- La pestaña abierta del negocio va en `?tab=` (spec 91 §13): se cambia con `replace` (Atrás sale del negocio, no recorre pestañas), `?section=` queda como entrada heredada y valores desconocidos u ocultos abren Resumen. El fondo del cuerpo de la conversación es un token propio (`--chat-wallpaper`, menta suave `#E3EFE6` / `#0F1D1B` en oscuro, solo color, sin patrón ni recursos de terceros).
- Cada ítem lleva el color de su plataforma (tokens `--platform-*`): el lado dice enviado o recibido y el color la plataforma. Recibido: burbuja blanca con borde izquierdo de 3px; enviado: tinte del color con borde derecho de 3px (reemplaza el azul de marca); llamadas y respuestas sin mensaje: caja compacta centrada con tinte de su canal. Los separadores de día son píldoras.
- Cada ítem de la conversación son dos líneas: encabezado compacto (hora · canal · quién · marcas y estado · acciones chicas · ⋯) y la burbuja. No quedan filas de marcas o estado debajo de la burbuja.
- Cada ítem dice su lado antes del remitente: «Nosotros» (enviado, llamada) o «Negocio» (recibido, respuesta registrada sin mensaje). «Cómo leer el chat», junto al título «Conversación», es la leyenda (lado, fondo, color por plataforma, borde punteado, caja centrada). La burbuja punteada (canal abierto, envío sin confirmar) explica al pasar o enfocar que no sabemos si se envió; el borde punteado es de 2px y usa el color de la plataforma.
- Los avisos (toasts) van siempre por encima de todo, diálogos apilados incluidos (pedido del propietario): la escala de capas vive en `src/helpers/layers.ts` (`LAYERS`), los diálogos se apilan desde 410 y se limitan por debajo del aviso (`DIALOG_LAYER_MAX`), y el aviso usa `LAYERS.toast` en línea. Reemplaza la regla anterior que dejaba los avisos (390) debajo de diálogos y popovers. Con un diálogo abierto el aviso pasa arriba al centro (vuelve abajo a la derecha al cerrarlo) para no tapar el pie del diálogo, donde están las acciones principales; la caja del avisador no toma clics, solo las tarjetas.

## Instagram desde el composer (spec 92) — 27/10/2026 (propietario: D1–D4 opción 1)

- Un intento de Instagram es una fila `channel='social'` con `destination_detail='instagram'` y destinatario `@usuario`; siempre va al usuario del negocio. El estado `instagram_opened` es «abierto, envío no confirmado», igual que `whatsapp_opened`.
- El eco de Meta confirma el mismo intento (sin fila nueva) con la regla de similitud del userscript (Dice ≥ 0,5), ventana de 24 h antes y 10 min después, el más nuevo gana. Espera de 15 minutos antes de preguntar «¿Lo enviaste?».
- Cuando el eco llega antes del intento, el eco queda `voided` con `external_id` NULL y el mid pasa al intento: el índice único `(channel, external_id)` no permite que lo conserven los dos (desvío de D3, mismo criterio que la anulación del autoregistro). Un reintento de Meta sigue sin efecto.
- La resolución automática actúa como sistema (`triggered_by='instagram-webhook'`, sin actor): no depende del acceso actual del dueño ni de No contactar, y nunca marca cliente a un negocio con No contactar.
- `ig.me` no funciona en Instagram Web (prueba del propietario, 27/10/2026): en la computadora «Abrir Instagram» abre el perfil `https://www.instagram.com/<usuario>/` y la vendedora toca «Enviar mensaje»; en el celular sigue `ig.me/m/<usuario>`, que abre el chat en la app. El servidor devuelve solo el usuario validado y la elección vive en un único helper del cliente (`instagramTarget`, por puntero grueso).
- Revisión de la 92: la ventana del eco se ancla en el momento de abrir (journal `instagram_opened_unconfirmed`), no en `last_interaction_at`, que «Sí, se envió» mueve; solo los intentos con ese journal pueden recibir un eco, y un registro manual de «Red social» escrito «instagram» se guarda como «Instagram (manual)».
- Envíos sin confirmar fuera de «Conversación» (propietario, 27/10/2026, todos los canales): un WhatsApp o Instagram abierto y sin confirmar (`whatsapp_opened`, `instagram_opened`, también durante la espera de 15 minutos de Instagram) no se muestra en la conversación; vive solo en «Requiere acción», con el texto preparado, «Sí, se envió» / «No se envió» y, en Instagram, «Copiar y abrir de nuevo». Al confirmarse (a mano, por el userscript o por el eco) aparece como enviado en su hora. Un envío «No se envió» (`manual_not_done`, salvo llamadas) solo se ve con «Mostrar anulados». Ninguno de los dos cuenta para «Nuevo desde tu última visita» ni para marcar la visita. Reemplaza «¿Lo enviaste?» en las dos partes con bloqueo compartido (spec 91): ahora hay una sola copia. El email con resultado incierto no cambia: el mensaje sí salió del CRM y sigue en la conversación con borde punteado.
- La Bandeja sigue la misma regla (propietario, 27/10/2026): un envío abierto sin confirmar no aparece en negocios, conversaciones, conteos, última actividad, vista previa, búsqueda ni hilo hasta confirmarse; «No se envió» solo en el hilo de un admin con anulados. El material de un envío sin confirmar se ve y se revoca desde «Requiere acción» (también para quien no puede contestar el envío).

## Email: entrega, aperturas y clicks (spec 93) — 27/10/2026

- **Entregado.** `delivered` de Brevo sigue llevando el email a `delivery_confirmed`; el ítem muestra «Entregado · <fecha hora>» con la primera entrega. Prueba que el servidor del destinatario lo recibió, no que alguien lo leyó.
- **La entrega le gana a un rebote temporal.** Un `soft_bounce` o `deferred` antes de la entrega, o en el mismo segundo, nunca deja el email fallido. Un `hard_bounce`, `blocked`, `invalid_email` o `error` posterior a la entrega sigue ganando (rebote asincrónico). Un `soft_bounce` solo, sin entrega, sigue siendo «Rebote/fallo», como antes.
- **La conciliación corre solo con evidencia nueva.** `reconcileEvents` se ejecuta cuando el webhook guarda un evento terminal nuevo o cuando hay eventos huérfanos del mismo mensaje. Aperturas, clicks, spam, `deferred`, `unsubscribed` y eventos repetidos se guardan y no hacen nada más. Antes cada evento reescribía el resultado de la actividad y volvía a agregar una restricción automática que un admin había levantado.
- **Aperturas y clicks son informativos.** «Abierto», «Click en un enlace» y «Marcado como spam» no cambian el estado, no cuentan como contacto ni respuesta, no completan tareas, no tocan el último contacto y no escriben journal ni historial (D2, confirmada por el propietario el 27/10/2026).
- **Aperturas aproximadas.** Tooltip y leyenda: «Aproximado: algunos clientes de correo abren los emails automáticamente (Apple Mail) y otros bloquean las imágenes.» Las `proxy_open` / `unique_proxy_open` se muestran aparte como «Posible apertura automática» y no suman a «Abierto» (D1, confirmada por el propietario el 27/10/2026).
- **Conteo.** Aperturas = `max(cantidad de opened, min(cantidad de unique_opened, 1))`, porque Brevo puede mandar ambos en la primera apertura. Los enlaces del click se muestran como texto (host y ruta, sin query ni fragmento, hasta 3), nunca como enlace.
- **Spam y baja no restringen.** Spam es un aviso; `unsubscribed` solo se guarda. Agregar una restricción automática por spam es un cambio de política que decide el propietario (D3, confirmada por el propietario el 27/10/2026).
- **Sin migración.** La consulta agregada usa el índice existente `crm_email_events_outbox (outbox_id, occurred_at)`.

## Instagram Web con el user script (spec 94) — 28/10/2026 (propietario: D1, D6 y D7)

- **Un solo script (D1).** Instagram es un módulo del mismo «Hospeda CRM» (`@match https://www.instagram.com/*`, versión 1.4.0), no un segundo script: las vendedoras instalan y actualizan uno solo. `main.ts` elige el módulo por host (`siteFor`). Al actualizar, Tampermonkey pide aprobar instagram.com una vez; sin aprobarlo, WhatsApp sigue funcionando.
- **Aislamiento por código, no por permisos.** Los `@grant` valen para todos los `@match`, así que el aislamiento lo da el código: el módulo de Instagram no lee el token ni otro valor de GM (solo la clave del traspaso, a través de un `HandoffStore` que arma `main.ts`, con borrado compare-and-delete), no hace pedidos, no usa el portapapeles, no corre lógica de WhatsApp y no importa nada fuera de `userscript/src/instagram/`. Lo cubren `instagramIsolation.spec.ts` y un chequeo estático (imports dinámicos, `sendBeacon`, `WebSocket`, `EventSource`, `new Image`, `GM_*`, `unsafeWindow`, storage, portapapeles).
- **Traspaso de un solo uso (D6).** Un `#hospeda` suelto permitiría que cualquier sitio abra `instagram.com/<atacante>/#hospeda` y haga escribir algo en un DM con el atacante. Por eso el CRM genera un nonce de 128 bits y despacha en `document` un evento con un JSON (string, cruza el sandbox de Tampermonkey) `{nonce, usuario, vencimiento de 2 min, texto}`; el script lo guarda y confirma con el atributo `data-hospeda-instagram-ack`. Solo con esa confirmación (300 ms) se abre `#hospeda=<nonce>`; si no, el perfil sin marcador y pegado manual. En Instagram actúa solo si coinciden nonce, vencimiento y perfil, y borra el traspaso de ese nonce antes de actuar. Con un marcador sin traspaso válido muestra un aviso neutro y no toca nada; dos aperturas seguidas: vale la última.
- **El texto viaja en el traspaso; nunca se lee el portapapeles en Instagram (D7, segunda revisión).** Leerlo desde el script le da el permiso del portapapeles al origen instagram.com, y cualquier código de Instagram podría usarlo. Costo aceptado: el texto queda como máximo 2 minutos en el almacenamiento propio del script en Tampermonkey (las páginas no lo leen) y se borra al usarse. Tope de 4000 caracteres; más largo, pegado manual. El CRM igual copia al portapapeles como respaldo. No hay pedido de permiso y Firefox funciona igual.
- **Solo en el chat que abrió el clic.** Siempre toca «Enviar mensaje» del encabezado del perfil (vuelve a verificar el perfil justo antes) y solo escribe si la página pasó a `/direct/t/<id>/`, en el cuadro de esa página y vacío. Nunca usa un chat flotante: una etiqueta o un mensaje con el nombre (un grupo, `target_fan`, «@target») no prueban el destinatario. Si cambia de página, aborta. Verifica el texto por igualdad. Nunca envía: ningún Enter, ningún clic en Enviar.
- **Sin script, como antes.** Sin script que pegue (o en el celular) el CRM abre el perfil sin marcador y el toast indica pegar a mano. El script de Instagram no reporta versión ni muestra aviso de actualización: el estado «En este navegador» y el aviso de WhatsApp ya cubren el script compartido.
- **Riesgos aceptados.** El DOM de Instagram puede cambiar (el respaldo es el pegado manual con aviso), los términos de Instagram prohíben la automatización (solo un clic y un pegado en la sesión propia, sin enviar: riesgo bajo, no nulo) y es solo para computadora. Instagram puede ver el nonce en la URL antes de que el script lo quite; no le sirve: es de un solo uso, atado al perfil, y no lleva el texto.

## Contactar en tres clics y script conectado (spec 96) — 28/10/2026 (propietario: A1–A7, B1–B5 y respuestas Q1–Q5)

- En la barra de «Comunicación» hay un botón por canal: «WhatsApp», «Instagram» y «Email». El paso de contacto es uno solo: canal, «Sobre» elegido solo (la gestión abierta pedida, la única abierta o «Sin gestión»), propósito si es sin gestión, destinatario y modelos. Hay una sola lista de modelos para gestión y sin gestión (`GeneralMessageStep` se eliminó).
- `prepare` y `prepare_general` guardan el texto final (y el HTML del email): el composer abre en la vista final. El botón final nombra el destino; no hay casilla «Revisé…». El servidor sigue exigiendo `confirm:true`.
- Desde el negocio, después de abrir el canal el composer se cierra con un aviso: no se pregunta «¿Cómo salió?» en ese momento. Lo pendiente queda en «Requiere acción» y en Hoy. Las tareas (`onLog`) mantienen su paso «Anotar lo que pasó». Llamada, red social y otro canal mantienen su cadena de resultado.
- Una respuesta registrada resuelve sola el resultado pendiente del envío que contesta: el mensaje vinculado si sigue pendiente; si no, el último envío pendiente de esa gestión; sin gestión, el último solo si todos los pendientes comparten contexto. Si es ambiguo, no resuelve nada. Nunca cambia el estado del mensaje ni infiere respuesta por mensajes recibidos. Solo resuelve si quien registra podía anotar ese resultado. Queda marcado como automático (`crm_activities.outcome_response_id`, migración 052) hasta que alguien lo corrige con «Corregir cómo salió». Correspondencia: interesado → interesado; pidió información y operativo → otro; más adelante y ahora no → más adelante; rechazó → no le interesa; no contactar → no contactar; otro → otro.
- En la computadora, WhatsApp e Instagram exigen el script en la **última** versión, conectado y con el token de la misma cuenta que la sesión del CRM. Celular y email no tienen esa barrera, y tampoco hay excepción para administradores. La barrera es de usabilidad, no de seguridad: los controles del servidor no cambian. El mínimo del servidor pasa a 1.5.0.
- Revisión del propietario (28/10/2026): sin el script en la última versión, conectado y con la misma cuenta, **todo el CRM** queda bloqueado en la computadora, también para administradores. Quedan libres «User script», «Ayuda» y cerrar sesión; el celular no se bloquea. Si el CRM no pudo verificar el token (falla de red o del servidor) solo avisa, para que una caída no deje afuera a todos. Desde la 1.5.1, la página del CRM le pasa al script un token recién creado («Conectar este navegador»).
- Revisión del propietario (28/10/2026), criterio general: **siempre se elige el camino más simple para el vendedor**. «Enviar material» no pasa por la lista de modelos: abre directo un mensaje libre con el material y el botón final a la vista. Arriba del borrador hay un selector «Mensaje modelo» (en todo borrador) que arma uno nuevo con el modelo elegido, y el material se vuelve a agregar solo. «Cambiar destinatario o modelo» sigue volviendo a la lista.

## Panel de Hospeda en el chat de Instagram (spec 97) — 29/10/2026 (propietario: 12.1–12.7)

- El script 1.6.0 ya no está aislado en instagram.com: lee el token y llama al CRM, con límites. El token nunca llega a la página: no hay campo de token en Instagram (se conecta desde el CRM), no se escuchan eventos de la página, las acciones del panel exigen eventos reales (`isTrusted`), el panel vive en un shadow DOM sin `innerHTML` y el script nunca lee el portapapeles. La capa DOM (`instagram/`) sigue pura; la de cableado (`instagramApp/`) solo usa GM a través del store y una lista cerrada de funciones del API.
- 12.1 (opción 2): el chat se prueba por el encabezado (los enlaces de perfil del panel de conversación nombran un solo usuario y uno tiene la etiqueta «Abrir la página del perfil de X»). Si la prueba no alcanza y el chat lo abrió el CRM, el vendedor confirma «Sí, es este chat · pegar»; un encabezado que contradice nunca se pisa.
- 12.2 (opción 2): sin chat conocido, el script toca «Enviar mensaje» en el perfil y, en el chat flotante, «Expandir». Nunca pega en un chat flotante.
- 12.3 (opción 1): el panel aparece en todos los chats (`/direct/t/<id>/`), nunca fuera de ellos.
- 12.4 (opción 1): el negocio se reconoce solo por el usuario de Instagram.
- 12.5 (opción 1): sin material de venta en Instagram.
- 12.6 (opción 2): sin gestión abierta se puede escribir con «Sin gestión» y un propósito (`prepare_general`).
- 12.7 (opción 1): la cuenta de Hospeda sale de `INSTAGRAM_ACCOUNT_USERNAME`. Sin ella el script no aprende chats ni pega, y lo dice. Con otra cuenta logueada no pega ni reporta.
- El chat aprendido (`crm_instagram_threads`, migración 053, por cuenta y usuario) es metadato de navegación, nunca evidencia de contacto. Un encabezado que contradice un chat guardado lo borra (compare-and-delete).
- Revisión del propietario (29/10/2026): **se mantiene completa la barrera de la spec 96** (un script instalado por debajo de la última versión bloquea el CRM en la computadora); no se relaja para versiones menores. Por eso la 1.6.0 se publica en el mismo deploy que la migración 053, con `INSTAGRAM_ACCOUNT_USERNAME` cargada antes en Coolify, y ese día se avisa a los vendedores que fuercen «Buscar actualizaciones» en Tampermonkey y aprueben instagram.com si lo pide.
- Revisión (29/10/2026): la confirmación del vendedor solo vale ante ambigüedad real. Un grupo, o un chat que nombra solo a otras personas, es evidencia en contra: no se ofrece confirmar ni se pega. La señal de grupo se busca solo en el encabezado, nunca en los mensajes.
- Revisión (29/10/2026): el servidor exige en `prepare_general` la misma regla que la pantalla para el propósito «care» sin gestión: solo para un negocio que ya es Cliente o con la confirmación `confirmedClient` (la manda el composer del CRM tras su casilla; el script nunca la manda).
- Propietario (29/10/2026, opción 1): **insignias en la lista de chats de Instagram por nombre visible, solo para chats aprendidos.** La lista de Instagram no muestra usuario ni id de chat, así que el script guarda el nombre del encabezado al probar un chat (migración 054, `display_name`) y marca una fila solo si su nombre coincide exactamente (sin distinguir mayúsculas ni espacios; las tildes y la ñ cuentan) con un solo chat aprendido; con dos homónimos, aunque uno sea de un negocio oculto, o dos filas visibles con el mismo nombre, no marca ninguna. La insignia solo informa (sin enlace ni acción), respeta el interruptor «Mostrar insignias en la lista de chats» y el tema, y solo aparece con la cuenta de Hospeda. Un negocio que el usuario no puede ver no aparece.


## Specs 94, 96, 97 y 98 — decisiones estables (30/10/2026)

- «Buscar o crear en el CRM» (script) busca primero y crea solo a través del formulario del CRM; el script nunca crea un negocio por su cuenta.
- El material de venta elegido en un borrador sobrevive al cambio de modelo o de persona; se saca con «Quitar».
- En Instagram el material viaja solo como enlace; no se adjuntan archivos.
- Los scripts de integración usan identificadores propios de cada corrida (nombres y usuarios únicos), para poder repetirse sin chocar con datos previos.

## Deploy: `main` se despliega solo (30/10/2026, propietario)

- Coolify auto-despliega producción en cada push a `main` (confirmado cuando el merge del #288 desplegó solo). Un merge `staging` → `main` **es** un deploy de producción: solo con la orden explícita del propietario, con las variables de entorno cargadas en Coolify y un respaldo de la base hecho antes. Los merges a `staging` no despliegan nada. `deploy-vps.yml` sigue siendo solo `workflow_dispatch` y no se dispara.
- El servidor MCP está habilitado en producción (`CRM_MCP_ENABLED=1`, confirmado en el smoke del 30/10/2026). El 07/11/2026 se completaron los grants faltantes de `crm_mcp_reader` para clasificaciones y grupos vinculados. Se desactiva con `CRM_MCP_ENABLED=0` y redeploy.

## «Requiere acción» compacto (spec 100) — 30/10/2026 (propietario: A1–A5; D1–D8 confirmadas por el propietario el 31/10/2026)

Las decisiones A1–A5 las aprobó el propietario. D1–D8 son las recomendaciones de la spec (`docs/crm-roadmap/100-requiere-accion-compacto.md` §14), implementadas tal cual mientras el propietario no indique otra cosa.

- **D1 — Vencimiento (confirmada por el propietario el 31/10/2026).** Un «¿Lo enviaste?» vence a las 72 h y un grupo de «Anotá cómo salió» a los 7 días de su envío más reciente; «Por revisar» no vence. Se calcula al leer, con el reloj de la base: no se escribe nada ni cambia ningún estado. Lo vencido no cuenta, queda plegado en «Vencidos · N» con su explicación y se puede contestar igual.
- **D2 — Un resultado por gestión (confirmada por el propietario el 31/10/2026).** «Anotá cómo salió» tiene una fila por gestión con sus envíos (3 visibles y «+N más») y un solo botón; los números cuentan grupos de gestión, no envíos. Regla del servidor: el resultado anotado sobre el envío más reciente de la gestión resuelve también los envíos anteriores de esa gestión que seguían sin resultado.
- **D3 — Acción masiva (confirmada por el propietario el 31/10/2026).** Solo «Sí, se enviaron» / «No se enviaron» sobre aperturas de WhatsApp e Instagram de «¿Lo enviaste?» (y «Vencidos»), solo en la ficha del negocio. Nada viene marcado; siempre hay un paso de confirmación que lista lo que se marca y lo bloqueado con su motivo. Se ejecuta en el cliente con llamadas a `outcome` en secuencia (mismos controles del servidor por ítem), el resultado se informa por ítem y nada se reintenta solo. No hay resultado masivo ni descarte masivo de «Por revisar».
- **D4 — Celular (confirmada por el propietario el 31/10/2026).** A 390 px la tira queda en el mismo lugar, en una sola línea («N pendientes» + «Revisar»), sin desglose; el desglose aparece desde 600 px o desplegada.
- **D5 — «Para retomar» (confirmada por el propietario el 31/10/2026).** Por defecto «Todos», «Hasta» vacío y orden por fecha, para que una gestión recién cerrada con fecha futura aparezca sin tocar filtros.
- **D6 — «Próximas acciones» (confirmada por el propietario el 31/10/2026).** Arranca abierta y se puede plegar.
- **D7 — No preguntar lo ya confirmado en WhatsApp (confirmada por el propietario el 31/10/2026).** Una apertura de WhatsApp de menos de 5 minutos espera la confirmación del script antes de contar en «¿Lo enviaste?» (como los 15 minutos del eco de Instagram); mientras tanto se lista sin contar, con su estado de espera, y se puede contestar. Si al contestar el envío ya estaba confirmado (script, eco u otra respuesta), el servidor responde 409 «Este envío ya estaba confirmado.» y la pantalla lo muestra como información (no como error) y recarga las listas, en la ficha y en Hoy.
- **D8 — Forma final de Hoy (confirmada por el propietario el 31/10/2026).** Una tarjeta «Pendientes de contacto» con «¿Lo enviaste?», «Anotá cómo salió» (por gestión) y «Vencidos», y el mosaico «Pendientes de contacto» = envíos sin confirmar + grupos de gestión: el mismo número que la tira de ese negocio sin «Por revisar». Cada fila lleva a la ficha con la tira desplegada (`?pending=open`), igual que el aviso «Ver en Comunicación» del editor de trabajo, también si la ficha ya estaba abierta.

## Decisiones del propietario sobre las specs 96 y 101–104 — 31/10/2026

- **Spec 101.** D1: el enlace es slug + 4 caracteres (decisión del propietario contra la recomendación de 12; riesgo aceptado y documentado: 2^24 combinaciones), con límites duros: 5 intentos desconocidos por IP por hora, IPv6 agrupado por /64 y contadores persistidos en la base. Decisión posterior del propietario (31/10/2026), «Los válidos siempre abren»: el enlace se busca primero y un token + slug válido siempre responde como siempre (200, 302 o 410), aunque el cliente haya superado el cupo, también para bots y HEAD; solo los fallos (token desconocido, slug equivocado o ausente, segmento roto, subruta desconocida) gastan cupo y reciben 429 pasado el límite. Riesgo aceptado: con 4 caracteres queda un oráculo 429 contra 200; se mantiene la regla de la spec 89 «un enlace válido nunca queda bloqueado». El cupo por IP depende de que la IP del cliente no se pueda falsificar (`CRM_CLIENT_IP_HEADER`). D2: el slug se exige (guardado por enlace; comparación sin distinguir mayúsculas y normalizando tildes; 404 si no coincide). D3: «abrir el archivo directo» se elige por material, lo decide el admin y se lee al abrir (afecta enlaces ya enviados). D4: los materiales de enlace externo con «abrir directo» redirigen al sitio (solo https, destino fijado por el admin, solo con enlace válido); esto modifica la regla de la spec 89 de no redirigir a terceros. D5: el archivo se adjunta desde el user script (spec 105).
- **Spec 105 (nueva, por escribir).** El script adjunta el archivo en WhatsApp Web con el texto como descripción más el enlace corto; tope 50 MB (por encima, solo enlace con aviso); el vendedor ve la vista previa y envía él; el script registra el envío al ver el mensaje; Instagram y celular siguen con enlace. Sale en una sola versión 1.8.0 junto con los arreglos que iban a ser 1.7.1.
- **Spec 102.** D1: portada automática de enlaces = imagen Open Graph buscada por el servidor con defensas SSRF. D2: las portadas de archivos siguen en el navegador. D3: selector del vendedor con su vertical y «todas» arriba, «De otras verticales (N)» plegado, todo desplegado si arriba no queda nada. D4: columna `verticals text[]`. D5: cuenta la vertical de la gestión; sin gestión, la del negocio. D6: un solo control que busca, elige y crea categorías. Causa del PDF del smoke: pesaba más de 50 MB (límite viejo), resuelto con 150 MB.
- **Spec 103.** B4: versión nueva del script con aviso previo a los vendedores (ahora 1.8.0, ver 105). D1: una tarjeta por conversación con negocio sugerido y «Asociar a H123». D2: emails agrupados por remitente, todos tildados. D3: «Descartar» con motivo, visible en «Descartados», reversible, sin migración. D4: casilla marcada por defecto para guardar el email/@usuario en el negocio solo si el dato está vacío (email solo con remitente verificado), nunca pisa. D5: «Volver a buscar negocios» (reglas automáticas de siempre, máx. 50 consultas a Meta por clic). D6: insignias de Instagram también con el nombre de perfil del webhook de Meta, después de ver el diagnóstico en producción. D7: «Contactar» por WhatsApp en la computadora abre web.whatsapp.com/send en una pestaña con nombre que el CRM reusa, previo prototipo (respaldo: pestaña nueva). Confirmado: un negocio archivado sí acepta asociación manual (archivar bloquea salidas, no entradas).
- **Spec 104.** D1: «Derivada a Leandro» queda como está. D2: el responsable del negocio (o de una gestión abierta) puede agregar restricciones por canal; levantarlas sigue siendo solo del admin. D3: persona preseleccionada en «Anotar lo que pasó» cuando el negocio tiene una sola persona activa (visible en el resumen, se puede destildar). D4/D5: los valores fuera de catálogo y las ciudades duplicadas existentes se corrigen con runbooks que aprueba el propietario; ningún agente los ejecuta. D6: rótulo del email «HOSPEDA · {vertical}». Confirmados: en una gestión cerrada no hay botones de canal (aviso «abrí el negocio»); con un único resultado en la búsqueda de negocio aparece el botón «Elegir H123 · …» (no se elige solo).
- **Spec 96 §10.1.** Una respuesta marcada como nueva no resuelve ningún envío abierto.
- **CSP.** `'wasm-unsafe-eval'` se agrega recién cuando la CSP pase a obligatoria (requisito de ese cambio).
- **Promoción.** `staging` → `main` recién cuando esté implementado lo decidido hoy; se promueve todo junto.

### Decisiones del propietario (01/11/2026)

- **Origen del VPS sin cerrar.** El servidor de Coolify responde directo por su IP (`https://` 200 con el nombre del CRM, sin pasar por Cloudflare), así que `CF-Connecting-IP` se puede falsificar. El propietario decide dejarlo así por ahora y verlo más adelante. Riesgo aceptado:
  - el cupo de intentos fallidos de la spec 101 se puede saltear rotando IPs falsas, y queda expuesto solo material de venta, porque abrir un enlace no escribe nada;
  - el origen no tiene la protección de Cloudflare (WAF, DDoS, bots).

  Deja de ser precondición de la promoción. Arreglo recomendado para cuando se retome: firewall de Vultr que acepte 80/443 solo desde los rangos de Cloudflare.
- **Spec 103 D7 (reusar la pestaña de WhatsApp Web).** Queda como está: «Abrir WhatsApp» abre una pestaña nueva cada vez.
  - Una pestaña con nombre fijo no sirve: `web.whatsapp.com` manda `Cross-Origin-Opener-Policy: same-origin` y el navegador le borra el nombre.
  - El único camino real es que el script lo maneje desde adentro, porque un enlace `wa.me/<número>` cliqueado dentro de WhatsApp Web cambia de chat sin recargar. Queda como mejora futura.
- **Spec 105, bloque 0.** El script adjunta con un «pegar» sintético del archivo; la ruta del menú de adjuntar se descarta. El detalle está en `docs/crm-roadmap/105-script-adjunta-material.md` §6.4.

### Administración de usuarios — 04/11/2026

Al desactivar un usuario, los negocios activos no archivados, las gestiones abiertas y las tareas pendientes se reasignan dentro del propio diálogo a un usuario activo que el administrador elige. Los registros cerrados/archivados permanecen como historial. La operación bloquea al usuario y vuelve a contar asignaciones dentro de la transacción.

## Notas internas de materiales de venta — 05/11/2026

La nota interna de un material es exclusiva de administradores y nunca forma parte del enlace público. `description` es la descripción visible al equipo y al cliente; la migración 062 mueve el contenido histórico de `description` a `internal_note` y vacía `description`.

## Negocios vinculados con el mismo vendedor — spec 107, 06/11/2026

Los negocios vinculados siguen siendo registros separados y mantienen un vendedor efectivo común. Miembros archivados, fusionados o en Papelera permanecen en el grupo y no cuentan para la consistencia; restaurar o desarchivar no reasigna automáticamente. Una fusión mueve la membresía al destino cuando solo el origen tenía grupo, elimina la membresía del origen cuando ambos estaban en el mismo grupo y bloquea grupos distintos o vendedores incompatibles. El borrado físico limpia grupos de cero o un miembro. La carga de los cinco pares existentes queda para el operador con aprobación del propietario mediante el runbook; ningún cambio de código carga datos reales.

## Spec 106 — varias verticales por negocio — 06/11/2026

El propietario eligió «todas iguales»: se guardan pares sin principal/secundaria, con máximo 8. D1 fija la visualización por orden del catálogo (`sort_order`, nombre), verticales ausentes al final, después nombre y subtipo vacío primero; D2 mantiene `crm_accounts.tipo/subtipo` como copia del par mostrado hasta una migración posterior. Para crear una gestión nueva (D6), si el negocio tiene varias verticales se pregunta cuál aplica y se preselecciona la mostrada. D7 conserva la semántica de filtros por campo: incluir encuentra cualquier par coincidente y excluir elimina el negocio si tiene cualquiera de los pares excluidos. D9 usa todas las verticales para `{type}`/`{subtype}` sin gestión, unidas en orden D1; con gestión usa su par. D10 usa «HOSPEDA» sin vertical para negocios multivertical sin gestión. Una fusión lleva la unión de las clasificaciones al destino y conserva las del origen fusionado para historia, incluidas las verticales desactivadas; no se revalidan pares heredados que no cambian.

### Spec 108 PR C — semántica de lectura MCP — 08/11/2026

- Las fechas de métricas convierten instantes con `America/Argentina/Buenos_Aires`; los negocios archivados no cuentan. La métrica por etapa incluye solo etapas abiertas como `leads_stats_GET`; `(sin vertical)` representa negocios sin clasificación.
- En comunicación, solo `manual_sent`, `accepted`, `delivery_confirmed` y `replied` emiten `direction:'outgoing'` y usan la fecha de interacción disponible. Otros estados conservan `status`, `direction:null` y fecha de creación. Borradores, mensajes cancelados y mensajes entrantes anulados se excluyen.
- Texto libre sustituye emails existentes de `users.email` por `[equipo]`; emails de clientes permanecen visibles bajo D3. No se conceden columnas telefónicas de usuarios. `users.email` ya está en el GRANT aprobado.
- Los joins de responsables usan igualdad exacta con `users.email`, según las claves foráneas. La respuesta de comunicación se limita a unos 60 KB de texto y continúa con cursor offset; el recorrido de tareas también usa offset y puede cambiar si se modifica la lista entre páginas.

## Derivar al admin en dos modos y reasignación con todas las tareas — spec 111, 02/12/2026

- «Derivar al admin» tiene dos modos que elige el vendedor al derivar, con motivo opcional. «Pedir ayuda al admin» (`help`): el negocio sigue siendo del vendedor (responsable, listas, contadores, tareas y ventas); el admin interviene y cierra la ayuda. «Pasárselo al admin» (`handover`): el responsable pasa a ser un admin con las tareas pendientes del vendedor, el vendedor deja de verlo y la venta cuenta para el admin; «Devolver al vendedor» lo devuelve con las tareas pendientes.
- El modo vive en `crm_accounts.referral_mode` (migración 077, CHECK `help`|`handover`, NULL si no está derivado). Las derivaciones anteriores pasaron a `help`: el vendedor original volvió a ser responsable y las tareas automáticas pendientes que la derivación vieja le había dado al admin volvieron a él.
- El dueño de un negocio es siempre `assigned_user_email`: permisos, «Mis negocios», contadores, estadísticas, búsqueda y tareas automáticas leen una sola columna. Los grupos de negocios vinculados siguen usando el vendedor original de un negocio derivado para su consistencia.
- La venta cuenta para el responsable del negocio, la registre quien la registre (antes contaba para quien registraba). En «Registrar la venta» el admin puede elegir al responsable cuando es un admin.
- El admin puede cambiar el modo desde «Para revisar» o la ficha. Al pasar de ayuda a pase, el responsable es el admin que actúa. El vendedor recibe el aviso `referral_changed` («El admin cierra tu ayuda, te devuelve un negocio o cambia cómo lo derivaste» en Configuración → Avisos) cuando el admin cierra la ayuda, lo devuelve o cambia el modo, sin nombre del admin. Reasignar un negocio pasado al admin termina el pase.
- Reasignar un negocio (ficha, edición masiva, redistribución, pedidos de pase o asignación aprobados) mueve todas sus tareas pendientes del responsable anterior al nuevo: automáticas, manuales y del admin. Las tareas de otras personas no se mueven.
- Duplicados recuerda los pares revisados (migración 078, `crm_business_not_duplicates`, un par por fila con `account_a < account_b`). El admin marca «No son duplicados» con motivo opcional (queda en el historial de los dos negocios) y, al aprobar un «Es otro negocio», el negocio nuevo queda marcado contra el que lo bloqueó y los demás que lo bloquean en ese momento. Solo un admin puede marcarlo.
- «Contacto reciente» del redactor también cuenta las comunicaciones registradas (`crm_activities`) dentro de `recentContactHours`: mismo canal cuando se registró por WhatsApp o Instagram, misma persona cuando las dos la nombran. Dice qué se registró y cuándo, con «Vos» o «Otra persona del equipo», nunca nombres.
- Ajustes del 02/12/2026 a los dos modos de derivación:
  - Un negocio pasado al admin queda fuera de su grupo de negocios vinculados mientras dure el pase: un cambio de responsable en el grupo (ficha, edición masiva, pedido aprobado, vincular) no lo toca, y no cuenta para el vendedor del grupo ni para la redistribución.
  - El pase que hace un admin queda con ese admin; el de un vendedor va al admin activo más antiguo. El cambio de responsable queda en el historial.
  - Al devolver un negocio o pasarlo a «Pedir ayuda», el admin conserva las tareas que se creó para sí mismo (origen `self`).
  - Desactivar un usuario reasigna sus negocios como la ficha: termina los pases, la ayuda sigue con quien recibe y sus tareas pendientes se mueven. Una derivación que el usuario desactivado le pasó al admin vuelve a quien recibe.
  - Restaurar de la Papelera: una tarea reabierta de alguien que ya no está activo pasa al responsable actual.
  - La migración 077 solo devuelve el negocio al vendedor original si está activo y aceptó la invitación.
  - Venta: cuenta para el responsable del negocio aunque la registre el admin, también en negocios no derivados. Si el responsable no es un usuario activo con la invitación aceptada (o no hay), cuenta para quien la registra. El aviso de la decisión va al vendedor de la venta.
- «Duplicados» (listar y «No son duplicados») es solo para admins. Al aprobar un «Es otro negocio» se marca solo el negocio que lo bloqueó, el que vio el admin.
- El script nunca le muestra a un vendedor el nombre de otro vendedor ni del admin: ve «Otro vendedor», «El admin» o «Sin responsable».

## Media de WhatsApp en el historial — spec 114, 06/12/2026

Decisiones del propietario (D1–D7, detalle en `docs/crm-roadmap/114-media-de-whatsapp-en-el-historial.md`):

- **D1.** El material de venta que manda el vendedor se asocia, no se copia. Fuentes, en orden: envío registrado desde el panel, nombre del documento, parecido visual (dHash), elección manual.
- **D2.** La asociación automática entra sin paso de confirmación. Se corrige con «Cambiar» en la vista previa o «Cambiar material» en la historia (escritura sobre el negocio, auditada).
- **D3.** Los audios se transcriben con OpenAI (`gpt-transcribe`, variable `OPENAI_TRANSCRIBE_MODEL`). Se guarda el texto; el audio no se guarda.
- **D4.** La transcripción ocurre en la vista previa, antes de registrar: sin cola ni almacenamiento del audio. Solo un intento `succeeded` del mismo usuario, negocio y mensaje marca el registro como transcripto.
- **D5 y D6.** Toda imagen sin material asociado se copia a R2, la mande quien la mande. La copia pasa por el CRM (`POST /_api/userscript/media_upload`) y no por PUT directo, porque el CORS del bucket y el `@connect` del script solo permiten el CRM.
- **D7.** Un álbum (varias fotos con un solo `data-id`) se registra como «[álbum: N fotos]», sin material, huella ni copia. Stickers y emoji dentro del texto no son imagen.
- La vista previa calcula la coincidencia en el navegador con el mismo `pickMaterial` del servidor (el listado de materiales trae nombre de archivo y dHash); el script solo manda `materialId` cuando el vendedor eligió a mano.
- Límites: 60 transcripciones por hora y 2 en curso por usuario; 120 copias por hora, 2 en curso por usuario y 6 en total. La fila se reserva antes de llamar al proveedor o a R2.

## Eventos históricos de Hospeda no esperan a eventos en vivo trabados — spec 113, 07/12/2026

- El procesador sigue en orden estricto por sujeto para los eventos en vivo. Un evento histórico (carga histórica) solo espera a históricos anteriores de su sujeto y a un `account.closed` en vivo pendiente (para no proyectar datos personales de una cuenta cerrada).
- Motivo: Hospeda numera la carga histórica con seq nuevos, después de los eventos en vivo que pueden estar esperándola (un reintegro de un crédito anterior a la captura). Esperarlos era un deadlock.
- Un `payment.credited` nuevo reinicia los intentos de los `payment.released`, `payment.refunded` y `payment.chargeback_reversed` pendientes de su sujeto con ese `creditId`, aunque se hubieran rendido. Para dejar un evento sin aplicar a propósito, el camino es «saltear», no dejarlo vencido.
- Propietario: opción 1, 07/12/2026.


## Script de WhatsApp 2.2.0: pantallas chicas y registro automático claro — 19/12/2026

- **Tablet y pantallas bajas.** Con alto menor a 820 px el panel sube (top 8 px) y compacta paddings; con el launcher flotante conserva el margen inferior para no taparlo, y con el riel lo baja. Bajo 1100 px de ancho el panel crece hasta 440 px. Con puntero táctil (`pointer: coarse`) botones y filas miden al menos 44 px.
- **Modelos y material** viven en una lista con scroll propio (`.tpl-list`, `.mat-list`, mínimo ~200 px) para que el scroll del panel no sea lo único que se ve. En táctil no se usa el popover de hover: al tocar un modelo se prepara y su vista previa se desplaza a la vista.
- **Registro automático visible.** Un aviso en la ficha dice si está activo (verde, «N registrados hoy», «Ver», «Ver en la Bandeja» a `/inbox?account=<id>`) o la causa exacta si no: varios negocios, sin negocio, apagado por el vendedor (botón «Activar»), apagado por un admin, No contactar o restricción, archivado, sin permiso del responsable, u otra causa. La causa sale del `reason` del servidor más los indicadores del negocio que ya trae el contexto; no cambió el contrato del servidor ni las reglas de elegibilidad. Tras aceptarse un lote se muestra seis segundos «Se registraron N mensajes en el CRM».
- Versión del script 2.2.0; el mínimo exigido sigue en 2.0.0.
- **WhatsApp Web directo cuando el script está instalado.** Si la página del CRM detecta el script (`data-hospeda-userscript`), «Enviar» abre `https://web.whatsapp.com/send?phone=…&text=…` en lugar de `wa.me` (`src/helpers/whatsappWebUrl.ts`). Motivo: en una tablet Android `wa.me` lo toma la app de WhatsApp y saca al vendedor del navegador; en la computadora se saltea la página intermedia. Sin script (un celular) sigue `wa.me` para abrir la app. En la tablet además hay que activar «Sitio de escritorio» para `web.whatsapp.com` y desactivar «Abrir vínculos compatibles» de la app de WhatsApp.
- Nota: «Verificado» es una marca (`verified_at`), no un estado; no saca a un negocio de Nuevo. Por eso no se agregó un botón «Marcar como revisado» en el script.

## Nota opcional al crear una tarea — 19/12/2026

- «Nueva tarea» (`NewTaskDialog` y `BusinessTaskDialog`) tiene un campo «Nota (opcional)», solo al crear. Con un negocio, el texto se guarda como nota real del negocio (`crm_account_notes`, autor = quien crea, máximo 4000) en la misma transacción que la tarea (`task_save` con `note`, helper compartido `insertBusinessNote`). Sin negocio (tarea general) el texto va a `description` de la tarea.
- Un reintento con el mismo `requestKey` devuelve las tareas existentes y no repite la nota. Con varios destinatarios se crea una sola nota. El servidor rechaza `note` al editar y en tareas generales.
- Motivo: el vendedor no debe hacer dos pasos (tarea y nota) por separado.

## Todos los propósitos en cualquier estado y respuesta recibida pasa Nuevo a Contactado — 19/12/2026

Reemplaza la regla del spec 111 «Nuevo solo admite verificación».

- A. Se eliminan los modelos de verificación del negocio (Email, WhatsApp e Instagram) y el propósito `verification` deja de ofrecerse. Todos los demás propósitos están disponibles en cualquier estado del negocio. Se mantienen «Atención» solo para clientes, «Otro» con su aclaración, No contactar, Archivado y las restricciones por canal (son reglas de seguridad, no de estado). El servidor rechaza con 400 un mensaje nuevo con `verification`; el valor sigue válido en la base y en el historial, así que los mensajes viejos conservan su etiqueta. La migración 088 desactiva (`active=false`) los tres modelos sin borrar filas. El registro automático ya no excluye a Nuevo, y el script ya no limita a Nuevo a registrar solo recibidos.
- B. Cuando un negocio responde (mensaje recibido no automático y no un eco saliente, por WhatsApp del script, email, Instagram o al asociar un mensaje sin negocio), un negocio en Nuevo pasa solo a Contactado en la misma transacción. Se audita como cualquier cambio automático: origen `communication`, causa `inbound:<id>` (se muestra como automático). Solo se mueve Nuevo; los demás estados no cambian.
- B, permisos y anulación. Mueve el estado quien registra la respuesta, sea o no el responsable del negocio (decisión del 19/12/2026, que reemplaza la regla de «solo su responsable o un admin»), y también los procesos automáticos de email e Instagram. Anular el registro automático de esa respuesta lo devuelve a Nuevo si ese cambio sigue siendo el último y no queda otra respuesta válida del negocio.
- Motivo: una respuesta recibida es evidencia de conversación, equivalente a «Hablamos». Un mensaje enviado sin respuesta no lo es (igual que el resultado «No atendió»), por eso un saliente solo nunca cambia el estado.
- Propietario: 19/12/2026.

## Audios de WhatsApp: se transcriben al reproducirlos, aunque ya estén registrados — 25/12/2026

- Problema: el registro automático guarda la nota de voz como `[audio 0:12]` a los pocos segundos, antes de que alguien la escuche, y la transcripción solo existía en la vista previa manual. En producción había 32 audios y ninguna transcripción.
- Con el registro automático activo, el script 2.4.0 transcribe cada nota que el vendedor reproduce y el CRM completa el mensaje ya registrado. Nunca reproduce ni descarga un audio por su cuenta (se mantiene la regla de la spec 114); descargar todo solo se descartó por usar partes internas de WhatsApp y por el riesgo para las cuentas.
- El CRM solo reemplaza el texto fijo `[audio …]`, una vez y con una transcripción propia comprobada; nunca pisa otro texto. Lo puede completar quien registró ese mensaje o quien puede modificar el negocio. Queda en el historial como «Audio transcripto».
- El sonido tiene que durar lo mismo que el mensaje (±1 s, y si no se puede medir no se transcribe): WhatsApp reproduce solo el audio siguiente y no debe quedar en el mensaje equivocado.
- Un audio sin transcribir, incluidos los que graba el vendedor, muestra «Sin transcribir» hasta que alguien lo reproduce.
- Instagram queda para después: primero hay que revisar si la conexión con Meta recibe mensajes en producción.
- Propietario: 25/12/2026.

## Script 2.3.0: Crear negocio visible, aviso de apagado y registro en negocios ajenos — 19/12/2026

- Chat sin negocio: el panel muestra un bloque destacado con «Crear negocio», que abre «Agregar negocio» (`/accounts/new?nombre=…&telefono=…`) con el nombre del chat y el teléfono ya cargados. No se reimplementa nada en el script: la búsqueda de duplicados y parecidos, los bloqueos, «Crear igual» y «No contactar» corren igual que al crear a mano. Los parámetros salen de la URL al leerlos y nunca crean solos.
- Registro automático: sigue prendido por defecto para todos. Apagado, el panel lo dice en rojo («Registro automático APAGADO») con un botón grande «Prender»; si lo apagó un admin, sin botón.
- Un negocio que no es del vendedor no frena el registro automático: alcanza con poder verlo (mismas reglas de «No contactar», restricción, archivado y fusionado). Una respuesta registrada por cualquier vendedor pasa Nuevo a Contactado, y el responsable del negocio recibe igual el aviso «Un negocio te responde». Un mensaje enviado en un negocio ajeno se registra solo en modo automático; el registro manual de enviados sigue pidiendo poder modificar el negocio.
- Propietario: 19/12/2026.

## Mis negocios básico: filtro «Mis negocios» y «Todos» sincronizados con «Responsable» — 19/12/2026

- Problema: la vendedora tocaba «Todos» y seguía viendo solo sus negocios porque «Responsable» quedaba en «Mis negocios».
- Vendedores: el filtro rápido «Mis negocios» va primero y es el predeterminado (URL limpia; una URL vieja sin `chip` cae ahí). Es un valor solo del cliente: al servidor le llega como `all` con «Responsable» propio, así que el servidor no cambia.
- Tocar «Todos» pone «Responsable» en «Todos». Tocar cualquier otro filtro rápido (o «Mis negocios», o «Limpiar») lo devuelve a «Mis negocios». Si después cambia «Responsable» a mano, se respeta hasta el próximo toque de un filtro rápido.
- Contadores: «Mis negocios» y «Todos» muestran su número solo cuando «Responsable» coincide, porque los contadores del servidor son del alcance actual. «Todos» vacío dice «No hay negocios para mostrar.».
- Administradores: sin cambios (sin chip «Mis negocios», «Todos» por defecto, «Responsable» independiente).
- Propietario: 19/12/2026.

## Redistribuir negocios: el admin elige qué vendedores participan — 19/12/2026

- Problema: la redistribución repartía entre todos los usuarios vendedores y no se podía dejar afuera a nadie (un usuario de pruebas recibió 487 negocios).
- La vista previa lista los vendedores candidatos (los mismos de antes) con casillas, todas marcadas por defecto. Al cambiar la selección se recalcula la vista previa; con ninguno marcado no se calcula ni se puede ejecutar. El navegador recuerda a los excluidos (`crm.reassignment.excluded`); un vendedor nuevo entra marcado y los correos guardados que ya no son candidatos se ignoran.
- Servidor: la vista previa (`?recipients=a,b`) y la ejecución (`recipients`) reciben los correos elegidos (lista de emails, 1 a 200). Todos tienen que ser candidatos, si no responde 400. Sin selección se reparte entre todos, como antes. La huella incluye a los receptores, así que ejecutar con una selección distinta a la de la vista previa falla por datos cambiados.
- Los negocios en Nuevo de un excluido se reparten entre los elegidos; los de otros estados no se tocan. Un grupo vinculado anclado a un excluido queda como está (se trata como conflicto: no se mueve).
- Propietario: 19/12/2026.

## Verticales por vendedor: cada uno ve solo sus mensajes modelo y su material — 23/12/2026

- Un admin elige en «Ajustes del CRM» → «Usuarios» → «Editar usuario» las «Verticales que vende» (`users.sales_verticals`, migración 089, nombres del catálogo). El vendedor recibe solo los mensajes modelo y el material de esas verticales, más los generales (sin vertical), en el CRM y en los paneles de WhatsApp e Instagram del script.
- Sin verticales asignadas ve todo, así que nadie pierde nada al desplegar. Un administrador siempre ve todo.
- El límite es del vendedor, no del negocio: un negocio de otra vertical se sigue viendo y trabajando, sin los mensajes ni el material de esa vertical.
- El servidor también rechaza (403) preparar un mensaje con un modelo ajeno o agregar un material ajeno. Si un modelo general incluye un material de otra vertical, el borrador sale sin él y con un aviso.
- No cambia lo ya enviado: historial, borradores con el material ya agregado y enlaces de clientes siguen funcionando. Por eso la vista de un material por su enlace interno no se bloquea: el límite ordena lo que se ofrece, no es confidencialidad.
- Propietario: 23/12/2026.

## Estados del negocio: Contactado, En conversación y Aceptó — 24/12/2026 (propietario)

Recorrido: Nuevo → Contactado → En conversación → Interesado → Aceptó → En prueba → Cliente (y No le interesa, aparte).

- **Contactado** (`contacted`) cambia de significado: le escribimos o lo llamamos y no contestó. Antes era «ya hablamos».
- **En conversación** (`in_conversation`, nuevo): contestó o hablamos, sin definición todavía.
- **Aceptó** reemplaza a «Vendido · por confirmar» y al botón «Vendido». La clave guardada sigue siendo `sold_pending` (y `sold` en la comunicación): solo cambia lo que se ve.
- Un envío confirmado (a mano, script de WhatsApp, eco de Instagram, email aceptado) o «No atendió» pasa Nuevo a Contactado. Reemplaza la regla del 19/12 de que un mensaje enviado nunca cambia el estado. Abrir WhatsApp o Instagram sin confirmar el envío sigue sin cambiar nada.
- La regla de los mensajes vive en un trigger de `crm_messages` (migración 090), así ningún camino de envío queda afuera. Anular el único envío devuelve el negocio a Nuevo, salvo que el estado lo haya puesto una persona. Ningún automatismo hace retroceder un estado más avanzado.
- Una respuesta del negocio o «Hablamos» pasa Nuevo y Contactado a En conversación. Anular la única respuesta lo devuelve a Contactado si le habíamos escrito, o a Nuevo.
- **Una venta es un negocio que llegó a Cliente** (se suscribió y pagó). Las estadísticas separan Aceptaron, En prueba, Ventas y No se concretaron, por la fecha en que aceptó (`src/helpers/saleStage.ts`). `crm_account_sales.status='confirmed'` significa que el negocio se le reconoce al vendedor, no que haya venta. Las ganancias no cambian: salen de los pagos de Hospeda.
- Datos existentes: Contactado pasó a En conversación (también en las vistas guardadas y las ventas pendientes) los Nuevo que ya habían respondido pasaron a En conversación y los que tenían un envío o un «No atendió», a Contactado. Los negocios fusionados no se tocan. El historial anterior conserva «Contactado» con el significado viejo.

## Redistribuir negocios: los nuevos ya contactados no se mueven — 23/12/2026

- Problema: un mensaje enviado sin respuesta deja el negocio en Nuevo, y la redistribución trataba todo Nuevo como intacto: podía sacarle a una vendedora un negocio al que ya le había escrito y mostraba su «Trabajo fijo» en 0.
- Un negocio en Nuevo con un mensaje enviado, un chat abierto desde el CRM o una actividad registrada (por cualquier persona) conserva su responsable y cuenta como trabajo fijo («Nuevo con contacto»). Un borrador, un mensaje fallido, cancelado, anulado o marcado como no enviado no cuenta, y tampoco la actividad que el CRM anotó por ese mensaje. «Chat abierto» no prueba el envío: se incluye porque es preferible dejar quieto un negocio de más.
- También vale para los negocios de un vendedor excluido y ancla a su grupo vinculado, como cualquier otro trabajo fijo. El contacto entra en la huella: si aparece uno después de la vista previa, la ejecución se rechaza.
- Propietario: 23/12/2026.
