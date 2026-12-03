# Spec 111 — Rediseño del flujo de venta sin gestiones

Estado: **borrador para aprobación** (02/12/2026). Decisiones D1–D24 tomadas por el propietario el 02/12/2026. Mockups aprobados (contrato de UX): https://claude.ai/artifact/1t2K5xbEp54A33f29yBuiJ (privado del propietario), canvas «Hospeda CRM — Rediseño (mockups)», páginas «Escritorio» (tableros 1–17) y «Celular» (M1–M12).

Esta spec reemplaza el modelo negocio + gestión por un modelo de **un solo objeto: el negocio**. Toca esquema, API, UI de escritorio y celular, integraciones y datos de producción. Se entrega todo junto (sin convivencia), en fases internas con PRs encadenados a `staging`.

---

# Parte 1 — Funcional

## Problema

Los vendedores que empezaron a usar el CRM lo encuentran demasiado complicado. Para hablar con un negocio tienen que entender tres entidades (negocio, persona, gestión), elegir un tipo de gestión entre cinco, moverla por un catálogo de etapas propio de cada tipo, cerrar con motivos, y además mantener un estado del negocio distinto de la etapa (`Nuevo`, `Revisado`, `En gestión`, `Sin tarea agendada`, `Recontactar`). Después de cada contacto el CRM pregunta «¿Cómo salió?» y «¿Cómo sigue?» con listas largas. La pantalla Hoy, el tablero de Gestiones, la ficha con pestañas por gestión y los avisos de «Requiere acción» se pisan entre sí.

En producción no hay actividad comercial real: solo datos de prueba (Cheroga). Es el momento de simplificar sin migrar historia.

## Objetivos

1. **Un solo objeto.** El negocio es la única entidad comercial. No existen gestiones, etapas, motivos de cierre, objeciones ni secuencias.
2. **Un estado simple.** Nuevo → Contactado → Interesado → Vendido (por confirmar) → Cliente, más «No le interesa» y la marca independiente «No contactar».
3. **Una acción principal.** «Registrar comunicación» en tres pasos (¿Cómo fue? ¿Qué pasó? ¿Cuándo seguís?) que mueve el estado, marca el negocio como verificado y crea la próxima tarea sola.
4. **Pantallas del mockup.** Inicio, Mis negocios (básico y avanzado), Ficha, Agregar negocio, Ctrl+K, Mis tareas (lista y calendario), Bandeja, Material, Ganancias, Configuración y Administración, en escritorio y celular.
5. **Verificado.** Una marca, no un estado, que dice que el negocio existe y sus datos están bien.
6. **Cola «Para revisar» del admin** con ventas por confirmar, pedidos de negocio y avisos de que un negocio no existe.
7. **Producción limpia.** Quedan solo los negocios filtrados, como Nuevo + Verificado. El resto y toda la actividad de prueba se borran con un paso de datos aparte, con runbook, respaldo y OK explícito del propietario.

## No objetivos

- Avisos por mail y resumen diario (spec aparte, ya en `docs/pendientes.md`). En 111 solo hay avisos dentro del CRM.
- «Mis ganancias» reales (spec aparte, ya en `docs/pendientes.md`). La pestaña «Mis ganancias» y la tarjeta «Ficha completa» de los tableros 14 y 16 quedan fuera.
- MCP fase 2 (escrituras).
- Objeciones y secuencias: se eliminan, no se reemplazan.
- Accesibilidad más allá de lo que ya da Mantine (diferida por decisión del propietario).
- Migrar historia de prueba: se borra.
- Renombrar endpoints `leads_*` que ya operan sobre negocios (ver §API).

## Decisiones del propietario

- **D1. Sin gestiones.** Se eliminan la tabla `leads`, todas las columnas y FK `lead_id`, y los triggers que derivan estado del negocio desde gestiones. El inventario verificado contra el código está en §Modelo de datos. También se eliminan catálogos de etapas, motivos, objeciones y secuencias.
- **D2. Entrega única por fases.** Sin convivencia de modelos. Se implementa en fases internas sobre una rama de integración, con un único PR a `staging` (ver §Fases). `staging` → `main` solo cuando el propietario lo pida.
- **D3. Estados del negocio.** Nuevo → Contactado → Interesado → Vendido (pendiente de confirmación del admin) → Cliente. Además «No le interesa» (con fecha opcional para retomar). «No contactar» sigue como marca independiente (`do_not_contact`) con las reglas actuales de solo lectura. «Volver a contactar» no es un estado: es una fecha que crea una tarea. El estado nunca retrocede automáticamente.
- **D4. Registrar comunicación.** Nombre definitivo del botón y del diálogo (nunca «Anotar contacto» ni «Anotar qué pasó»). Pasos: 1) ¿Cómo fue? En persona / Llamada / WhatsApp / Instagram / Otro (Instagram agregado por decisión del dueño N16, 2026-12-02, migración 076; en un negocio sin teléfono con Instagram viene preseleccionado Instagram, sin teléfono ni Instagram «Otro»; registrar Instagram es solo lo que declara el vendedor, como las demás opciones). 2) ¿Qué pasó? No atendió / Hablamos / Le interesa / No le interesa / Vendido. 3) Depende del paso 2 (tabla en §Registrar comunicación). Nota opcional.
- **D5. Efectos en el estado.** No atendió: no cambia. Hablamos: Nuevo → Contactado; en otro estado no cambia. Le interesa → Interesado. No le interesa → No le interesa. Vendido → Vendido por confirmar; el admin confirma (→ Cliente) o rechaza (vuelve al estado anterior). La fecha elegida crea una tarea para el responsable. Con fecha de retomar en No le interesa, el negocio sigue en No le interesa, se crea la tarea «Retomar» y el filtro «Para retomar» lo lista desde ese día.
- **D6. Verificado.** Reemplaza «Filtrado» (`review_status='filtered'`, mostrado hoy como «Revisado»). Lo marca un vendedor: el negocio existe y sus datos son correctos. No es un estado. Se marca solo al registrar Hablamos, Le interesa, No le interesa o Vendido; a mano con un botón en la ficha. «Avisar que no existe» manda un ítem a «Para revisar» del admin (archiva, borra o descarta). Chip «Sin verificar» en la lista.
- **D7. Datos de producción.** Quedan solo los negocios filtrados, que pasan a Nuevo + Verificado conservando responsable, datos, No contactar, clasificaciones y grupos vinculados. Se borran los no filtrados y toda la actividad de prueba. Es un paso de datos separado, con runbook, respaldo y OK explícito del propietario al ejecutarlo. Ningún agente lo ejecuta. Las migraciones no borran datos de producción de forma implícita.
- **D8. Roles.** Solo `admin` y `user` (el enum `user_role` ya existe). Dos menús: «Configuración» (todos) y «Administración» (admin).
- **D9. Permisos del vendedor.** Ya no dependen de tener una gestión. Un vendedor edita datos de contacto y registra «No contactar» en los negocios a su nombre. El admin conserva todos sus poderes.
- **D10. Mis negocios.** Siempre filtrado al vendedor autenticado (fijo; solo el admin ve otros). Modo básico con chips, Ciudad, Rubro, «Ordenar por» y columnas fijas. Modo avanzado con el armador de filtros, vistas guardadas y columnas actuales, sin «Exportar» para vendedores, tabla que ocupa la pantalla con scroll interno y barra horizontal siempre visible.
- **D11. Código del negocio.** Se muestra en todos lados con la convención existente `'H'+id` (H1042), no `#1042` como en los mockups.
- **D12. Ficha.** Botones grandes de contacto, «Registrar comunicación» (principal) + «Nota», banner «Próxima tarea», pestañas Historia / Datos / Tareas, línea de tiempo única que distingue cambios automáticos, a mano por el vendedor y por el admin, «Más contactos del negocio» plegado, Responsable. En celular: carga como M4 (versión A) y al hacer scroll se compacta como M4b.
- **D13. Agregar negocio.** Primero se busca (nombre, teléfono, Instagram o email). Un nombre casi igual en la misma ciudad o el mismo teléfono / WhatsApp / Instagram / email bloquea la creación (regla final del 02/12/2026, ver §Algoritmo de parecido) y ofrece «Pedir que me lo pasen» (sin mostrar el nombre del otro vendedor) o «Pedir que me lo asignen». El negocio nuevo queda a nombre de quien lo crea y Verificado. Nombre y rol de la persona son campos separados. Los pedidos van a la cola del admin; aprobar reasigna respetando grupos vinculados (spec 107).
- **D14. Ctrl+K.** Primero negocios (con código y tareas pendientes), después secciones, después ayuda.
- **D15. Tareas.** Lista (Vencidas, Hoy, Esta semana, Más adelante) y calendario. Botón «Hecha» explícito. «Posponer» exige motivo y nueva fecha. Etiquetas «Del admin» (nunca el nombre del admin) y «Automática». Nueva tarea con negocio por defecto y casilla «Tarea general (sin negocio)». El admin asigna a varios vendedores o «Todos los vendedores» (una tarea por vendedor).
- **D16. Bandeja.** Una fila por negocio, lo más nuevo arriba, con no leídos. Conversación con estado del negocio y acciones Registrar / Nota / Tarea; composer con plantillas y material. «Últimos mensajes» de Inicio también agrupado por negocio.
- **D17. Inicio.** Dos secciones: «Tus números» y «Para hoy».
- **D18. Material.** Cada tarjeta con «Ver» y «Mandar ▾» (WhatsApp, Email, Instagram, Copiar link). Categoría nueva «Para tus redes» (Ver + Descargar, no se manda). Vista admin con Subir material, Categorías y por tarjeta Ver / Reemplazar archivo / Editar / Ocultar a vendedores / Eliminar. Se reutiliza el modelo `crm_sales_materials`.
- **D19. Ganancias.** Solo Simulador y Cómo funciona (spec 110). Corrección del texto del bono por cantidad: cada venta cuenta una vez, en el mes en que se cerró.
- **D20. Se conservan:** Mis estadísticas (spec 109), Derivar a Leandro (acción «…» de la ficha, estado en el negocio), Negocios vinculados (spec 107) y todas las herramientas de admin (importar CSV, papelera, archivados, duplicados, mensajes sin asociar, plantillas, historial del equipo, estadísticas). Mis estadísticas vive en el menú lateral y en «Más» del celular.
- **D21. Integraciones a adaptar:** user script de WhatsApp (versión nueva obligatoria), herramientas MCP de lectura, asignación de email/Instagram entrante, búsqueda, `my_stats`, guardia de vocabulario, guía de uso y Ayuda.
- **D22. Navegación.** Celular: Inicio, Negocios, Tareas, Bandeja, Más (Material, Ganancias, Mis estadísticas, Ayuda, Configuración y, para admins, Administración). Escritorio: menú lateral del mockup.
- **D23. Reglas del proyecto.** Días de negocio de Argentina (`crmDates`/`workDates`), búsqueda sin acentos con ñ ≠ n, permisos y No contactar del lado del servidor en cada escritura, estado de carga + bloqueo de doble envío + conservar lo escrito ante error, Zod en entradas, endpoints registrados a mano en `src/server/app.ts`, pares `.schema.ts` + handler, CSS Modules + wrappers Mantine. Ninguna escritura de datos de producción por agentes. Ante empate de UX gana el camino más simple del vendedor.
- **D24. Fuera de alcance confirmado:** avisos por mail, Mis ganancias reales, MCP fase 2, objeciones, secuencias.

## Glosario

| Término en pantalla | Clave guardada | Qué significa |
|---|---|---|
| Nuevo | `new` | Todavía no hablamos con el negocio. |
| Contactado | `contacted` | Ya hablamos. |
| Interesado | `interested` | Quiere saber más. |
| Vendido · por confirmar | `sold_pending` | El vendedor registró una venta; un admin la tiene que confirmar. |
| Cliente | `client` | Venta confirmada por un admin. |
| No le interesa | `not_interested` | Dijo que no. Puede tener tarea «Retomar». |
| No contactar | `crm_accounts.do_not_contact` | Marca independiente del estado. Bloquea mensajes y registros; solo un admin la quita. |
| Verificado / Sin verificar | `crm_accounts.verified_at` | Un vendedor confirmó que el negocio existe y sus datos están bien. |
| Registrar comunicación | `crm_activities` con `how` | Lo que pasó en un contacto: cómo fue, qué pasó, nota. |
| Nota | `crm_account_notes` | Texto libre del vendedor sobre el negocio. No es contacto. |
| Tarea automática | `crm_tasks.origin='automatic'` | Creada por el CRM al registrar una comunicación o una venta. |
| Del admin | `crm_tasks.origin='admin'` | Tarea creada por un admin para otra persona. |
| Para revisar | cola del admin | Ventas por confirmar, pedidos de negocio, avisos de que no existe. |
| Pedido de negocio | `crm_business_requests` | «Pedir que me lo pasen» (tiene responsable), «Pedir que me lo asignen» (no tiene) o «Es otro negocio, pedirle al admin» (`new_business`, migración 073: el admin crea el negocio bloqueado para el vendedor). |
| Código | `'H'+id` | Identificador visible del negocio (H1042). |

Etiquetas plurales de los chips: «No les interesa», «Interesados», «Clientes».

## Pantallas y comportamiento

Cada pantalla cita su tablero. Donde el mockup muestra `#1042`, se muestra `H1042` (D11). Todos los textos visibles salen de `src/content/vocabulary.ts` cuando son conceptos centrales.

### Navegación (tableros 1–17, M12)

- **Escritorio, menú lateral** (vendedor): Inicio, Mis negocios, Mis tareas (badge: tareas vencidas + de hoy), Bandeja (badge: negocios con no leídos), Material, Ganancias, Mis estadísticas; abajo Ayuda y Configuración; pie con avatar, nombre y rol («Vendedora/Vendedor» según `users.sex`; si es nulo, «Vendedor»). Admin: además «Administración» (badge: ítems pendientes de «Para revisar») entre Mis estadísticas y Ayuda; su pie dice «Admin».
- **Celular, barra inferior:** Inicio, Negocios, Tareas (badge), Bandeja (badge), Más. «Más» (M12) lista Material, Ganancias, Mis estadísticas, Ayuda, Configuración, Administración (solo admin) y «Cerrar sesión».
- El header conserva el buscador Ctrl+K y el indicador de usuarios en línea.

### Inicio (tablero 1, M1) — ruta `/`

- Saludo «Hola, {nombre}» y fecha larga de Argentina. En escritorio: buscador «Buscar un negocio… Ctrl K» y botón «Agregar negocio».
- **Avisos** (solo si hay avisos sin leer, arriba de «Tus números»): lista de avisos del CRM (§Avisos) con «Marcar como leído» por ítem y «Marcar todos».
- **Tus números** («Cómo venís esta semana»): Contactaste esta semana (negocios distintos con comunicación registrada o mensaje enviado por vos en la semana lunes–domingo de Argentina; subtítulo «N la semana pasada»), Interesados (negocios tuyos en Interesado; «esperando tu próximo paso»), Clientes (tuyos en Cliente; subtítulo «+N pendiente de confirmar» si hay Vendido · por confirmar), Tareas para hoy (pendientes con vencimiento hoy; subtítulo «N vencida(s)»). En celular solo «Contactaste esta semana» y «Tareas para hoy».
- **Para hoy**: tarjeta Tareas (vencidas primero, después hoy, después mañana; máximo 6; cada una con título, etiqueta de fecha, negocio con código y ciudad o «Tarea general, sin negocio», y botón «Hecha»; link «Ver todas» a `/tasks`). Tarjeta Últimos mensajes (un renglón por negocio, máximo 5, con código, «N nuevos», hace cuánto y el último texto; link «Ir a la bandeja»).
- **Por dónde seguir** (solo escritorio): accesos con conteo a los chips Te respondieron, Para contactar hoy, Nunca contactados, Interesados de Mis negocios.

### Mis negocios, modo básico (tableros 2, M2, M3) — ruta `/accounts`

- Título «Mis negocios», subtítulo «Ves solo los negocios a tu nombre · N en total». Selector «Básico | Avanzado» (se recuerda por usuario en `localStorage`, con try/catch; por defecto Básico). Botón «Agregar negocio».
- **Chips** (uno activo; cada uno con conteo):

| Chip | Clave URL `chip=` | Regla (siempre sobre negocios del vendedor, no borrados, no fusionados, no archivados) |
|---|---|---|
| Todos | `all` | Todos. |
| Te respondieron | `replied` | Tiene mensajes entrantes no leídos por el usuario (misma regla que el no leído de Bandeja). |
| Para contactar hoy | `today` | Tiene una tarea pendiente asignada al usuario con vencimiento ≤ hoy (Argentina). |
| Nunca contactados | `never` | Estado Nuevo y sin ningún contacto (§Último contacto). |
| Ya contactados | `contacted` | Estado Contactado. |
| Interesados | `interested` | Estado Interesado. |
| Para retomar | `retake` | Estado No le interesa y tiene tarea pendiente `kind='retake'` con vencimiento ≤ hoy. |
| Clientes | `clients` | Estado Cliente o Vendido · por confirmar. |
| No les interesa | `not_interested` | Estado No le interesa. |
| Sin verificar | `unverified` | `verified_at IS NULL`. |

- **Búsqueda** «Buscar por nombre, código, teléfono o calle»: nombre, `H{id}` o `{id}`, teléfonos del negocio y de sus personas (por dígitos, como `phoneSearchSql`), Instagram y dirección; sin acentos, ñ ≠ n.
- **Ciudad** (lista de ciudades de los negocios del vendedor) y **Rubro** (Todos, Alojamiento, Gastronomía, Experiencias, según `crm_account_classifications.tipo`).
- **Ordenar por:** Lo urgente primero (defecto), Último contacto más viejo, Último contacto más reciente, Próxima tarea, Nombre A‑Z, Agregados hace poco. «Lo urgente primero» ordena por grupos: 1) te respondieron (no leído más nuevo primero); 2) tarea vencida (más vieja primero); 3) tarea de hoy; 4) Interesado sin tarea pendiente; 5) Nunca contactados (asignados hace más tiempo primero); 6) el resto por próxima tarea ascendente (sin tarea al final) y nombre.
- **Columnas:** Negocio (nombre + código, debajo ciudad · rubro), Estado (chip; debajo «Te respondió» si aplica y chip «No contactar» si aplica), Último contacto (§Último contacto), Próximo paso (fecha relativa + título de la primera tarea pendiente del negocio asignada al vendedor, o «Sin próximo paso»; tareas vencidas en rojo con «Vencida»; Nuevo sin contacto muestra «Primer contacto»), Contactar (íconos solo de los canales que el negocio tiene: WhatsApp, Llamar, Instagram, Email; más «Nota»). Paginación «Mostrando N de M» + «Ver más» (50 por página).
- **Celular (M2):** tarjetas con nombre + código, ciudad + último contacto, chip de estado, aviso (Te respondió / Vencida / Hoy), íconos de contacto. Chips en fila horizontal (Todos, Te respondieron, Nunca contactados) + botón «Filtros» que abre M3 (todos los chips con conteo, Ordenar por, Ciudad, Rubro, «Limpiar» y «Ver N negocios»).
- **Admin:** el subtítulo cambia a «N negocios»; aparece el selector «Responsable» (Todos, Sin responsable, cada usuario activo). Por defecto «Todos».

### Último contacto (regla única)

El último contacto de un negocio es el más reciente entre: (a) comunicación registrada (`crm_activities` con `how` no nulo, no borrada), (b) mensaje saliente con evidencia de envío (`crm_messages.status IN ('manual_sent','accepted','delivery_confirmed','replied')`), (c) mensaje entrante asociado (`crm_inbound_messages.status <> 'dismissed'`). Abrir un canal, guardar un borrador o `whatsapp_opened` no cuentan. Texto: entrante → «Te respondió · {canal} · {hace cuánto}»; saliente → «{canal} · {hace cuánto}» y debajo «Le escribiste»; registrada → «{Cómo fue} · {hace cuánto}» y debajo la etiqueta de «¿Qué pasó?», con «· N intentos» si `no_answer_streak ≥ 2`. Sin ninguno: «Nunca contactado». Se calcula en `src/helpers/businessContactSummary.ts` (fragmento SQL único reutilizado por lista, ficha, Inicio y MCP).

### Mis negocios, modo avanzado (tablero 3)

- Reutiliza el armador de filtros, vistas guardadas, vistas fijadas, columnas agrupadas y orden actuales (`src/pages/business-list.tsx` y componentes asociados) sobre la proyección nueva de negocios (§API). Se quitan columnas y filtros de gestión (etapa, tipo de gestión, oportunidad, servicio de interés, origen de la gestión). Se agregan: Estado (nuevos valores), Verificado, Último contacto, Intentos (`no_answer_streak`), Próxima tarea.
- Para el vendedor, la primera condición «Responsable: vos (fijo)» no se puede quitar y el servidor la impone igual. Debajo, el texto «El filtro “Responsable: vos” no se puede quitar. Solo un admin ve negocios de otros vendedores o sin responsable.»
- Sin «Exportar» para vendedores (el servidor rechaza el pedido de exportación con 403).
- Diseño: la tabla ocupa el alto disponible de la ventana (`height: calc(100dvh - <alto del encabezado de página>)`), con scroll vertical interno, encabezado de tabla fijo y barra de scroll horizontal siempre visible al pie de la tabla.
- Las vistas guardadas que referencian columnas o filtros eliminados se cargan sin esas partes y muestran una vez el aviso «Quitamos de esta vista filtros que ya no existen».

### Ficha del negocio (tableros 4, 6, M4, M4b, M6) — ruta `/accounts/:accountId`

- **Encabezado:** nombre + código, chip de estado (tocable para cambiar a mano, ver abajo), chip «Sin verificar» si aplica, chip «No contactar» si aplica, «Derivado a Leandro» si aplica. Línea: ciudad · rubro · subtipo · «A cargo de {nombre}» (o «Sin responsable»).
- **Botones grandes:** WhatsApp, Llamar, Instagram, Email (deshabilitados con motivo si el negocio no tiene el dato o si No contactar), «Registrar comunicación» (principal) y «Agregar nota». Menú «…»: «Marcar como verificado» (si no lo está), «Avisar que no existe», «Derivar a Leandro» (o «Quitar derivación», solo admin), y para admin «Archivar», «Mandar a la papelera».
- **Banner Próxima tarea:** la tarea pendiente más próxima del negocio de cualquier tipo y asignada a cualquiera (vencidas primero). Texto «Próxima tarea: {fecha relativa} · {título}», «+N tareas más» si hay más, «Cambiar fecha» (abre Posponer) y «Hecha». Sin tareas: no se muestra.
- **Pestaña Historia:** filtros Todo / Mensajes / Contactos / Notas. Línea de tiempo única, más nuevo arriba: mensajes entrantes («Te respondió por {canal}»), salientes («Le escribiste por {canal}»), comunicaciones registradas («{Cómo fue} · {Qué pasó}» + nota), notas, cambios de estado y de verificación, asignación, No contactar, derivación, tareas creadas por el CRM y pospuestas (con motivo). Cada cambio de estado dice el origen: «Automático, al registrar la comunicación», «Cambiado a mano por {nombre del vendedor}», «Cambiado por el admin», «Confirmado por el admin» o «Rechazado por el admin: {motivo}». Nunca muestra el nombre de un admin a un vendedor.
- **Pestaña Datos:** «Editar». Persona principal («Hablamos con {nombre} ({rol})»), Teléfono, WhatsApp, Email, Instagram, Dirección, Web. «Más contactos del negocio (N)» plegado por defecto con las demás personas y teléfonos. Clasificaciones (verticales), grupo vinculado si existe.
- **Pestaña Tareas:** «Nueva tarea» y lista de pendientes del negocio con fecha y título; hechas plegadas.
- **Responsable:** avatar, nombre, «Desde el {fecha de asignación}». El admin puede cambiarlo (respeta grupos vinculados).
- **Cambio de estado a mano (tablero 6 A, M6):** tocar el chip abre un menú con Nuevo («todavía no hablamos»), Contactado («ya hablamos»), Interesado («quiere saber más»), Vendido («lo confirma un admin»), No le interesa («te preguntamos si retomar»). Texto de ayuda: «Lo normal es que el estado cambie solo al registrar la comunicación. Este menú es para corregirlo.» Elegir No le interesa abre el paso «¿Lo retomamos más adelante?» + «Motivo (opcional)» (tablero 6 B). Elegir Vendido crea la venta por confirmar y la tarea «Preguntarle cómo le va». Con estado Vendido · por confirmar o Cliente, el vendedor ve el menú deshabilitado con «Solo un admin puede cambiarlo»; el admin puede elegir cualquier estado incluido Cliente.
- **Casos especiales:** Vendido · por confirmar (tablero 6 C) muestra el banner «Marcaste este negocio como vendido el {día}. Un admin lo tiene que confirmar para que cuente en tus ganancias. Si el admin lo rechaza, vuelve al estado anterior y te avisamos por qué.» No contactar (tablero 6 D) muestra «Pidió que no lo contactemos más ({fecha}). No se le pueden mandar mensajes ni registrar comunicaciones. Solo un admin puede quitar esta marca.» y deshabilita contacto y Registrar comunicación para el vendedor. «Agregar nota» sigue habilitada: una nota no es un contacto (decisión del dueño N15, 2026-12-02).
- **Celular (M4 → M4b):** la ficha abre como M4 (encabezado completo, botones grandes, Registrar + Nota, tira de próxima tarea, pestañas). Cuando el contenido de la pestaña se desplaza más de 48 px, el encabezado se compacta como M4b: nombre + código + chip de estado, fila de íconos de contacto, tira fina «Hoy: {tarea} · +N» con «Hecha». El encabezado compacto y las pestañas quedan fijos; solo scrollea el contenido de la pestaña. Con el encabezado compacto aparece una barra fija sobre la navegación inferior con «Registrar comunicación» (principal) y «Nota». Volver arriba restaura M4.

### Registrar comunicación (tableros 5, M5)

Diálogo (escritorio) u hoja a pantalla completa (celular). Título «Registrar comunicación», subtítulo «{nombre} H{id} · {persona principal} ({rol})».

| Paso 2 «¿Qué pasó?» | Paso 3: pregunta | Opciones (★ = por defecto) | Estado resultante | Tarea creada |
|---|---|---|---|---|
| No atendió | ¿Cuándo volvés a intentar? | Hoy más tarde · Mañana ★ · En 2 días · Elegir… | Sin cambio | «Volver a llamar» (Llamada), «Volver a escribir» (WhatsApp), «Volver a escribir por Instagram» (Instagram), «Volver a pasar» (En persona), «Volver a contactar» (Otro) |
| Hablamos | ¿Cuándo lo volvés a contactar? | En 3 días · En 1 semana ★ · En 2 semanas · Elegir… | Nuevo → Contactado; otros sin cambio | «Volver a contactar» |
| Le interesa | ¿Cuándo lo volvés a contactar? | Mañana · En 3 días ★ · En 1 semana · Elegir… | → Interesado | «Seguir con la propuesta» |
| No le interesa | ¿Lo retomamos más adelante? | En 3 meses · En 6 meses · Elegir… · Nunca ★ | → No le interesa | «Retomar» (salvo Nunca) |
| Vendido | (sin opciones) | Info: «Queda como Cliente cuando un admin lo confirme. Te creamos la tarea “Preguntarle cómo le va” para el {día de +7}.» | → Vendido · por confirmar | «Preguntarle cómo le va» a +7 días |

- Paso 1 por defecto: el canal desde el que se abrió (WhatsApp si viene de un chat o del botón WhatsApp, Llamada si viene de Llamar); si se abre desde el botón general, ninguno elegido y «Guardar» deshabilitado hasta elegir. Paso 2 sin valor por defecto.
- Fechas: días corridos sobre el día de Argentina (`localDay`); meses con el mismo día, ajustado al último día del mes si no existe. «Hoy más tarde» = hoy, sin hora. «Elegir…» abre un selector de fecha que no permite días pasados.
- Debajo, un renglón de resumen en vivo: «Va a quedar {estado} y te agendamos “{tarea}” para el {día}.» (o «No cambia el estado…»).
- Con estado Vendido · por confirmar o Cliente, el paso 2 muestra solo No atendió y Hablamos.
- Si el negocio no tiene responsable, la tarea queda para quien registra.
- Al guardar: se cierran como hechas las tareas automáticas pendientes `next_contact` y `retake` de ese negocio asignadas al responsable (resultado «Resuelta al registrar la comunicación»), y la tarea desde la que se abrió el diálogo si se abrió desde una tarea. Las tareas manuales y «Preguntarle cómo le va» no se tocan.
- Hablamos, Le interesa, No le interesa y Vendido marcan Verificado si no lo estaba.
- Toast de éxito con el resumen y la tarea creada. Error: el diálogo queda abierto con lo elegido y la nota, mensaje del servidor y botón «Reintentar».

### Agregar negocio (tableros 7, M11) — ruta `/accounts/new`

- Paso 1 «Primero buscamos si ya está cargado»: campo «Nombre, teléfono o Instagram» (también acepta un email) y «Ciudad» (decisión del dueño N1, 2026-12-02: la ciudad viaja con la búsqueda, así el bloqueo por nombre casi igual en la misma ciudad aparece en el paso 1, y pasa al formulario; sin ciudad «Crear» espera). Búsqueda con 300 ms de espera, desde 3 caracteres (o 6 dígitos si es teléfono).
- Resultados «Encontramos N parecidos» (hasta 10, de mayor a menor parecido): nombre + código, ciudad, relación («ya es tuyo», «a cargo de otro vendedor», «sin responsable», «archivado»), coincidencia («88% parecido», el puntaje de nombre, o «Mismo teléfono» / «Mismo WhatsApp» / «Mismo Instagram» / «Mismo email») y acción: «Abrir» (tuyo), «Pedir que me lo pasen» (de otro), «Pedir que me lo asignen» (sin responsable o archivado). Al admin se le muestra el nombre del responsable y la acción es «Abrir».
- Bloqueo (regla final del 02/12/2026): si algún resultado comparte teléfono, WhatsApp, Instagram o email, o tiene un nombre casi igual en la misma ciudad, «Crear “{texto}” nuevo» queda deshabilitado con el mensaje «No podés crearlo: “{nombre}” ({código}, {ciudad}) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.» (o «…tiene el mismo teléfono / WhatsApp / Instagram / email…»; «Ya es tuyo: abrilo.» si es propio). Debajo: «Al pedirlo, un admin decide. Te avisamos en Inicio cuando responda.» y el botón «Es otro negocio, pedirle al admin»: con el formulario completo manda el pedido; si no, abre el paso 2 en modo «Pedirle al admin que lo cree». Sin bloqueo: «Si no comparte teléfono, WhatsApp, Instagram ni email, y el nombre no es casi igual a otro de la misma ciudad, podés crearlo.» Un negocio No contactar con el mismo teléfono o WhatsApp bloquea con el mensaje existente `DNC_DUPLICATE_MESSAGE`, sin botón de pedido ni «Es otro negocio». El admin no queda bloqueado: ve el aviso y puede crear igual.
- Paso 2 «Nuevo negocio · Queda a tu nombre»: Nombre * (precargado con lo buscado si no era teléfono ni Instagram), Ciudad *, Rubro * (Alojamiento / Gastronomía / Experiencias), Teléfono / WhatsApp, Instagram, Nombre de la persona (opcional), Rol (opcional, ej. «Dueño, encargado…»). Texto «El resto (email, dirección, web) lo podés completar después en la ficha.» «Volver» y «Crear negocio». El servidor repite el control de duplicados con los datos finales.
- Al crear: responsable = quien crea (también si es admin), estado Nuevo, Verificado por quien crea, persona principal con nombre y rol si se cargó, y navega a la ficha.

### Ctrl+K (tablero 8)

- Secciones en este orden: **Tus negocios** (admin: «Negocios»; hasta 8) con nombre + código, ciudad · rubro, resumen de tareas («2 tareas pendientes · próxima hoy», «1 tarea pendiente · próxima vie 4/12», «Sin tareas») y chip de estado; **Secciones y acciones** (destinos de navegación y acciones: Nueva tarea, Agregar negocio); **Ayuda** (temas de `user-guide.json` cuyo título coincide). Pie «↑↓ moverse · Enter abrir». Texto de ayuda vacío: «Primero tus negocios, después secciones y ayuda».
- El vendedor solo encuentra negocios a su nombre; el admin, todos. Busca por nombre, código, teléfono, Instagram y ciudad.

### Mis tareas (tableros 9, 10, 11, M7, M8) — ruta `/tasks`

- Encabezado «Mis tareas · N pendientes · N vencida(s)», selector «Lista | Calendario» (`?view=calendar`), «Nueva tarea». Filtros: Pendientes, Con negocio, Generales, Hechas.
- **Lista:** grupos Vencidas, Hoy · {día}, Esta semana (hasta el domingo), Más adelante. Cada fila: título, negocio con código y ciudad (o «Tarea general»), contexto («no atendió 2 veces», «se creó sola al marcarlo vendido», «no le interesaba en {mes}»), etiquetas «Del admin» / «Automática», fecha, «Posponer» y «Hecha».
- **Posponer:** diálogo «Posponer tarea · {título} · {negocio}». «¿Por qué la posponés? *» con chips No atendió / Me pidió otro día / No llegué / Otro y campo de texto (obligatorio con Otro, opcional con los demás; 3–300 caracteres cuando se escribe). «¿Para cuándo?» Mañana / En 3 días / En 1 semana / Elegir…. El botón «Posponer» queda deshabilitado con «Elegí o escribí una razón» hasta que haya motivo y fecha. Queda en el historial del negocio.
- **Calendario:** mes de lunes a domingo, «Hoy», flechas. Cada día muestra hasta 3 tareas («{título corto} · {negocio corto} H{id}») y «+N»; colores para Vencida y Automática. Tocar un día abre el detalle del día con «Agregar tarea».
- **Nueva tarea (vendedor):** «¿Qué hay que hacer?», «¿Cuándo?» Hoy / Mañana / En una semana / Elegir fecha…, «Agregar hora (opcional)», «Negocio» (buscador de sus negocios), casilla «Tarea general (sin negocio)» desmarcada por defecto; marcarla oculta el negocio. Sin negocio y sin la casilla, «Crear tarea» queda deshabilitado con «Elegí un negocio o marcá Tarea general».
- **Nueva tarea (admin):** además «¿Para quién?» con usuarios activos (multiselección) y «Todos los vendedores» (todos los usuarios activos con rol `user`). Texto «Se crea una tarea separada para cada vendedor elegido.» y «A la vendedora le aparece con la marca “Del admin”.» Con negocio elegido, la tarea es solo para su responsable efectivo (o el dueño original si está derivado) o para el admin: viene preseleccionado el responsable, no aparece «Todos los vendedores» y se explica por qué; el servidor responde 400 a cualquier otro (decisión del dueño N14, 2026-12-02).

### Bandeja (tableros 12, M9, M10) — ruta `/inbox`

- Lista de negocios con conversación, una fila por negocio, más nuevo arriba: nombre, hora o día, último texto («Vos: …» si fue saliente), punto de no leído. Filtros: Todos, Sin leer (conteo), WhatsApp, Instagram, Email. «Nuevo mensaje» abre la selección de negocio y canal.
- Detalle (escritorio a la derecha; celular en M10): encabezado con negocio, persona, canal y número, «Abrir ficha»; mensajes de todos los canales del negocio en orden; composer con canal, «Usar plantilla», material y «Escribí tu respuesta…».
- Panel del negocio (escritorio): nombre, ciudad · rubro, chip de estado, próxima tarea, «Registrar comunicación», «Agregar nota», «Nueva tarea», «Última nota».
- Celular (M10): barra con estado y acciones «Registrar», «Nota», «Tarea».
- Abrir un negocio marca como leído (actualiza `crm_communication_reads`).

### Material (tableros 13, 17)

- Vendedor: buscador, filtros por vertical (Todo, Para alojamientos, Para gastronomía, Para experiencias), por categoría (Presentaciones, Precios, Videos, Ejemplos) y «Para tus redes». Tarjetas con tipo y alcance; «Ver» y «Mandar ▾» (WhatsApp, Email, Instagram, Copiar link). Material `internal` muestra solo «Ver» y «uso interno, no se manda». Sección «Para tus redes · Solo para vos» con texto del mockup y tarjetas con «Ver» y «Descargar». Pie: «Desde la ficha o la bandeja también podés mandar material: queda anotado en la historia del negocio.»
- «Mandar ▾» desde Material pide primero el negocio (buscador de sus negocios) y después abre el composer del canal elegido con el material adjunto. «Copiar link» copia el link corto del material sin negocio y no registra envío.
- Admin: «Categorías», «Subir material», conteo «N materiales · N oculto(s)», por tarjeta «Ver», «Reemplazar archivo», «Editar», «Ocultar a vendedores» / «Mostrar a vendedores», «Eliminar» (confirmación). Un material oculto no aparece para vendedores ni se puede mandar. «Para tus redes» lo ven solo usuarios logueados y se descarga.

### Ganancias (tablero 14) — rutas `/earnings/simulator` y `/earnings/guide`

- Pestañas «Simulador | Cómo funciona» (las dos páginas de la spec 110, enlazadas como pestañas). Sin «Mis ganancias».
- Texto corregido del bono por cantidad en `earnings-guide.tsx` y en la ayuda del simulador: «Cada venta cuenta una vez, en el mes en que la cerraste, sin importar cuántos meses pague o adelante el cliente después.» El motor no cambia.

### Configuración (tablero 15) — ruta `/settings` (todos)

- **Mis datos:** Nombre (`display_name`), Nombre completo, Mail de Hospeda (solo lectura, «no se puede cambiar»), Teléfono, «Guardar», «Cambiar contraseña» (flujo existente).
- **WhatsApp:** estado del script («Script instalado y conectado · versión X», «Desactualizado», «No instalado») con `/_api/userscript/status`; «Tu número de WhatsApp» (líneas existentes de la migración 061); «Cómo instalar el script» (lleva a `/userscript`) y «Probar conexión».
- **Avisos:** «Elegí qué avisos ver en el CRM». Una fila por evento con un interruptor «En el CRM» (sin columna «Por mail» ni resumen diario, D24). Eventos en §Avisos.
- **Tema:** Claro / Oscuro / Como el sistema (reutiliza `useThemeMode`). Sin tamaño de letra.

### Administración (tablero 16) — ruta `/admin` (solo admin)

- **Para revisar** (conteo): tarjetas por ítem, más viejo primero.
  - Venta por confirmar: «{negocio} · {ciudad}», «{vendedor} la marcó como vendida el {día} · {rubro}». «Rechazar» (pide motivo obligatorio, 3–500) y «Confirmar venta».
  - Pedido de negocio: «{negocio} · {ciudad}», «{vendedor} lo pide · hoy lo tiene {responsable} (último contacto hace N días)» o «· no tiene responsable». Si el negocio está en un grupo vinculado: «Se mueven juntos: H12 + H13». «Rechazar» (motivo opcional) y «Pasárselo a {vendedor}».
  - Pedido de alta («Es otro negocio»): el negocio que bloqueó, «{vendedor} pide crear «{nombre}» ({ciudad} · {rubro} · {teléfono}): dice que es otro negocio, distinto de este (lo tiene {responsable}). Por qué: «{motivo}»» (el motivo solo si el vendedor lo escribió en el diálogo «¿Por qué es otro negocio?», decisión del dueño N2). «Es el mismo» (motivo opcional; el vendedor recibe «No se creó {nombre}» con el negocio que lo bloqueó, sin su responsable) y «Crearlo para {vendedor}» (lo crea a su nombre, Verificado, con la persona si la cargó; aviso «Se creó {nombre}» con enlace a la ficha).
  - Aviso de que no existe: «{negocio} · {ciudad}», «{vendedor} avisa que no existe: {nota}». «Descartar», «Archivar», «Mandar a la papelera».
- **Herramientas** (grilla): Usuarios, Todos los negocios («N sin responsable»), Importar negocios, Duplicados, Plantillas de mensajes, Material de venta, Estadísticas del equipo, Historial del equipo, Papelera y archivados, Ciudades, rubros y tipos, Mensajes sin asociar, Ajustes del CRM. Cada tarjeta lleva a la pantalla existente (`/admin/settings` para Usuarios, Ajustes y catálogos; `/accounts` para Todos los negocios; etc.).
- La tarjeta «Ficha completa» del mockup queda fuera (Mis ganancias reales).

### Avisos del CRM

| Evento (texto en Configuración) | Clave | Cuándo se crea | Para quién |
|---|---|---|---|
| Un negocio te responde | `business_replied` | Entra un mensaje no automático asociado a un negocio | Responsable del negocio |
| El admin te asigna una tarea | `task_assigned` | Un admin crea una tarea para otra persona | Asignado |
| Tenés tareas para hoy | `tasks_today` | Primera carga de avisos del día de Argentina con tareas de hoy | El usuario |
| Una tarea se venció | `task_overdue` | Primera carga de avisos del día con tareas vencidas | El usuario |
| El admin confirma una venta | `sale_decided` | Confirmación o rechazo de una venta (el rechazo incluye el motivo) | Vendedor de la venta |
| Te aprueban o rechazan un pedido de negocio | `request_decided` | Decisión sobre un pedido | Quien pidió |
| Te asignan un negocio nuevo | `business_assigned` | Otra persona cambia el responsable a vos | Nuevo responsable |

Si el interruptor está apagado, ese aviso no se crea para el usuario. Por defecto todos encendidos.

## Historias de usuario y criterios de aceptación

Cada criterio es verificable con un test (unitario, de integración o Playwright).

**HU-01 Registrar una llamada sin respuesta.**
- Dado un negocio Nuevo a mi nombre, cuando registro Llamada + No atendió + Mañana, entonces el estado sigue Nuevo, `no_answer_streak` pasa a 1, hay una tarea pendiente «Volver a llamar» para mañana asignada a mí con `origin='automatic'` y `kind='next_contact'`, y el negocio no queda verificado.
- Dado el mismo negocio con streak 1, cuando registro otra vez No atendió, entonces el streak es 2, la tarea anterior queda hecha con resultado «Resuelta al registrar la comunicación» y existe una sola tarea `next_contact` pendiente.

**HU-02 Hablamos.**
- Dado un negocio Nuevo, cuando registro Hablamos con «En 1 semana», entonces queda Contactado, verificado por mí, streak 0 y tarea «Volver a contactar» a +7 días.
- Dado un negocio Interesado, cuando registro Hablamos, entonces sigue Interesado.

**HU-03 Le interesa / No le interesa.**
- Dado un negocio Contactado, cuando registro Le interesa sin cambiar el paso 3, entonces queda Interesado con tarea «Seguir con la propuesta» a +3 días.
- Dado un negocio Interesado, cuando registro No le interesa con «En 3 meses», entonces queda No le interesa, hay tarea «Retomar» `kind='retake'` a +3 meses y no aparece en el chip «Para retomar» hasta ese día; ese día sí aparece.
- Dado No le interesa con «Nunca», entonces no se crea tarea.

**HU-04 Venta y confirmación.**
- Dado un negocio Interesado, cuando registro Vendido, entonces queda Vendido · por confirmar, hay una venta `pending` con `previous_status='interested'`, una tarea «Preguntarle cómo le va» a +7 días `kind='sold_followup'`, y un ítem en «Para revisar».
- Dado ese ítem, cuando un admin confirma, entonces el negocio queda Cliente, `is_client=true`, `commercial_status='client'`, `client_since` con fecha, la venta `confirmed`, un aviso `sale_decided` para el vendedor y la historia dice «Confirmado por el admin».
- Dado ese ítem, cuando un admin rechaza con motivo, entonces el negocio vuelve a Interesado, la venta queda `rejected` con el motivo, el vendedor recibe el aviso con el motivo y la tarea «Preguntarle cómo le va» queda cancelada.
- Dado un negocio Vendido · por confirmar, cuando un vendedor intenta cambiar el estado a mano por API, entonces recibe 403.

**HU-05 No contactar.**
- Dado un negocio con No contactar, cuando el vendedor responsable registra una comunicación, entonces recibe 403 con `DO_NOT_CONTACT_READ_ONLY` y nada se guarda. Si agrega una nota, se guarda (decisión del dueño N15: una nota no es un contacto).
- Dado un negocio a mi nombre sin No contactar, cuando registro «Pidió no ser contactado» desde la ficha, entonces queda `do_not_contact=true` y se cancelan las tareas pendientes del negocio (`cancelPendingTasksForDnc`).
- Dado un vendedor que no es responsable, cuando intenta registrar No contactar, entonces recibe 403.

**HU-06 Verificado.**
- Dado un negocio sin verificar a mi nombre, cuando toco «Marcar como verificado», entonces `verified_at` y `verified_by_email` quedan cargados, el chip desaparece y la historia lo muestra.
- Dado un negocio a mi nombre, cuando «Aviso que no existe» con una nota, entonces hay un reporte `pending` en «Para revisar» y el negocio no cambia; un segundo aviso pendiente del mismo usuario devuelve 409.
- Dado el reporte, cuando el admin «Archivar», entonces el negocio queda archivado y el reporte `archived`; con «Descartar», el negocio no cambia y el reporte queda `dismissed`.

**HU-07 Agregar negocio con duplicados.**
- Dado un negocio existente «Hostería del Río» de otro vendedor en Colón, cuando busco «Hostería del Rio» y lo creo en Colón, entonces aparece con su porcentaje de parecido (≥ NAME_BLOCK_SCORE), la creación queda bloqueada con el negocio (nombre, código, ciudad) y lo que coincidió, no veo el nombre del otro vendedor y veo «Pedir que me lo pasen» y «Es otro negocio, pedirle al admin».
- Dado un negocio con teléfono 3447 421180, cuando busco «03447-421180», entonces aparece con «Mismo teléfono» y bloquea.
- Dado un nombre que no es casi igual a otro de la misma ciudad y sin teléfono, WhatsApp, Instagram ni email iguales, cuando completo el paso 2, entonces se crea a mi nombre, Nuevo y verificado, y llego a la ficha.
- Dado un intento por API de crear un duplicado bloqueado, entonces el servidor responde 409 con los candidatos.

**HU-08 Pedidos de negocio.**
- Dado un negocio de otro vendedor, cuando «Pedir que me lo pasen», entonces se crea un pedido `transfer` pendiente; un segundo pedido pendiente del mismo usuario para el mismo negocio devuelve 409.
- Dado el pedido, cuando el admin lo aprueba, entonces el negocio (y todo su grupo vinculado) queda a nombre de quien pidió, sus tareas pendientes `next_contact`/`retake` se reasignan, y quien pidió recibe el aviso `request_decided`.
- Dado el pedido, cuando el admin lo rechaza, entonces nada cambia de responsable y quien pidió recibe el aviso.

**HU-09 Mis negocios fijo al vendedor.**
- Dado un vendedor, cuando pide la lista con `responsible=otro@` o sin filtro, entonces el servidor devuelve solo negocios a su nombre.
- Dado un vendedor en modo avanzado, cuando pide exportar, entonces recibe 403.
- Dado un admin, cuando elige «Sin responsable», entonces ve solo negocios sin responsable.

**HU-10 Tareas.**
- Dada una tarea mía, cuando la pospongo con «No atendió» y «En 3 días», entonces cambia la fecha, hay un registro en `crm_task_postponements` y la historia del negocio dice «Pospuesta: No atendió».
- Dado el diálogo Posponer sin motivo, entonces el botón está deshabilitado y la API sin motivo responde 400.
- Dado un admin, cuando crea una tarea para «Todos los vendedores», entonces se crea una tarea por usuario activo con rol `user`, todas con el mismo `assignment_batch_id`, `origin='admin'` y aviso `task_assigned` para cada uno.
- Dado un vendedor, cuando intenta crear una tarea para otra persona por API, entonces recibe 403.
- Dado un vendedor, cuando crea una tarea general, entonces queda con `account_id` nulo y aparece en el filtro «Generales».

**HU-11 Bandeja.**
- Dado un negocio con 3 entrantes no leídos, cuando abro la Bandeja, entonces veo una sola fila con «3» y al abrirla el conteo baja a 0.

**HU-12 Ctrl+K.**
- Dado que escribo «tar», cuando abro Ctrl+K, entonces primero aparecen mis negocios que coinciden con código, chip de estado y resumen de tareas, después secciones y después ayuda.

**HU-13 Ficha en celular.**
- Dado un viewport de 390×844, cuando hago scroll 100 px en la pestaña Historia, entonces el encabezado compacto y las pestañas siguen visibles, y la barra «Registrar comunicación / Nota» está visible sobre la navegación inferior.

**HU-14 Material «Para tus redes».**
- Dado un material `social`, cuando un vendedor lo abre, entonces ve «Ver» y «Descargar» y no «Mandar»; la API de envío rechaza ese material con 400.
- Dado un material oculto, cuando un vendedor lista material, entonces no aparece.

**HU-15 Derivar al admin (decisión del propietario del 02/12/2026, migración 077).**
- Dado un negocio a mi nombre, cuando lo derivo desde «…», entonces elijo entre dos opciones explicadas y puedo escribir un motivo opcional.
- «Pedir ayuda al admin» (`referral_mode='help'`): el negocio sigue siendo mío (responsable, lista, contadores, tareas). El admin lo ve en «Para revisar», puede registrar comunicaciones, tareas y notas, y la venta cuenta para mí aunque la registre o cierre el admin. El admin cierra la ayuda desde la tarjeta o la ficha y me avisan.
- «Pasárselo al admin» (`referral_mode='handover'`): el responsable pasa a ser un admin (el admin activo más antiguo, por rol) y mis tareas pendientes del negocio pasan a él. Sale de mi lista y contadores y ya no lo veo (regla de otro dueño). La venta cuenta para el admin. Con «Devolver al vendedor» vuelve a mí con las tareas pendientes que tenía el admin, y me avisan.
- El admin puede cambiar el modo desde «Para revisar» o la ficha: ayuda → pase deja al admin que actúa como responsable con mis tareas pendientes; pase → ayuda me lo devuelve con las tareas. Me avisan sin nombrar al admin.
- `referred_original_owner_email` guarda quién lo derivó (a quién se le devuelve). En los dos modos el dueño es `assigned_user_email`.

**HU-16 Configuración.**
- Dado un vendedor, cuando apaga «Un negocio te responde», entonces un entrante nuevo de su negocio no crea aviso.
- Dado un vendedor, cuando intenta cambiar su email por API, entonces el campo se ignora (el contrato no lo acepta).

**HU-17 Redirecciones.**
- Dado un enlace viejo `/sales/123`, `/opportunities` o `/my-day`, cuando lo abro, entonces llego a `/accounts`, `/accounts` y `/tasks` respectivamente.

## Casos borde, carga y errores

- **Doble envío:** todos los botones de guardado quedan deshabilitados con spinner mientras la mutación está en curso. Registrar comunicación, crear negocio, crear tarea y pedidos envían una `requestKey` (UUID generado al abrir el diálogo); el servidor guarda la clave y un reintento con la misma clave devuelve el resultado original sin duplicar (columna `request_key uuid UNIQUE` en `crm_activities`, `crm_business_requests` y `crm_tasks`; para tareas multi-asignación la clave va en `assignment_batch_id`).
- **Error de red o 5xx:** el diálogo queda abierto con todo lo cargado, mensaje «No se pudo guardar. Revisá la conexión y reintentá.» y «Reintentar». Nunca se reintenta solo un envío de mensaje con resultado incierto (regla existente de `crm_messages`).
- **Conflictos (409):** cambio de responsable o de estado mientras el diálogo estaba abierto: el servidor compara `expectedStatus`/`expectedUpdatedAt`; si difieren responde 409 «El negocio cambió mientras lo editabas» y la UI ofrece «Cargar lo último». La tarea mantiene el control de versión existente (`taskSaveConflict.ts`).
- **Negocio sin responsable:** las tareas automáticas quedan para quien registra.
- **Negocio archivado:** el vendedor responsable puede verlo (regla actual de `assertAccountViewable`) pero no registrar ni editar; el admin sí.
- **Papelera o fusionado:** ninguna escritura; 403 con los mensajes actuales.
- **Fechas:** «Hoy más tarde» después de las 23:00 sigue siendo hoy. Fechas pasadas en «Elegir…» no se permiten (400 `La fecha no puede ser anterior a hoy`).
- **Listas vacías:** cada chip vacío muestra `CrmEmptyState` con texto propio («No tenés negocios para contactar hoy»). Bandeja vacía: «No hay mensajes todavía».
- **Carga:** listas con `QueryLoadingNotice` / esqueletos; errores con `QueryErrorNotice` y «Reintentar».
- **Streak:** cualquier resultado distinto de No atendió lo vuelve a 0.
- **Venta repetida:** con una venta `pending` existente, otro Vendido no crea otra (el paso 2 no lo ofrece y la API responde 409).
- **Reasignación (decisión del propietario del 02/12/2026):** al cambiar el responsable (ficha, edición masiva, redistribución, pedido aprobado de pase o asignación, derivación en modo pase) todas las tareas pendientes del negocio que tenía el responsable anterior pasan al nuevo, sean automáticas, manuales o creadas por el admin. Las tareas pendientes de otras personas (por ejemplo, una tarea propia del admin) no se mueven. Reasignar un negocio pasado al admin termina el pase; uno en «Pedir ayuda» sigue en ayuda con el nuevo vendedor.
- **No contactar:** al activarse, se cancelan las tareas pendientes del negocio (regla D3 vigente).
- **Pedido sobre negocio que cambió:** si al aprobar el negocio ya es de quien pidió, o fue a la papelera, el pedido queda `cancelled` con aviso al admin «El pedido ya no aplica».

## Matriz de permisos

«Propio» = `crm_accounts.assigned_user_email` es el usuario. Una derivación nunca divide la propiedad: en «Pedir ayuda» el vendedor sigue de responsable y en «Pasárselo al admin» el responsable es el admin. Todas las escrituras rechazan papelera y fusionados; el vendedor además archivados y No contactar salvo lo indicado.

| Acción | Vendedor (propio) | Vendedor (ajeno) | Admin |
|---|---|---|---|
| Ver ficha | Sí (también archivado / No contactar, solo lectura) | No (403) | Sí |
| Ver en Mis negocios / Ctrl+K | Sí | No | Sí |
| Crear negocio | Sí (queda propio) | — | Sí |
| Editar datos y personas | Sí | No | Sí |
| Cambiar responsable | No | No | Sí |
| Registrar comunicación | Sí (no con No contactar) | No | Sí |
| Agregar nota | Sí (también con No contactar, N15) | No | Sí |
| Cambiar estado a mano | Sí, salvo desde Vendido · por confirmar o Cliente, y nunca a Cliente | No | Sí, cualquiera |
| Confirmar / rechazar venta | No | No | Sí |
| Marcar verificado / Avisar que no existe | Sí | No | Sí (verificar) |
| Registrar No contactar | Sí | No | Sí |
| Quitar No contactar | No | No | Sí |
| Derivar al admin (pedir ayuda o pasárselo) | Sí | No (no lo ve) | Sí |
| Cerrar ayuda / Devolver al vendedor / cambiar el modo | No | No | Sí |
| Pedir que me lo pasen / asignen | — | Sí | — |
| Aprobar / rechazar pedidos y avisos | No | No | Sí |
| Archivar / desarchivar / papelera | No | No | Sí |
| Vincular / desvincular negocios | No | No | Sí |
| Crear tarea propia | Sí (en negocio propio o general) | No en negocio ajeno | Sí |
| Crear tarea para otros / varios | No | No | Sí |
| Hecha / posponer tarea | Sí, las asignadas a sí | No | Sí, todas |
| Mandar mensaje / material | Sí (no con No contactar ni restricción) | No | Sí |
| Exportar lista | No | No | Sí |
| Material: subir, editar, ocultar, eliminar | No | No | Sí |
| Administración y cola | No | No | Sí |

---

# Parte 2 — Técnica

## Arquitectura y flujo de datos

- **Cliente:** páginas nuevas o reescritas en `src/pages/` (`home.tsx`, `business-list.tsx`, `accounts.tsx`, `business-new.tsx`, `tasks.tsx`, `inbox.tsx`, `settings.tsx`, `admin.tsx`, `admin-settings.tsx`). Llaman a las funciones fetch de `src/endpoints/*.schema.ts` vía TanStack Query. Componentes nuevos en `src/components/` (`RegisterCommunicationDialog`, `BusinessStatusMenu`, `NextTaskBanner`, `BusinessTimeline`, `PostponeTaskDialog`, `AdminReviewQueue`, `NoticeList`, `MobileBottomNav`, `MobileBusinessHeader`).
- **Servidor:** la lógica de negocio vive en helpers puros y de servicio:
  - `src/helpers/businessStatus.ts` (reescrito): estados, etiquetas, tabla de transición `nextStatusForOutcome`, `canSellerSetStatus`.
  - `src/helpers/communicationOutcome.ts` (nuevo, puro): opciones del paso 3 por resultado, valores por defecto, cálculo de fecha (`dueDateForChoice`), título y tipo de la tarea.
  - `src/helpers/registerCommunication.ts` (nuevo, servicio): una transacción que bloquea el negocio (`lockAccounts`), valida permisos, inserta la actividad, actualiza estado / streak / verificado con `crm.state_change_origin='communication'`, crea la venta si corresponde, cierra y crea tareas, y devuelve el resumen.
  - `src/helpers/businessContactSummary.ts` (nuevo): SQL de último contacto y próxima tarea.
  - `src/helpers/businessDuplicates.ts` (nuevo): algoritmo de parecido (§Algoritmo).
  - `src/helpers/notices.ts` (nuevo): `createNotice` respeta preferencias.
  - `src/helpers/crmPermissions.ts`: se eliminan `canModifyManagement`, `openManagementLeadIds`, `hasOpenManagement`, `assertLeadAccess`; `assertContactDataWritable` y `canEditBusinessContactData` pasan a `canModifyBusiness`; `assertCanRecordDoNotContact` solo admite admin o responsable.
- **Base:** el estado vive solo en `crm_accounts.status`. El trigger `crm_account_status_sync` mantiene `is_client`, `commercial_status` y `client_since`. El trigger de auditoría `crm_audit_business_state` (reescrito) escribe en `crm_commercial_journal` con el origen. Las tareas siguen en `crm_tasks`, las comunicaciones en `crm_activities`.
- **Vivo:** se mantienen `bump_crm_live_domain` y los dominios `business`, `work`, `communication`, `catalog`, `journal`; las tablas nuevas disparan `business` (ventas, pedidos, reportes, notas) o `work` (tareas, posposiciones, avisos).

Flujo «Registrar comunicación»: UI → `POST /_api/business/communication` → `registerCommunication()` (transacción) → respuesta con estado nuevo, tarea creada y tareas cerradas → la UI invalida `business-detail`, `my-businesses`, `tasks`, `home` y muestra el toast.

## Modelo de datos

### Inventario verificado de dependencias de `leads`

Tablas con `lead_id` (18): `lead_notes` (001, FK cascade), `lead_journal` (001, sin FK), `email_outbox` (001), `crm_tasks` (006, FK compuesta `(account_id,lead_id)` + índice único `crm_tasks_legacy_unique`), `crm_activities` (006, FK compuesta), `crm_pipeline_events` (007, `lead_id` y `related_lead_id` con FK compuestas), `crm_objections` (007), `crm_data_evidence` (009), `crm_contact_restrictions` (010, sin FK; el CHECK `contact_id OR lead_id` ya se quitó en 022), `crm_messages` (010), `crm_documents` (010), `crm_document_links` (010, entra en el índice único `crm_document_link_unique`), `crm_communication_responses`, `crm_communication_response_corrections`, `crm_communication_interaction_corrections`, `crm_communication_journal` (022), `crm_inbound_messages` (037), `crm_sales_material_shares` (046). Además `leads.reactivated_from_id` (007, autorreferencia), `crm_accounts.source_lead_id` y `crm_contacts.source_lead_id` (004, sin FK) y `message_templates.management_type` (022).

Correcciones a la lista del pedido: `crm_sequence_runs` y `crm_sequences` ya se eliminaron en la migración 022, junto con `crm_stop_sequences`, `crm_sequence_account_stop` (el bucle de No contactar sobre `leads` de la 011) y `crm_sequence_activity_stop`; no hay nada que borrar de ellos. Se suman `crm_pipeline_events.related_lead_id`, los dos `source_lead_id` y `message_templates.management_type`.

Triggers que dependen de gestiones (verificados):

| Migración | Trigger | Tabla | Función |
|---|---|---|---|
| 001 / 026 | `leads_live_version`, `lead_notes_live_version`, `lead_journal_live_version` | leads, lead_notes, lead_journal | `bump_crm_live_*` (se quedan) |
| 004 | `crm_journal_account_link` | lead_journal | `crm_journal_account` |
| 004 | `crm_lead_account_link`, `crm_lead_account_update` | leads | `crm_lead_account` |
| 004 | `crm_account_projection_sync` | **crm_accounts** | `crm_account_projection` (escribe en leads) |
| 004 | `crm_lead_person_link` | leads | `crm_lead_person` |
| 006 | `crm_task_next_action` | **crm_tasks** | `crm_task_projection` → `crm_project_next_action` |
| 006 | `crm_legacy_task`, `crm_assignment_date`, `crm_contact_baseline` | leads | `crm_legacy_next_action`, `crm_assignment_date`, `crm_contact_baseline` |
| 006 | `crm_activity_contact` | **crm_activities** | `crm_activity_contact` → `crm_project_contact` |
| 007 | `crm_pipeline_guard`, `crm_pipeline_audit` | leads | `crm_pipeline_guard`, `crm_pipeline_audit` |
| 007 | `crm_stages_guard`, `crm_stages_live`, `crm_stages_config_audit` | crm_stages | `crm_pipeline_catalog_guard`, `crm_pipeline_config_audit` |
| 007 | `crm_reasons_*`, `crm_types_*`, `crm_objection_*` | catálogos y objeciones | `crm_catalog_history_guard`, `crm_objection_audit`, `crm_pipeline_config_audit` |
| 007 | `crm_rules_config_audit` | **app_settings** | `crm_pipeline_config_audit` |
| 007 | `crm_pipeline_events_live` | crm_pipeline_events | — |
| 009 | `crm_event_origin` | crm_pipeline_events | `crm_event_origin` |
| 009 | `crm_leads_active_guard`, `crm_objections_active_guard` | leads, crm_objections | `crm_active_account_guard` (se queda) |
| 010 | `crm_adapt_attachment` | leads | `crm_adapt_attachment` |
| 014 | `crm_lead_account_guard` | leads | `crm_require_management_account` |
| 019 | `crm_management_stage_guard` | leads | `crm_management_stage_guard` |
| 019 / 021 | `crm_sync_business_management_status`, `…_delete` | leads | `crm_sync_business_management_status` |
| 019 / 026 | `crm_management_reasons_live` | crm_management_reasons | — |
| 019 / 023 | `crm_sync_client_indicator` | crm_accounts | `crm_sync_client_indicator` (se reemplaza) |
| 021 | `crm_business_state_journal` | crm_accounts | `crm_audit_business_state` (se reescribe; su lista `UPDATE OF` incluye `recontact_at`) |

Los triggers sobre tablas que sobreviven (en negrita) se eliminan explícitamente antes de borrar `leads`; los demás caen con su tabla.

### Migraciones nuevas (orden)

Todas siguen las reglas actuales: SQL plano, una transacción por archivo (`scripts/migrate.mjs`), sin `CONCURRENTLY`, sin editar migraciones aplicadas.

**067_spec111_drop_managements.sql** (atómica, destructiva solo de esquema; fallo cerrado):
1. Guardia: un bloque `DO` que lanza `RAISE EXCEPTION 'Spec 111: ejecutá antes el paso de datos (docs/spec111-runbook-datos-produccion.md). Tabla % con filas.'` si alguna de estas tablas tiene filas: `leads`, `lead_notes`, `lead_journal`, `crm_tasks`, `crm_activities`, `crm_work_journal`, `crm_pipeline_events`, `crm_objections`, `crm_messages`, `email_outbox`, `crm_email_events`, `crm_communication_responses`, `crm_communication_response_corrections`, `crm_communication_interaction_corrections`, `crm_communication_journal`, `crm_inbound_messages`, `crm_auto_registrations`, `crm_sales_material_shares`, `crm_sales_material_share_attempts`, `crm_document_links`, `crm_commercial_journal`, `crm_account_merges`; o si hay `crm_accounts` con `merged_into_id IS NOT NULL` o `deleted_at IS NOT NULL`; o si hay `crm_contact_restrictions` con `lead_id IS NOT NULL`. En una base nueva (CI, desarrollo recién creado) pasa sola.
2. `DROP TRIGGER` de `crm_account_projection_sync` (crm_accounts), `crm_task_next_action` (crm_tasks), `crm_activity_contact` (crm_activities), `crm_rules_config_audit` (app_settings).
3. `ALTER TABLE … DROP COLUMN lead_id` en las 14 tablas que sobreviven (todas las del inventario menos `lead_notes`, `lead_journal`, `crm_pipeline_events` y `crm_objections`); `DROP COLUMN legacy` en `crm_tasks`; `DROP COLUMN source_lead_id` en `crm_accounts` y `crm_contacts`; `DROP COLUMN management_type` en `message_templates`. Sin `CASCADE`: un objeto inesperado debe hacer fallar la migración.
4. Índices recreados sin `lead_id`: `CREATE UNIQUE INDEX crm_document_link_unique ON crm_document_links(document_id,account_id,coalesce(activity_id,0))`; `CREATE INDEX crm_restrictions_active ON crm_contact_restrictions(account_id,contact_id) WHERE lifted_at IS NULL`.
5. `DROP TABLE` (sin `CASCADE`, en este orden): `crm_objections`, `crm_pipeline_events`, `crm_objection_types`, `crm_loss_reasons`, `crm_pipeline_config_journal`, `lead_notes`, `lead_journal`, `leads`, `crm_management_reasons`, `crm_stages`.
6. `DROP FUNCTION IF EXISTS` de: `crm_journal_account`, `crm_lead_account`, `crm_account_projection`, `crm_lead_person`, `crm_project_next_action(bigint)`, `crm_task_projection`, `crm_legacy_next_action`, `crm_project_contact(bigint)`, `crm_activity_contact`, `crm_assignment_date`, `crm_contact_baseline`, `crm_pipeline_guard`, `crm_pipeline_audit`, `crm_pipeline_catalog_guard`, `crm_objection_audit`, `crm_pipeline_config_audit`, `crm_catalog_history_guard`, `crm_event_origin`, `crm_adapt_attachment`, `crm_require_management_account`, `crm_management_stage_guard`, `crm_sync_business_management_status`. (Las firmas exactas se copian de las migraciones de origen.)
7. `DELETE FROM app_settings WHERE key IN ('crm_opportunity_stages','crm_priority_rules','crm_contact_outcome_since')` (configuración de gestiones, no datos de negocio).

**068_spec111_business_status.sql:**
1. `DROP TRIGGER crm_sync_client_indicator ON crm_accounts; DROP TRIGGER crm_business_state_journal ON crm_accounts;` y `DROP FUNCTION crm_sync_client_indicator()`.
2. `ALTER TABLE crm_accounts DROP CONSTRAINT crm_accounts_status_check;` (nombre por defecto del CHECK en línea de la 018; la migración lo busca en `pg_constraint` y falla si no existe).
3. Columnas nuevas: `verified_at timestamptz`, `verified_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL`, `no_answer_streak integer NOT NULL DEFAULT 0 CHECK(no_answer_streak >= 0)`.
4. Conversión: `UPDATE crm_accounts SET verified_at=now() WHERE review_status='filtered' OR status IN ('reviewed','in_management','no_follow_up_scheduled','recontact');` y `UPDATE crm_accounts SET status=CASE WHEN is_client THEN 'client' ELSE 'new' END;`. Es una conversión de valores exigida por el nuevo CHECK, no borra filas.
5. `ADD CONSTRAINT crm_accounts_status_check CHECK(status IN ('new','contacted','interested','sold_pending','client','not_interested'))`; `status` sigue `NOT NULL DEFAULT 'new'`.
6. `DROP COLUMN recontact_at, DROP COLUMN review_status`.
7. Función y trigger `crm_account_status_sync` `BEFORE INSERT OR UPDATE OF status,is_client,commercial_status ON crm_accounts`: `is_client := status='client'`; `commercial_status := CASE WHEN status='client' THEN 'client' ELSE 'prospect' END`; `client_since := CASE WHEN status='client' THEN coalesce(client_since, now()) ELSE NULL END`. Si un `UPDATE` cambia `is_client` o `commercial_status` sin cambiar `status`, lanza `'El estado Cliente se cambia desde el estado del negocio'`.
8. `crm_audit_business_state()` reescrita sin `recontact_at` y con `verified_at` (acción `business_verified`), y trigger `crm_business_state_journal AFTER UPDATE OF status,is_client,commercial_status,do_not_contact,referred_to_leandro,verified_at ON crm_accounts`. El metadato `origin` toma `crm.state_change_origin` (`communication`, `manual`, `sale_confirmed`, `sale_rejected`, `system`) y agrega `actor_role` (rol del actor).

**069_spec111_tasks_activities.sql:**
1. `crm_tasks`: `ALTER COLUMN account_id DROP NOT NULL`; nuevas `kind text NOT NULL DEFAULT 'manual' CHECK(kind IN ('manual','next_contact','retake','sold_followup'))`, `origin text NOT NULL DEFAULT 'self' CHECK(origin IN ('self','admin','automatic'))`, `created_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL`, `assignment_batch_id uuid`, `request_key uuid UNIQUE`; `CHECK(account_id IS NOT NULL OR kind='manual')`. Se eliminan `outcome`, `continuation`, `continuation_reason`, `purpose`, `communication_response_id` (flujo «¿Cómo salió? / ¿Cómo sigue?» retirado; tablas vacías por la guardia).
2. `crm_task_postponements(id bigserial PK, task_id bigint NOT NULL REFERENCES crm_tasks(id) ON DELETE CASCADE, account_id bigint REFERENCES crm_accounts(id), from_date date NOT NULL, to_date date NOT NULL, reason_code text NOT NULL CHECK(reason_code IN ('no_answer','asked_other_day','not_reached','other')), reason_text text CHECK(reason_text IS NULL OR length(btrim(reason_text)) BETWEEN 3 AND 300), actor_email text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), CHECK(reason_code<>'other' OR reason_text IS NOT NULL), CHECK(to_date > from_date))`; índice `(task_id)`; trigger vivo `work`.
3. `crm_work_journal.account_id DROP NOT NULL`.
4. `crm_active_account_guard()` reemplazada: para `crm_tasks` con `NEW.account_id IS NULL` devuelve `NEW` sin consultar negocio; el resto igual.
5. `crm_activities`: nuevas `how text CHECK(how IN ('in_person','call','whatsapp','other'))` (la 076 agrega `'instagram'`, decisión N16), `request_key uuid UNIQUE`; se eliminan `continuation`, `continuation_reason`, `purpose`, `outcome_response_id`; `crm_activities_outcome_check` reemplazado por `CHECK(outcome IS NULL OR outcome IN ('no_answer','talked','interested','not_interested','sold'))` y `CHECK((how IS NULL) = (outcome IS NULL))`.

**070_spec111_business_workflow.sql:**
- `crm_account_sales(id bigserial PK, account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE, seller_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL, sold_at timestamptz NOT NULL DEFAULT now(), previous_status text NOT NULL CHECK(previous_status IN ('new','contacted','interested','not_interested')), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected')), decided_by_email text, decided_at timestamptz, reject_reason text CHECK(reject_reason IS NULL OR length(btrim(reject_reason)) BETWEEN 3 AND 500), activity_id bigint REFERENCES crm_activities(id) ON DELETE SET NULL, CHECK((status='pending')=(decided_at IS NULL)), CHECK(status<>'rejected' OR reject_reason IS NOT NULL))`; `CREATE UNIQUE INDEX crm_account_sales_one_pending ON crm_account_sales(account_id) WHERE status='pending'`; índice `(seller_email, sold_at)`.
- `crm_account_notes(id bigserial PK, account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE, author_email text NOT NULL, body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000), deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`; índice `(account_id, created_at DESC) WHERE deleted_at IS NULL`; índice GIN de trigramas sobre `normalizeSearchSql(body)` con la expresión exacta de la 032.
- `crm_business_requests(id bigserial PK, account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE, requester_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN ('transfer','assign')), owner_at_request text, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')), decided_by_email text, decided_at timestamptz, decision_reason text CHECK(decision_reason IS NULL OR length(decision_reason)<=500), request_key uuid UNIQUE, created_at timestamptz NOT NULL DEFAULT now())`; `UNIQUE INDEX … (account_id, requester_email) WHERE status='pending'`.
- `crm_account_reports(id bigserial PK, account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE, reporter_email text NOT NULL, kind text NOT NULL DEFAULT 'not_exists' CHECK(kind IN ('not_exists')), note text CHECK(note IS NULL OR length(note)<=500), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','archived','trashed','dismissed')), decided_by_email text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`; `UNIQUE INDEX … (account_id, reporter_email) WHERE status='pending'`.
- `crm_notices(id bigserial PK, user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN ('business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned')), account_id bigint REFERENCES crm_accounts(id) ON DELETE CASCADE, title text NOT NULL, body text NOT NULL DEFAULT '', link text, day date, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`; índice `(user_email, created_at DESC) WHERE read_at IS NULL`; `UNIQUE INDEX … (user_email, kind, day) WHERE kind IN ('tasks_today','task_overdue')`.
- `users ADD COLUMN notice_preferences jsonb NOT NULL DEFAULT '{}'::jsonb` (clave ausente = encendido).
- Triggers vivos: ventas, pedidos, reportes y notas → `bump_crm_live_domain('business')`; avisos → `bump_crm_live_domain('work')`. Auditoría de recursos (`crm_audit_resource`) en pedidos y reportes.

**071_spec111_sales_material_social.sql:** `crm_sales_materials_kind_check` reemplazado por `CHECK(kind IN ('deliverable','internal','social'))`; columnas `deleted_at timestamptz`, `deleted_by_email text`. Los listados excluyen `deleted_at IS NOT NULL` para todos; «Ocultar a vendedores» usa el `status='archived'` existente.

**072_spec111_indexes.sql** (sin `CONCURRENTLY`, como la 024):
- `crm_activities_account_occurred ON crm_activities(account_id, occurred_at DESC) WHERE deleted_at IS NULL AND how IS NOT NULL`.
- `crm_messages_account_sent ON crm_messages(account_id, coalesce(completed_at, created_at) DESC) WHERE status IN ('manual_sent','accepted','delivery_confirmed','replied')`.
- `crm_tasks_account_pending ON crm_tasks(account_id, due_date) WHERE status='pending' AND deleted_at IS NULL`.
- `crm_tasks_kind_pending ON crm_tasks(account_id, kind, due_date) WHERE status='pending' AND deleted_at IS NULL AND kind IN ('next_contact','retake')`.
- `crm_accounts_owner_status ON crm_accounts(assigned_user_email, status) WHERE deleted_at IS NULL AND merged_into_id IS NULL AND archived_at IS NULL`.
- `crm_accounts_unverified ON crm_accounts(assigned_user_email) WHERE verified_at IS NULL AND deleted_at IS NULL`.
- Antes de crear cada índice, la tarea T-104 confirma en las migraciones 024, 029–034 y 043 que no existe uno equivalente; si existe, no se crea.

**073_spec111_new_business_requests.sql** (02/12/2026, pregunta abierta 2): `crm_business_requests_kind_check` pasa a `CHECK(kind IN ('transfer','assign','new_business'))`; columna `new_business jsonb` (el borrador del negocio a crear) con `CHECK((kind='new_business')=(new_business IS NOT NULL AND jsonb_typeof(new_business)='object'))`; el índice único de pendientes pasa a `(account_id, requester_email, (kind='new_business')) WHERE status='pending'`, para que un «pasámelo» y un «es otro negocio» del mismo vendedor sobre el mismo negocio no choquen.

### Tablas y columnas que se quedan

`crm_accounts` (sin `recontact_at`, `review_status`, `source_lead_id`), `crm_contacts`, `crm_commercial_journal`, `crm_tasks`, `crm_activities`, `crm_work_journal`, `crm_messages`, `email_outbox`, `crm_email_events`, `crm_contact_restrictions`, `crm_documents` y relacionadas, `crm_communication_*` (modelo de comunicación del inbox y el script, sin `lead_id`), `crm_inbound_messages`, `crm_auto_registrations`, `crm_communication_reads`, material, clasificaciones, grupos vinculados, `crm_data_evidence`, `crm_import_batches`, catálogos de ciudades/rubros/tipos. `crm_accounts.referred_to_leandro` y `referred_original_owner_email` siguen siendo el estado de la derivación. `crm_accounts.archived_at` es el archivo, independiente del estado.

## Paso de datos de producción (nunca lo ejecuta un agente)

**Estrategia elegida:** las migraciones 067–074 son seguras en una base limpia y **fallan cerradas** en una base con actividad (guardia de la 067). El borrado lo hace un script revisado aparte, ejecutado por el operador con OK del propietario, **antes** del deploy que aplica las migraciones. Así se cumple «aplicar migraciones no ejecuta limpiezas» (AGENTS.md) y un deploy prematuro no borra nada: el contenedor nuevo falla al arrancar en la 067 y no se aplica ninguna migración de la spec.

Alternativas descartadas: (a) migración que borra con una variable `crm.spec111_reset_confirmed` (borraría desde una migración, contra AGENTS.md); (b) convivencia con columnas `lead_id` nulas (contradice D1/D2).

**Regla de datos (propietario, 02/12/2026; reemplaza la regla K anterior, que borraba los negocios fuera de K):**
- **No se borra ningún negocio.** Papelera sigue en Papelera, fusionado sigue fusionado (con su `crm_account_merges`), archivado sigue archivado, cliente pasa a Cliente, filtrado o revisado pasa a Verificado. Todos conservan datos, responsable, personas (`crm_contacts`, también las borradas), clasificaciones, grupos de vendedor, `do_not_contact` y `crm_contact_restrictions` (con `lead_id` en nulo), `referred_*`, `crm_data_evidence` (con `lead_id` en nulo) y su historial (`crm_commercial_journal`).
- **Se borra toda la actividad:** `leads`, `lead_notes`, `lead_journal`, `crm_objections`, `crm_pipeline_events`, `crm_tasks`, `crm_activities`, `crm_work_journal`, `crm_messages`, `email_outbox`, `crm_email_events`, `crm_communication_responses`, `crm_communication_response_corrections`, `crm_communication_interaction_corrections`, `crm_communication_journal`, `crm_inbound_messages`, `crm_auto_registrations`, `crm_communication_reads`, `crm_sales_material_shares` y sus intentos, `crm_document_links`, `crm_documents` con `account_id` y `library = false` y sus versiones (los de biblioteca quedan), `crm_instagram_threads` y las filas de `crm_resource_journal` de esas tablas. Se conservan usuarios, sesiones, plantillas, material, catálogos, tokens del script, credenciales MCP, `crm_import_batches` y configuración.
- **Excepción «La Comarca»:** coincidencias = negocios cuyo nombre normalizado (como `normalizeSearchSql`: sin acentos, ñ ≠ n) contiene «la comarca»; una fusionada cuenta como el negocio que la absorbió y las de Papelera se ignoran. Tiene que quedar un candidato; cero o más abortan e imprimen lo encontrado, y `--comarca-id=<id>` (una de las coincidencias) resuelve la ambigüedad. De ella y de los negocios fusionados en ella se conservan los `crm_messages` enviados con evidencia (`SENT_MESSAGE_STATUSES`) y los de resultado incierto (`submitting`, `unknown`: mantienen el bloqueo de reenvío de `inboxReplyAvailability.ts`, decisión del coordinador del 02/12/2026), todos sus `crm_inbound_messages` (con su estado), las filas de `email_outbox` de esos correos con sus `crm_email_events`, sus `crm_communication_reads` y la auditoría de esos mensajes en `crm_resource_journal`. Los vínculos a filas borradas (`activity_id`, `task_id`, `delegated_task_id`, `response_id`) quedan en nulo. Sus gestiones, tareas, notas, actividades, borradores, aperturas, fallidos, rechazados, «no se envió», `crm_communication_journal` y autorregistros se borran.
- **Historial del negocio** (pedido del propietario del 02/12/2026: conservarlo si no es riesgoso): vive en `crm_commercial_journal`, que no tiene claves hacia gestiones, tareas ni mensajes (solo `account_id` y `contact_id`, que se conservan todos). Se conserva completo junto con `crm_account_merges`. La página Historial lo lee entero; la Historia de la ficha muestra lo que tiene equivalente nuevo (estado nuevo, Verificado, No contactar, derivación, asignación) y omite los cambios entre estados viejos. Los journals de gestión, trabajo y comunicación se borran.

**Estado nuevo (068, sin cambios):** `is_client` → Cliente; si no, Nuevo. Verificado si `review_status='filtered'` o `status IN ('reviewed','in_management','no_follow_up_scheduled','recontact')`. `archived_at`, `deleted_at`, `merged_into_id` sin cambio. Nunca se infiere contacto ni venta desde la actividad. Aplica igual a Papelera, fusionados y archivados.

| Antes (066) | Estado | Verificado |
| --- | --- | --- |
| `is_client` | Cliente | según la fila siguiente |
| filtrado, `reviewed`, `in_management`, `no_follow_up_scheduled`, `recontact` | Nuevo | Sí |
| `new`, `archived` o nulo sin filtrar | Nuevo | No |

**Migración 074 (`074_spec111_restore_carryover.sql`):** la 067 es inmutable y su guardia exige vacías `crm_commercial_journal`, `crm_account_merges`, `crm_messages`, `crm_inbound_messages` y `email_outbox`, y ningún negocio en Papelera o fusionado; la 068 además falla al actualizar un fusionado (guardia de la 009). El script aparta esas filas en `spec111_carryover(source,row_key,row_data jsonb)` y limpia `deleted_at` / `merged_into_id`; la 074, con los triggers de usuario apagados, devuelve marcas, fusiones, historial y mensajes con sus ids (`jsonb_populate_record` ignora `lead_id`), verifica que no falte ninguna fila y que cada `crm_account_merges` termine con `merged_into_id = destination_id`, y renombra la tabla a `spec111_carryover_done` (se borra después del smoke del propietario). Sin `spec111_carryover` no hace nada. Un `spec111_carryover` existente hace abortar al script salvo `--resume`, que lo valida (sin ids apartados que estén también vivos, sin negocios desaparecidos) y vuelve a apartar marcas nuevas con el valor más nuevo por columna. Alternativas descartadas: editar la 067/068 (inmutables) y una migración anterior a la 067 (la guardia mira datos, no puede saltearse).

**Script:** `scripts/spec111-reset-production-data.mjs` (núcleo SQL en `scripts/lib/spec111Reset.mjs`, exportado para tests). Dry run por defecto: imprime La Comarca, conteos de negocios, la tabla de estados, filas borradas por tabla y filas apartadas. Ejecuta solo con `--execute --database-name=<current_database()> --expect-businesses=<N> --expect-comarca=<id> --expect-deleted=<tabla:n,…> --expect-carried=<origen:n,…>`. Una sola transacción `SERIALIZABLE`; triggers de usuario apagados solo dentro de ella; idempotente; corre contra el esquema **066**.

**Runbook:** `docs/spec111-runbook-datos-produccion.md` (imagen construida antes del paso de datos y deploy inmediato después, respaldo, consultas previas y posteriores, smoke y rollback restaurando en una base nueva con `--exit-on-error --single-transaction`).

## API

Convenciones: Zod `.strict()` en cada entrada; IDs como `z.string().regex(/^[1-9]\d*$/)`; respuestas SuperJSON; errores `{error:string, code?:string}`; 400 validación, 401 sin sesión, 403 `CrmForbidden`, 404 inexistente, 409 conflicto o duplicado. Cada endpoint nuevo: `src/endpoints/<nombre>.schema.ts` (schema, tipos, función fetch) + `src/endpoints/<nombre>.ts` (`handle`) + registro a mano en `src/server/app.ts`. Todas las escrituras corren en transacción, bloquean el negocio con `lockAccounts` y fijan `crm.actor_email`.

### Nuevos

**`POST /_api/business/communication`** — `business_communication_POST.ts`. Auth: sesión. Permiso: `canModifyBusiness` (propio o admin; rechaza No contactar, archivado para vendedor, papelera, fusionado).
```ts
schema = z.object({
  accountId: id, requestKey: z.string().uuid(),
  how: z.enum(['in_person','call','whatsapp','instagram','other']), // 'instagram' desde la 076 (N16)
  outcome: z.enum(['no_answer','talked','interested','not_interested','sold']),
  next: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('preset'), choice: z.enum(['later_today','tomorrow','in_2_days','in_3_days','in_1_week','in_2_weeks','in_3_months','in_6_months']) }),
    z.object({ kind: z.literal('date'), date: day }),
    z.object({ kind: z.literal('never') }),
    z.object({ kind: z.literal('none') }) ]),
  note: z.string().trim().max(4000).optional(),
  fromTaskId: id.optional(), expectedStatus: statusEnum.optional() }).strict();
// Response
{ status: BusinessStatus; previousStatus: BusinessStatus; verified: boolean; noAnswerStreak: number;
  createdTask: { id: string; title: string; dueDate: string } | null; closedTaskIds: string[]; saleId: string | null }
```
Validación cruzada (`superRefine`): `preset` solo con las opciones permitidas para ese `outcome` (tabla de Registrar comunicación); `never` solo con `not_interested`; `none` solo con `sold`; con estado `sold_pending`/`client` solo `no_answer` o `talked` (409 `OUTCOME_NOT_ALLOWED`). `date` ≥ hoy. Venta pendiente existente + `sold` → 409. `expectedStatus` distinto → 409 `STATUS_CHANGED`.

**`POST /_api/business/status`** — `business_status_POST.ts`. Cambio a mano.
```ts
schema = z.object({ accountId: id, status: statusEnum, expectedStatus: statusEnum,
  retake: z.union([z.object({ kind: z.literal('date'), date: day }), z.object({ kind: z.literal('preset'), choice: z.enum(['in_3_months','in_6_months']) }), z.literal('never')]).optional(),
  reason: z.string().trim().max(500).optional() }).strict();
// Response { status; createdTask: {...}|null; saleId: string|null }
```
Vendedor: no puede pasar a `client`, ni salir de `sold_pending`/`client` (403). `not_interested` exige `retake`. `sold_pending` crea venta y tarea de seguimiento. Origen `manual`. Admin: cualquier transición; a `client` directo marca `client_since`.

**`POST /_api/business/sale`** — `business_sale_POST.ts`. Admin.
```ts
schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm'), saleId: id }),
  z.object({ action: z.literal('reject'), saleId: id, reason: z.string().trim().min(3).max(500) }) ]);
// Response { accountId: string; status: BusinessStatus }
```
Confirmar: venta `pending` → `confirmed`, negocio → `client`, origen `sale_confirmed`, aviso. Rechazar: → `rejected`, negocio → `previous_status`, origen `sale_rejected`, cancela la tarea `sold_followup` pendiente, aviso con motivo. Venta no pendiente → 409.

**`POST /_api/business/verification`** — `business_verification_POST.ts`.
```ts
schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify'), accountId: id }),
  z.object({ action: z.literal('report_not_exists'), accountId: id, note: z.string().trim().max(500).optional() }) ]);
```
`verify`: `canModifyBusiness`; idempotente (ya verificado → 200 sin cambios). `report_not_exists`: propio o admin; duplicado pendiente → 409.

**`POST /_api/business/notes`** — `business_notes_POST.ts`. `{accountId, body: 1–4000, requestKey}`. Permiso `canModifyBusiness`. Respuesta `{id, createdAt}`. Borrar nota: `{action:'delete', noteId}` solo autor o admin.

**`GET /_api/business/timeline`** — `business_timeline_GET.ts`. `{accountId, filter: 'all'|'messages'|'contacts'|'notes', cursor?, limit 1–100 = 40}`. Permiso `assertAccountViewable`. Respuesta `{items: TimelineItem[], nextCursor: string|null}`; `TimelineItem` es una unión discriminada por `kind` (`inbound`, `outbound`, `communication`, `note`, `status_change` con `origin: 'automatic'|'seller'|'admin'|'sale_confirmed'|'sale_rejected'` y `actorName` solo si `origin='seller'`, `verified`, `assignment`, `dnc`, `referral`, `task_created`, `task_postponed`). Reutiliza y reescribe `src/helpers/businessHistoryServer.ts`.

**`GET /_api/my_businesses`** — `my_businesses_GET.ts`. Modo básico.
```ts
schema = z.object({ chip: z.enum(['all','replied','today','never','contacted','interested','retake','clients','not_interested','unverified']).default('all'),
  q: z.string().trim().max(120).optional(), city: z.string().max(200).optional(), rubro: z.enum(['Alojamiento','Gastronomía','Experiencias']).optional(),
  sort: z.enum(['urgent','last_contact_asc','last_contact_desc','next_task','name','recent']).default('urgent'),
  responsible: z.union([z.string().email(), z.literal('none'), z.literal('all')]).optional(),
  page: z.coerce.number().int().min(1).default(1) }).strict();
// Response { rows: BusinessRow[]; total: number; counts: Record<Chip, number>; cities: string[] }
// BusinessRow { id; code; name; city; rubro; status; verified; doNotContact; unreadCount; lastContact: {...}|null; nextTask: {id;title;dueDate;overdue}|null; channels: {whatsapp: string|null; phone: string|null; instagram: string|null; email: string|null} }
```
`responsible` se ignora para vendedores (siempre su email). 50 filas por página.

**`GET /_api/home`** — `home_GET.ts`. Sin entrada. Respuesta `{stats:{contactedThisWeek, contactedLastWeek, interested, clients, clientsPending, tasksToday, tasksOverdue}, tasks: HomeTask[] (≤6), messages: InboxBusinessRow[] (≤5), notices: Notice[], shortcuts: {replied, today, never, interested}}`.

**`GET|POST /_api/business_requests`** — `business_requests.ts`.
- GET `{status?: 'pending'}` → admin: todos; vendedor: los propios.
- POST `{action:'create', accountId, kind:'transfer'|'assign', requestKey}` (vendedor; el negocio debe existir, no estar en papelera ni fusionado y no ser propio; `kind` debe coincidir con tener o no responsable, si no 409 `REQUEST_KIND_CHANGED`); `{action:'create_new', business:{nombre, ciudad, rubro, telefono?, perfilInstagram?, personName?, personRole?}, reason?, requestKey}` (`reason` ≤ 500, se guarda en `new_business.reason`, N2) («Es otro negocio, pedirle al admin»: el servidor repite el control de duplicados; sin bloqueo 409 `NOT_BLOCKED`, No contactar 409 `DO_NOT_CONTACT`, uno pendiente por negocio que bloquea y vendedor 409 `REQUEST_PENDING`); `{action:'cancel', requestId}` (quien pidió). Cada pedido listado trae `newBusinessName` (solo `new_business`).

**`GET|POST /_api/admin/review`** — `admin_review.ts`. Admin (403 si no).
- GET → `{items: ReviewItem[], count}` con `ReviewItem` = `{kind:'sale', saleId, account, sellerName, soldAt, rubro}` | `{kind:'request', requestId, account, requesterName, ownerName|null, lastContactDays|null, groupCodes: string[], newBusiness|null}` | `{kind:'not_exists', reportId, account, reporterName, note}`, más viejos primero.
- POST unión: `confirm_sale`/`reject_sale` (delegan en `business_sale`), `approve_request` (reasigna con `expandToSellerGroups` + `updateBusinessFields`, reasigna tareas automáticas, cancela otros pedidos pendientes del negocio; un `new_business` crea el negocio pedido para el vendedor con el mismo `createAccount` de «Agregar negocio» y `confirmDuplicate`), `reject_request {reason?}`, `report_archive`, `report_trash {reason}`, `report_dismiss`.

**`GET|POST /_api/notices`** — `notices.ts`. GET `{}` → `{notices: Notice[]}` (crea perezosamente `tasks_today`/`task_overdue` del día si corresponde y está encendido). POST `{action:'read', ids: id[] ≤ 100}` | `{action:'read_all'}` | `{action:'preferences', preferences: z.record(noticeKind, z.boolean())}`.

**`GET /_api/business/similar`** — reemplaza `/_api/business/duplicate-check` (mismo archivo `business_duplicate_check.ts`, contrato nuevo). `{q: 3–120, city?: string}`. Respuesta `{candidates: {id; code; name; city; relation: 'mine'|'other'|'unassigned'|'archived'; score: number; reason: 'name'|'phone'|'whatsapp'|'instagram'|'email'; nameMatch: boolean; ownerName?: string; doNotContact: boolean}[], blocked: boolean, blockReason: string|null, requestable: boolean}`. `ownerName` solo para admin.

### Cambiados

- **`/_api/commercial`** (`commercial.ts`, `commercial.schema.ts`): se eliminan `opportunity_save`, `convert_client`, `set_client`, `business_status`. `account_save` sin `id` (crear) exige `rubro`, acepta `personName`/`personRole`, fija responsable = actor, `verified_at=now()`, y repite el control de parecido (409 `DUPLICATE_BLOCKED` con candidatos; admin puede mandar `confirmDuplicate:true`). `account_archive` y `account_trash` solo admin. Nueva acción `refer {accountId, referred: boolean, note?}` (mueve la lógica de derivación de `pipeline.ts` al negocio: busca el usuario Leandro con la misma consulta actual, guarda `referred_original_owner_email`, asigna, reasigna tareas automáticas; quitar solo admin). Nueva acción `dnc_record {accountId, reason}` (propio o admin). El GET de detalle devuelve `{account, contacts, sellerGroup, users, nextTasks, pendingSale, pendingReport}` sin `opportunities`, `stages`, `leadJournal`, `managementJournal`.
- **`/_api/work`** (`work.ts`, `work.schema.ts`): `task_save` acepta `accountId?: id | null` + `general: boolean` (exactamente uno), `assignees?: z.union([z.array(email).min(1).max(50), z.literal('all_sellers')])` (solo admin; si no, el asignado es el actor), `requestKey`. Nueva `task_postpone {taskId, expectedUpdatedAt, reasonCode, reasonText?, date}` reemplaza `task_reschedule`. `task_status` acepta `completed`/`cancelled`. Se eliminan `activity_save` y `activity_delete` (las comunicaciones se registran solo por `business/communication`), y del GET los campos de resultado/continuación. GET `{view: 'list'|'calendar', month?: 'YYYY-MM', filter: 'pending'|'with_business'|'general'|'done'}`.
- **`/_api/leads`** (`leads_GET.ts`, `businessTable.ts`): la proyección se reescribe sobre `crm_accounts` (sin `leads`). Sin columnas de gestión; columnas nuevas de estado, verificado, último contacto, intentos y próxima tarea. Vendedor: filtro de responsable forzado en el servidor y exportación → 403. Se mantiene el nombre del endpoint (decisión: no renombrar `leads_*` en 111).
- **`/_api/search`**: secciones `businesses`, `sections`, `help`; se eliminan Gestiones, Notas de gestión, Pendientes, Archivos, Mensajes y Actividades. Cada negocio trae `code`, `status`, `pendingTasks`, `nextTaskDate`.
- **`/_api/inbox/*`**: `inbox_thread` deja `leadId`; los hilos se agrupan por negocio y canal. `inbox_businesses` agrega `unreadCount`.
- **`/_api/communication`**: se eliminan `outcome` (el «¿Cómo salió?» tras un envío abre Registrar comunicación con `how` precargado), `response_create`, `response_correct`, `interaction_correct`; todas las acciones dejan `leadId`. `prepare_general` pasa a ser la única forma de preparar mensajes (se elimina `prepare` por gestión). La tarea T-305 verifica con `rg` que el script y el inbox no usen las acciones eliminadas antes de quitarlas.
- **`/_api/profile`**: se mantiene el contrato (el email no está en el schema).
- **`/_api/sales_materials`**: `kind` admite `social`; acción nueva `delete {id, revision}` (admin; marca `deleted_at`); los envíos rechazan `internal` y `social` (400 `MATERIAL_NOT_SENDABLE`); `GET /_api/sales_materials/file?download=1` sirve como adjunto.
- **`/_api/my_stats`**: `managements` se reemplaza por `sales: {pending, confirmed, rejected}` (por `sold_at` en el período) y `notInterested` (cambios a `not_interested` en el período desde el journal); `series.points[].won` cuenta ventas confirmadas por `sold_at`; `contacts` usa comunicaciones registradas + mensajes enviados + entrantes sin `lead_id`.
- **`/_api/analytics`**: métricas por vendedor (contactos, ventas confirmadas y pendientes, tareas hechas y vencidas) y conteo por estado; sin etapas.
- **`/_api/settings_save`** / **`/_api/settings`**: se eliminan catálogos de etapas y motivos («Etapas y resultados»).
- **`/_api/inbound/assign`** y entrada de email/Instagram: se asigna solo a negocio (`accountId`, `contactId`); se elimina `leadId`.

### Eliminados

`/_api/pipeline` (GET, POST) y `src/helpers/stageTransition.ts`, `closingAgreement.ts`, `stageSuggestion.ts`, `businessManagement.ts`; `/_api/leads` POST (`leads_POST.ts`), `/_api/leads_save`, `/_api/leads_quick`, `/_api/leads_delete`, `/_api/leads_restore`, `/_api/leads_hard_delete`, `/_api/lead_contact`, `/_api/lead_notes` (GET, POST). `/_api/lead_journal` se mantiene como historial del equipo, leyendo de los journals que quedan (sin `lead_journal`, `crm_pipeline_events`, `crm_pipeline_config_journal`).

## Rutas del cliente

| Ruta | Pantalla | Acceso |
|---|---|---|
| `/` | Inicio (`home.tsx`) | Usuario |
| `/accounts` | Mis negocios (`business-list.tsx`, básico y avanzado) | Usuario |
| `/accounts/new` | Agregar negocio | Usuario |
| `/accounts/:accountId` | Ficha | Usuario |
| `/tasks` | Mis tareas (`?view=calendar`) | Usuario |
| `/inbox` | Bandeja | Usuario |
| `/sales-material` | Material | Usuario |
| `/earnings/simulator`, `/earnings/guide` | Ganancias | Usuario |
| `/my-stats` | Mis estadísticas | Usuario |
| `/guide` | Ayuda | Usuario |
| `/settings` | Configuración del usuario | Usuario |
| `/userscript` | Guía del script | Usuario |
| `/admin` | Administración | Admin |
| `/admin/settings` | Ajustes del CRM (ex `/settings`) | Admin |
| `/analytics`, `/history`, `/archived`, `/trash`, `/inbound`, `/templates` | Herramientas existentes | Admin |

Redirecciones (`<Navigate replace>`): `/sales/:leadId` → `/accounts`; `/opportunities` → `/accounts`; `/my-day` → `/tasks` (con `view=calendar` conservado; `view=retomar` → `/accounts?chip=retake`); `/agenda` → `/tasks?view=calendar`; `/reactivation` → `/accounts?chip=retake`; `/library` → `/sales-material` (existente); `/?leadId=…` → `/accounts`; `/earnings` → `/earnings/simulator`. `HomeEntry` y `OpportunityEntry` desaparecen. `appNavigation.ts` se reescribe: `workNavigation`, `recordNavigation` (sin Gestiones), `toolNavigation`, `adminNavigation` (agrega `/admin`), `todayViews` → `taskViews` (lista, calendario), y `breadcrumbTrail` sin `/sales/`.

## Integraciones

### User script de WhatsApp (contrato v2)

- `userscript/src/version.ts` → `USERSCRIPT_VERSION = "2.0.0"`; `src/helpers/userscriptPure.ts` → `USERSCRIPT_MIN_VERSION = '2.0.0'`. Un script anterior recibe el 426 existente de `scriptAuth` («Actualizá el script desde el CRM.») y el panel muestra el aviso de actualización existente (`updatePrompt.ts`).
- `GET /_api/userscript/context` y la variante de Instagram: cada `match` deja `leads` y suma `verified: boolean`, `status` con las claves nuevas, `statusLabel`, `canContact`, `nextTask: {title, dueDate} | null`. Se mantienen `accountId`, `code` (`'H'+id`), `name`, `city`, `assignedUserName`, `doNotContact`, `restrictionActive`, `archived`, `url`, `openWhatsapp`, `autoRegister`.
- `GET /_api/userscript/templates`: respuesta `{templates, contacts, businessPhone, purposes, defaultPurpose, blocked}` sin `leads`. `defaultContactPurpose` se remapea: `new` → `first_contact`, `contacted`/`interested` → `resume`, `not_interested` → `resume`, `sold_pending`/`client` → `relationship`.
- `POST /_api/userscript/prepare`: `{id, accountId, contactId, templateId, purpose, otherPurpose}` sin `leadId`.
- `POST /_api/userscript/outcome`: se mantiene solo para `manual_not_sent` y estados de envío; el resultado de la conversación se registra con el botón nuevo del panel «Registrar comunicación», que abre `{origin}/accounts/{id}?register=whatsapp` (la ficha abre el diálogo con WhatsApp elegido).
- `badges` e Instagram inbox: `openManagement` se reemplaza por `nextTask`.
- `scripts/verify-userscript-build.mjs` y `test-userscript.ts` validan el contrato nuevo.

### MCP (lectura; 12 herramientas)

Se mantienen `crm_overview`, `crm_list_businesses`, `crm_get_business` (sin gestiones; con estado, verificado, último contacto, próxima tarea, venta pendiente), `crm_find_business_matches`, `crm_business_history` (journal nuevo), `crm_search` (negocios y personas), `crm_catalogs` (estados del negocio, verticales, vendedores; sin etapas ni motivos), `crm_list_tasks` (con `kind` y `origin`), `crm_business_communication`, `crm_metrics` (por estado, vertical y vendedor; ventas pendientes/confirmadas). Se reemplazan `crm_business_managements` → **`crm_business_tasks`** (tareas pendientes y hechas de un negocio, paginadas) y `crm_get_management` → **`crm_business_status_history`** (cambios de estado y comunicaciones registradas con origen, paginados). `src/server/mcp/requiredTables.mjs` y `scripts/provision-mcp-reader.mjs`: quitar `leads` y columnas `lead_id`; agregar `crm_account_sales`, `crm_account_notes`, `crm_task_postponements`. La privacidad de emails del personal (decisión 07/11/2026) aplica a las columnas nuevas de email.

### Entrada de email e Instagram

`src/helpers/inboundEmail.ts`, `inboundUnmatched.ts`, `instagram.ts`, `inboundInstagram.ts`: se elimina toda resolución de gestión (`onlyOpenLead`, `leadId` en candidatos y en `INSERT`). El mensaje queda asociado al negocio (y persona si coincide). Al asociarse un entrante no automático, `createNotice('business_replied')` al responsable.

### Búsqueda, estadísticas, importador, vocabulario y guía

- `src/endpoints/search.ts` y `src/helpers/businessTable.ts`: fuentes de búsqueda solo de `crm_accounts`, `crm_contacts` y `crm_account_notes`, con `idSetSearchSql` y la expresión de `normalizeSearchSql`. `scripts/test-search.ts` verifica que los índices de la 032 y el nuevo de notas coinciden con la expresión.
- `my_stats_GET.ts`: ver §API.
- Importador (`businessImport.ts`): ya es solo de negocios; los negocios importados entran como Nuevo y sin verificar.
- `src/content/vocabulary.ts`: se quitan `management`, `managements`, `stage`, `managementOwner`, `logWhatHappened`, `logOutcome`, `howDidItGo`, `whatsNext`, `noTaskScheduled`; se agregan `registerCommunication:'Registrar comunicación'`, `note:'Nota'`, `verified:'Verificado'`, `unverified:'Sin verificar'`, `nextTask:'Próxima tarea'`. `src/helpers/vocabularyGuard.spec.ts`: se agregan a `BANNED_TERMS` «Gestión», «Gestiones», «Etapa», «Anotar contacto», «Anotar qué pasó», «Anotar lo que pasó», «¿Cómo salió?», «¿Cómo sigue?», «Revisado», «En gestión», «Sin tarea agendada», «Recontactar», «Filtrado».
- `src/content/user-guide.json` reescrito para la app nueva (temas: Inicio, Mis negocios, Registrar comunicación, Estados, Verificado, Agregar negocio, Tareas, Bandeja, Material, Ganancias, Configuración, Administración); `src/content/userGuideLabels.spec.ts` sigue exigiendo que cada etiqueta citada exista en la UI; regenerar `docs/guia-de-uso.md` con `node scripts/export-user-guide.mjs`.

## Tabla de transiciones de estado

| Desde \ Evento | No atendió | Hablamos | Le interesa | No le interesa | Vendido | Manual (vendedor) | Confirmar (admin) | Rechazar (admin) |
|---|---|---|---|---|---|---|---|---|
| Nuevo | = | Contactado | Interesado | No le interesa | Vendido·pc | a Contactado, Interesado, Vendido·pc, No le interesa | — | — |
| Contactado | = | = | Interesado | No le interesa | Vendido·pc | a Nuevo, Interesado, Vendido·pc, No le interesa | — | — |
| Interesado | = | = | = | No le interesa | Vendido·pc | a Nuevo, Contactado, Vendido·pc, No le interesa | — | — |
| No le interesa | = | = | Interesado | = | Vendido·pc | a Nuevo, Contactado, Interesado, Vendido·pc | — | — |
| Vendido·pc | = | = | (no ofrecido) | (no ofrecido) | (no ofrecido) | No permitido | Cliente | estado previo |
| Cliente | = | = | (no ofrecido) | (no ofrecido) | (no ofrecido) | No permitido | — | — |

«=» sin cambio. «Vendido·pc» = Vendido · por confirmar. El admin puede hacer cualquier transición manual. Las transiciones automáticas nunca llevan a un estado anterior en el orden Nuevo → Contactado → Interesado; la salida a No le interesa es explícita por el resultado elegido. No contactar no cambia el estado.

## Algoritmo de parecido para duplicados

Regla final (decisión del propietario del 02/12/2026, pregunta abierta 2). Parte pura en `src/helpers/businessDuplicateMatch.ts` (compartida con el cliente, sin imports de servidor) y SQL en `src/helpers/businessDuplicates.ts`, que la reexporta:
1. **Clasificar la entrada.** Dígitos ≥ 6 tras quitar no dígitos → modo teléfono. `usuario@dominio.tld` → modo email. Empieza con `@`, contiene `instagram.com/` o coincide con `^[a-z0-9._]{3,30}$` sin espacios y con `.` o `_` → modo Instagram (usuario normalizado con la regla existente de `instagramSearchSql`). Si no, modo nombre.
2. **Teléfono:** misma línea según `samePhone` de `src/helpers/phoneIdentity.ts`. En SQL: candidatos por `phoneSearchSql` sobre `telefono`, `whatsapp` del negocio y `phone` de sus personas no borradas, y confirmación con `samePhone` en el servidor → `score=100`, `reason='phone'` (teléfono del negocio o de una persona) o `reason='whatsapp'` (solo coincide el WhatsApp del negocio).
3. **Instagram:** usuario exactamente igual al de `perfil_instagram` normalizado → `score=100`, `reason='instagram'`.
4. **Email:** el email del negocio o de una de sus personas, sin espacios y sin distinguir mayúsculas → `score=100`, `reason='email'`.
5. **Nombre:** dos prefiltros unidos: `n(a.nombre) % n(q)` con `SET LOCAL pg_trgm.similarity_threshold = 0.3` (GIN de trigramas de la 032) y, para no perder errores de tipeo, abreviaturas ni otro orden, que alguna palabra significativa escrita aparezca por sus 3 primeras letras al comienzo de una palabra del nombre normalizado con ñ ≈ n (alcanza una: el criterio solo exige cubrir las palabras del nombre más corto). En SQL, primero los de la misma ciudad y, en el prefiltro por palabras, los que comparten más prefijos; cada consulta trae hasta 50. El trigrama `round(100 * similarity(...))` solo ordena las filas en SQL. **Puntaje de nombre** (`nameSimilarityScore`, 0–100, el «NN% parecido» de la pantalla): palabras en minúsculas, sin acentos, ñ ≈ n (solo acá; la búsqueda general mantiene ñ ≠ n), sin `de, del, la, las, el, los, y, e`, cortadas en todo lo que no es letra o número. Por palabra (`wordSimilarity`): igual 100, abreviatura o prefijo de 3+ letras 90, error de tipeo dentro del margen (0 hasta 3 letras, 1 hasta 6, 2 desde 7) `100 × (1 − distancia / largo de la más larga)`, si no 0; una palabra con números solo coincide consigo misma. Se promedian las palabras del nombre más corto emparejadas con palabras distintas del otro (el mejor emparejamiento, en cualquier orden) y se restan 5 puntos por palabra de más del nombre largo (máximo 20). Un nombre de una sola palabra contra uno más largo puntúa 0. Las filas que puntúan 0 no se listan. `nameMatch = puntaje ≥ NAME_BLOCK_SCORE` (constante única, fijada en 85 por el propietario el 2026-12-02).
6. Universo: `crm_accounts` con `deleted_at IS NULL AND merged_into_id IS NULL` (incluye archivados). El bloqueo se decide sobre todos los candidatos encontrados (con la ciudad del negocio nuevo) antes de cortar la lista. Hasta 10 candidatos: primero los que bloquean (un No contactar por teléfono o WhatsApp antes que el resto), después los otros fuertes (coincidencia exacta o nombre casi igual en otra ciudad), después por `score` e `id`; el negocio del que habla el mensaje siempre está en la lista.
7. **Bloqueo:** `blocked = existe candidato con reason IN ('phone','whatsapp','instagram','email') (cualquier ciudad), o con puntaje de nombre ≥ NAME_BLOCK_SCORE (nameMatch) y la misma ciudad normalizada que la del negocio a crear` (`DUPLICATE_BLOCK_REQUIRES_SAME_CITY = true`). Si todavía no se cargó la ciudad (paso 1), el parecido se muestra pero el bloqueo por nombre se evalúa al crear. El mensaje dice qué negocio (nombre, código, ciudad) y qué coincidió, nunca el nombre del otro vendedor.
8. El servidor recalcula al crear con nombre, teléfono, WhatsApp, Instagram y email finales y responde 409 `DUPLICATE_BLOCKED` si `blocked` y el actor no es admin con `confirmDuplicate:true`. El vendedor bloqueado (salvo por un No contactar con el mismo teléfono o WhatsApp) puede mandar «Es otro negocio, pedirle al admin» (`business_requests` `create_new`).

Tests unitarios (`businessDuplicates.spec.ts`) fijan los puntajes y, con 85, los casos contra «Cabañas del Río»: bloquean «cabanios del rio», «Cabañas Rio», «Rio Cabañas», «Cab. del Río», «cabanas del rio»; solo avisan «Cabañas del Sol», «Hotel del Río», «Cabañas Los Aromos». También ñ ≠ n en el score («Cañada» vs «Canada» no da 100) y teléfonos `03447-421180` y `+54 9 3447 42-1180` iguales.

## Rendimiento

- Mis negocios básico: una consulta con CTE sobre los negocios del responsable (índice `crm_accounts_owner_status`), `LATERAL` para último contacto (índices de la 072 y `crm_inbound_messages_account_received`), próxima tarea (`crm_tasks_account_pending`) y no leídos (`crm_communication_reads` PK). Conteos de chips en la misma consulta con `count(*) FILTER`. Objetivo: < 300 ms con 2.000 negocios por vendedor en el harness `scripts/perf/`.
- Proyección avanzada sin `leads`: elimina el `LEFT JOIN leads` actual, lo que reduce el costo.
- Inicio: una consulta por bloque, en paralelo (`Promise.all`), como `my_stats`.
- `scripts/perf/hot-queries.sql` y `scripts/perf/seed-synthetic.mjs` se actualizan sin `leads`; `EXPLAIN (ANALYZE, BUFFERS)` de las consultas nuevas en la descripción del PR de Fase 2.

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Deploy antes del paso de datos | La guardia de la 067 aborta; ninguna migración de la spec se aplica; el contenedor viejo sigue (Coolify). |
| Falla a mitad entre 068 y 072 con la app vieja detenida | Ventana de mantenimiento; la app vieja no corre sobre el esquema nuevo; corregir y redeployar, o restaurar respaldo. |
| Borrado de algo que se quería conservar | Dry run con conteos, OK escrito del propietario, respaldo verificado, transacción única con conteos esperados. |
| Cambio masivo (~260 archivos referencian `leads`/`lead_id`) | Fases encadenadas; criterio de cierre de Fase 6: `rg -i "lead_id|leadId|from leads|'leads'"` sin resultados fuera de migraciones viejas, tests de migraciones históricas y docs históricos. |
| Scripts viejos del user script siguen activos | `USERSCRIPT_MIN_VERSION=2.0.0` → 426 y aviso de actualización. |
| Vistas guardadas con columnas eliminadas | Sanitización al leer + aviso único. |
| Suite de navegador larga | Se reescribe por pantalla; CI corre la suite completa; localmente solo archivos puntuales (regla de memoria «no correr suites completas»). |
| Archivos > 500 líneas (`_index.tsx` 941) | Se reemplazan por páginas nuevas por debajo del límite. |

## Estrategia de pruebas

Regla local: correr solo archivos puntuales; las suites completas corren en CI.

**Unitarias (Vitest, junto al código):** `businessStatus.spec.ts` (tabla completa de transiciones y permisos), `communicationOutcome.spec.ts` (opciones, defaults, fechas con fin de mes y año, títulos), `businessDuplicates.spec.ts`, `notices.spec.ts` (preferencias), `appNavigation.spec.ts` (redirecciones y menús por rol), `vocabularyGuard.spec.ts`, `userGuideLabels.spec.ts`, componentes `RegisterCommunicationDialog.spec.tsx`, `BusinessStatusMenu.spec.tsx`, `PostponeTaskDialog.spec.tsx`, `NextTaskBanner.spec.tsx`, `MobileBusinessHeader.spec.tsx`. Se borran los specs de helpers eliminados (`stageSuggestion`, `businessManagement`, `closingAgreement`, `responseOutcome` si su helper se elimina, etc.).

**Integración (`scripts/test-*.ts|mjs`):**
- Nuevos: `test-spec111-migration.mjs` (replay < 067 en esquema aislado con fixtures → 067 falla con datos; tras vaciar actividad pasa; conversión de estados y verificado; triggers nuevos), `test-spec111-reset.mjs` (núcleo del script sobre esquema 066 aislado: ningún negocio borrado, Papelera/fusionado/archivado/cliente/verificado tras 067–074, historial conservado, mensajes de La Comarca legibles en la Historia, cero o dos «La Comarca» abortan, dry run sin cambios, conteos esperados distintos abortan, segunda corrida sin cambios), `test-register-communication.ts`, `test-business-status.ts` (reemplaza `test-business-state.ts`), `test-business-requests.ts`, `test-admin-review.ts`, `test-notices.ts`, `test-business-similar.ts`.
- Reescritos: `test-commercial.ts`, `test-work.ts`, `test-permissions.ts`, `test-communication.ts`, `test-communication-locks.ts`, `test-inbox.ts`, `test-search.ts`, `test-userscript.ts`, `test-instagram.ts`, `test-instagram-open-chat.ts`, `test-mcp.ts`, `test-my-stats.ts`, `test-inbound-*.ts`, `test-sales-material*.ts`, `test-data-quality.ts`, `test-business-history.ts`, `test-global-history.ts`, `test-business-reassignment.ts`, `test-usability.ts`, `seed-test.mjs`.
- Eliminados: `test-pipeline.ts`, `test-explicit-management.ts`, `test-business-state.ts`, `test-business-recovery.mjs`, `test-recovery-postgres.mjs`.
- Se conservan sin cambios los tests de migraciones históricas que replayan hasta una migración vieja en un esquema aislado (`test-*-migration.mjs`), porque validan archivos inmutables.

**Navegador (Playwright, `tests/browser/`):**
- Eliminar: `pipeline`, `explicit-management`, `archived-management-readonly`, `management-call`, `guided-results`, `requires-action-strip`, `reactivation-guidance`, `business-continuity-summary`, `pending-continuity`, `hoy-task-rows`, `first-steps`, `contextual-work`, `work-task-guidance`, `audit-followthrough`, `light-activity-log`.
- Reescribir contra pantallas nuevas: `seller-flow`, `commercial`, `business-status`, `business-list`, `business-cards`, `business-contact`, `mantine-contact`, `mantine-prompts`, `work`, `inbox`, `command-palette`, `permissions`, `dnc-permissions`, `contact-data-permission`, `mobile-dialogs`, `mobile-scroll-cues`, `visual-navigation`, `transversal-ui`, `usability`, `my-stats`, `guide`, `business-quick-create`, `dnc-phone-warning`, `business-row-actions`, `all-inline-badges`, `inline-business-badges`, `business-view-badges`, `commercial-history`, `actionable-toasts`, `delegated-contact`.
- Adaptar selectores (el resto): material, plantillas, auth, sesión, carga de rutas, búsqueda con acentos, clasificaciones, calidad de datos, vistas, columnas, papelera.
- Nuevos: `register-communication`, `business-status-transitions`, `verified-mark`, `add-business-duplicates`, `business-requests`, `admin-review-queue`, `tasks-postpone`, `tasks-admin-multi`, `notices`, `mobile-nav`, `mobile-ficha-sticky`, `configuration`, `material-social-admin`, `legacy-redirects`.

**CI (`.github/workflows/ci.yml` y `package.json`):** `test:pipeline` pasa a correr solo `test-pipeline-migration.mjs`; `test:managements`, solo `test-explicit-management-migration.mjs`; `test:business-state-migration` queda igual; se quita `test:business-state`; los scripts que combinan tests históricos con suites de app (`test:commercial`, `test:work`, `test:quality`, `test:communication`) conservan sus `*-migration.mjs` y cambian solo la parte de app; agregar `test:spec111` (migración + reset), `test:register-communication`, `test:business-status`, `test:business-requests`, `test:admin-review`, `test:notices`, `test:business-similar` después de `test:commercial`. El orden: migrate → seed → `test:spec111` → resto. `db:seed:test` sin gestiones.

## Fases y PRs encadenados

La Fase 0 (esta spec) va sola en un PR a `staging`. Las fases 1 a 7 no pueden quedar verdes por separado: la Fase 1 borra `leads` mientras la API y la UI todavía la usan. Por eso se implementan en **una sola rama de integración `feat/spec-111-redesign`** (desde `origin/staging`), con un commit o grupo de commits por fase como punto de control, y **un único PR a `staging`** abierto como borrador desde el principio, que se mergea solo cuando el CI completo está verde en el SHA exacto. Así `staging` nunca recibe un rediseño a medias y sigue promovible para otros arreglos. Nada llega a `main` hasta que el propietario lo pida, después de la Fase 7.

### Fase 0 — Documentación (este PR)

- **T-001** Spec 111 (`docs/crm-roadmap/111-rediseno-flujo-de-venta.md`). Sin tests.
- **T-002** `docs/decisiones.md`: sección «Spec 111 — sin gestiones (02/12/2026)» con D1–D24 resumidas; `docs/pendientes.md`: entrada de la spec 111 por fases.

### Fase 1 — Esquema y dominio

- **T-101** `migrations/067_spec111_drop_managements.sql`. Test: `scripts/test-spec111-migration.mjs` (guardia y caídas).
- **T-102** `migrations/068_spec111_business_status.sql`. Test: mismo script (conversión, CHECK, trigger de sincronía, journal con origen y `actor_role`).
- **T-103** `migrations/069_spec111_tasks_activities.sql`, `070_spec111_business_workflow.sql`, `071_spec111_sales_material_social.sql`. Test: mismo script (CHECKs, únicos parciales, guard de tareas generales).
- **T-104** `migrations/072_spec111_indexes.sql` tras verificar índices existentes. Test: `EXPLAIN` en `test-spec111-migration.mjs`.
- **T-105** `src/helpers/schema.tsx`: quitar `Leads`, `LeadNotes`, `LeadJournal`, columnas `leadId`, `sourceLeadId`, `reviewStatus`, `recontactAt`; agregar tablas y columnas nuevas. Test: `npm run typecheck`.
- **T-106** `src/helpers/businessStatus.ts` reescrito + `businessStatus.spec.ts`.
- **T-107** `src/helpers/communicationOutcome.ts` + spec.
- **T-108** `src/helpers/businessDuplicates.ts` + spec; `src/helpers/businessContactSummary.ts`.
- **T-109** `src/helpers/crmPermissions.ts` y `doNotContactPermission.ts` sin gestiones; mensajes nuevos sin «gestión». Tests: specs existentes actualizados.
- **T-110** `scripts/seed-test.mjs` sin gestiones, con negocios en todos los estados, tareas de cada `kind`, una venta pendiente, un pedido y un aviso. Test: `npm run db:seed:test` en base local desechable.

### Fase 2 — API

- **T-201** `business_communication_POST` + `src/helpers/registerCommunication.ts` + registro en `app.ts`. Test: `test-register-communication.ts`.
- **T-202** `business_status_POST`, `business_sale_POST`. Test: `test-business-status.ts`.
- **T-203** `business_verification_POST`, `business_notes_POST`, `business_timeline_GET` (reescritura de `businessHistoryServer.ts`). Tests: `test-business-status.ts`, `test-business-history.ts`.
- **T-204** `my_businesses_GET`, `home_GET`. Tests: `test-commercial.ts` (lista), `test-permissions.ts`.
- **T-205** `leads_GET.ts` + `businessTable.ts` sobre `crm_accounts`; snapshots `__sql_snapshots__/leads_GET` regenerados; sanitización de vistas guardadas. Tests: `leads_GET.sql.spec.ts`, `test-business-list-defaults.ts`, `test-business-column-groups.ts`.
- **T-206** `commercial.ts`/`.schema.ts`: acciones eliminadas, crear con parecido, `refer`, `dnc_record`, detalle nuevo. Test: `test-commercial.ts`.
- **T-207** `business_duplicate_check` con contrato nuevo. Test: `test-business-similar.ts`.
- **T-208** `business_requests`, `admin_review`. Tests: `test-business-requests.ts`, `test-admin-review.ts`.
- **T-209** `notices` + `src/helpers/notices.ts` y llamadas desde entrada, tareas, ventas, pedidos y asignación. Test: `test-notices.ts`.
- **T-210** `work.ts`/`.schema.ts`: tareas generales, multi-asignación, `task_postpone`. Test: `test-work.ts`.
- **T-211** Eliminar `pipeline.*`, `leads_POST`, `leads_save_POST`, `leads_quick_POST`, `leads_delete_POST`, `leads_restore_POST`, `leads_hard_delete_POST`, `lead_contact_POST`, `lead_notes_*` con sus schemas, specs y rutas de `app.ts`; `lead_journal_GET` + `globalHistoryServer.ts` sin tablas eliminadas. Test: `test-global-history.ts`, typecheck.
- **T-212** `search.ts`, `my_stats_GET.ts`, `analytics_GET.ts`, `settings_*`. Tests: `test-search.ts`, `test-my-stats.ts`.
- **T-213** `communication.ts`/`communicationService.ts`/`inboxQueries.ts`/`inbox_*`: sin `leadId`, acciones eliminadas. Tests: `test-communication.ts`, `test-communication-locks.ts`, `test-inbox.ts`, `test-communication-reads.ts`.
- **T-214** Material: `social`, `delete`, no enviables, descarga. Tests: `test-sales-material*.ts`.
- **T-215** `dataQualityService.ts` (fusión sin `leads` ni objeciones). Test: `test-data-quality.ts`.

### Fase 3 — UI de escritorio

- **T-301** Shell: `AppLayout.tsx`, `CrmResponsiveNavigation`, `appNavigation.ts`, `main.tsx` (rutas y redirecciones). Tests: `appNavigation.spec.ts`, `AppLayout.spec.tsx`.
- **T-302** Inicio (`home.tsx`, `NoticeList`). Test Playwright `notices`.
- **T-303** Mis negocios básico y avanzado (`business-list.tsx`, componentes de filtros). Tests: `business-list`, `business-cards` reescritos.
- **T-304** Ficha (`accounts.tsx`, `CommercialPanel.tsx` reescrito, `NextTaskBanner`, `BusinessTimeline`, `BusinessStatusMenu`, menú «…»). Test: `commercial`, `business-status-transitions`, `verified-mark`.
- **T-305** `RegisterCommunicationDialog` y conexión desde ficha, Bandeja, tareas y el «¿Cómo salió?» del composer; verificación con `rg` de acciones de comunicación en uso. Test: `register-communication`.
- **T-306** Agregar negocio (`business-new.tsx`). Test: `add-business-duplicates`, `business-requests`.
- **T-307** Ctrl+K (`AppCommandPalette.tsx`, `commandPalette.ts`). Test: `command-palette`.
- **T-308** Mis tareas lista/calendario/nueva/posponer (`tasks.tsx`, `PostponeTaskDialog`, `WorkEditor.tsx` simplificado). Tests: `work`, `tasks-postpone`, `tasks-admin-multi`.
- **T-309** Bandeja (`inbox.tsx`, `components/inbox/*`). Test: `inbox`.
- **T-310** Material vendedor/admin. Test: `material-social-admin` y suites de material adaptadas.
- **T-311** Ganancias: pestañas y texto del bono. Test: unit de la guía.
- **T-312** Configuración (`settings.tsx` nuevo) y Administración (`admin.tsx`, `AdminReviewQueue`, `admin-settings.tsx` = ex settings sin «Etapas y resultados»). Tests: `configuration`, `admin-review-queue`.
- **T-313** Eliminar componentes muertos: `Pipeline.tsx`, `PipelineBoard.tsx`, `LeadDetailDialog.tsx`, `SalesJourney.tsx`, `NextWork.tsx`, `Today*`, `ResponseRecordDialog.tsx`, `TaskContactDialog.tsx`, `pages/sale.tsx`, `pages/_index.tsx`, `pages/my-day.tsx`, `pages/reactivation.tsx` y sus specs y estilos. Test: typecheck + `npm test` puntual.

### Fase 4 — Celular

- **T-401** `MobileBottomNav` y «Más». Test: `mobile-nav`.
- **T-402** Mis negocios celular + hoja de filtros (M2, M3).
- **T-403** Ficha celular A → B con encabezado compacto, pestañas fijas y barra de acciones (`MobileBusinessHeader`). Test: `mobile-ficha-sticky`.
- **T-404** Registrar comunicación, cambiar estado, tareas, nueva tarea, Bandeja/conversación y agregar negocio en celular (M5–M11). Tests: `mobile-dialogs`, `mobile-scroll-cues` reescritos.

### Fase 5 — Integraciones

- **T-501** User script v2: `userscript/src/api.ts`, `compose.ts`, `badges*.ts`, `instagramApp/*`, `version.ts`; servidor `userscript.ts`, `userscriptWhatsappTemplates.ts`, `userscriptInstagramTemplates.ts`, `userscriptInstagram*.ts`, `userscriptPure.ts`. Tests: `test-userscript.ts`, `test-instagram*.ts`, specs del script, `verify-userscript-build.mjs`.
- **T-502** MCP: `routes.ts`, `readTools.ts`, `agendaTools.ts`, `data.ts`, `contracts.ts`, `requiredTables.mjs`, `scripts/provision-mcp-reader.mjs`. Test: `test-mcp.ts`, specs MCP.
- **T-503** Entrada email/Instagram sin gestión. Tests: `test-inbound-*.ts`.
- **T-504** Vocabulario, guardia, `user-guide.json`, `docs/guia-de-uso.md` regenerado, Ayuda. Tests: `vocabularyGuard.spec.ts`, `userGuideLabels.spec.ts`, `guide`.

### Fase 6 — Limpieza, tests y docs

- **T-601** Eliminar scripts legados: `scripts/import-data.mjs`, `migrate-floot-snapshot.mjs`, `recover-business-metadata.mjs`, `lib/recover-business-metadata.mjs`, `audit-management-cleanup.mjs`, `lib/audit-management-cleanup.mjs`, `business-state-preflight.mjs`, `communication-sequence-preflight.mjs` y sus entradas de `package.json` (`db:import`, `db:recover:businesses` y relacionadas).
- **T-602** Playwright: eliminar y reescribir según la lista; CI y `package.json` según §Estrategia de pruebas.
- **T-603** `scripts/perf/` sin `leads`.
- **T-604** Barrido `rg -i "lead_id|leadId|from leads|'leads'|gesti[oó]n"` en `src/`, `scripts/` (salvo tests de migraciones históricas), `userscript/src/`, `tests/`; cero resultados o justificados en el PR.
- **T-605** Docs: `AGENTS.md` (modelo de dominio sin gestiones), `docs/mapa-tecnico.md`, `docs/decisiones.md`, `docs/estado-desarrollo.md`, `docs/pendientes.md`, `docs/crm-mcp.md`, `docs/desarrollo-local.md` (recrear la base local: la guardia de la 067 exige base limpia).

### Fase 7 — Runbook de datos de producción

- **T-701** `scripts/lib/spec111Reset.mjs` + `scripts/spec111-reset-production-data.mjs` (dry run por defecto). Test: `test-spec111-reset.mjs`.
- **T-702** `docs/spec111-runbook-datos-produccion.md` con pasos, respaldo, consultas y rollback.
- **T-703** (operador, con OK del propietario; ningún agente) ejecución en producción y merge `staging` → `main` cuando el propietario lo pida.

## Notas de revisión interna (preguntas abiertas)

Mientras el propietario no responda, la implementación avanza con estos valores provisorios, fáciles de cambiar: 1) clientes filtrados → Cliente (solo afecta el script de datos de la Fase 7); 3) archivar solo admin; 4) avisos arriba de «Tus números». La 2 ya está respondida.

1. **Clientes entre los filtrados.** D7 dice que los filtrados pasan a Nuevo. Si alguno tiene `is_client=true`, la 068 lo convierte a Cliente para no perder ese dato. ¿Confirmás Cliente, o todos a Nuevo? (El dry run mostrará `keep_clients`.)
2. **Mismo nombre en otra ciudad.** **Respondida (02/12/2026).** El nombre bloquea solo si es casi igual palabra por palabra y está en la misma ciudad; teléfono, WhatsApp, Instagram y email iguales bloquean en cualquier ciudad. El vendedor bloqueado tiene «Es otro negocio, pedirle al admin» y el mensaje dice qué negocio y qué coincidió. Detalle en §Algoritmo de parecido y `docs/decisiones.md`.
3. **Archivar para el vendedor.** Hoy el responsable puede archivar su negocio. Esta spec lo deja solo para admin y le da al vendedor «Avisar que no existe». ¿Confirmás?
4. **Dónde se ven los avisos.** El mockup de Inicio no tiene un bloque de avisos; la spec lo pone arriba de «Tus números», solo cuando hay sin leer. ¿Te sirve ahí?

## Historial de revisión

- 02/12/2026: borrador inicial a partir de las decisiones del propietario, los mockups aprobados y la lectura del código de `staging` (migraciones 001–066, endpoints, helpers, script y MCP).
- 02/12/2026: respondida la pregunta abierta 2 (duplicados en «Agregar negocio»): nombre casi igual palabra por palabra solo en la misma ciudad, teléfono / WhatsApp / Instagram / email en cualquier ciudad, mensaje con el motivo y «Es otro negocio, pedirle al admin» (migración 073).
- 02/12/2026: decisiones del propietario sobre «Derivar al admin» (dos modos, ayuda y pase, con la migración 077 `referral_mode`) y sobre la reasignación (todas las tareas pendientes del responsable anterior siguen al negocio). HU-15, §Casos borde y §Matriz de permisos actualizados.
- 02/12/2026: Duplicados recuerda los pares «No son duplicados» (migración 078) y «Contacto reciente» cuenta las comunicaciones registradas (decisiones del propietario).
