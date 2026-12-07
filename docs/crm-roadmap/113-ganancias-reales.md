# Spec 113 — Ganancias reales: integración con Hospeda, vínculo de clientes y «Mis ganancias»

Estado: **borrador para aprobación** (04/12/2026). Continúa la spec 110 (simulador, MVP en producción). El contrato con la plataforma Hospeda está en [`113-contrato-hospeda.md`](113-contrato-hospeda.md); Hospeda lo implementa con su propio proceso (Linear `HOS`). Esta spec cubre solo el CRM.

## Problema

Los vendedores ven en el simulador cuánto *podrían* ganar, pero no cuánto *están* ganando. Los cobros reales viven en la plataforma Hospeda (otro producto, otra base): pruebas gratis, suscripciones, pagos, subas y devoluciones. El CRM no los conoce, no sabe qué cliente de Hospeda es qué negocio y no tiene forma de decidir si una venta es mérito de un vendedor. Que un negocio tenga responsable y pague en Hospeda no prueba que el vendedor lo vendió: el cliente pudo entrar solo.

## Objetivos

1. Recibir los eventos de Hospeda (push firmado + feed de recuperación) y guardarlos de forma idempotente.
2. Sugerirle al admin qué negocio del CRM corresponde a cada cliente de Hospeda (usuario + vertical). **Nunca vincular solo.**
3. Una pantalla de admin donde, viendo la actividad del negocio en el CRM, confirma en un paso: el vínculo, si la venta cuenta para un vendedor y para cuál, y la base de comisión del cliente.
4. Estado nuevo **«En prueba»** y transiciones automáticas desde Hospeda (primer pago → Cliente; prueba vencida sin pago → Interesado + tarea).
5. Calcular las ganancias reales de cada vendedor con las reglas de la spec 110 más las del plan anual, y mostrarlas en **Ganancias → Mis ganancias**.
6. Decisiones del admin por caso: base de comisión (lista o cobrado) y descontar o no una devolución.
7. **Planes y precios desde Hospeda:** el simulador y la guía de ganancias muestran el catálogo vigente de Hospeda en vez de precios fijos en el CRM.
8. **Liquidación:** el admin anota los pagos hechos a cada vendedor (fecha, monto, nota) y el vendedor los ve detallados en Mis ganancias, con su saldo.

## No objetivos

- Comandos CRM → Hospeda (fase siguiente; el contrato los deja previstos).
- Exportar liquidaciones o integrarlas con un sistema de pagos.
- Ganancias de partners: se reciben y vinculan, pero no generan renglones hasta que el propietario defina sus reglas (decisión P1).
- Mostrar ingresos de Hospeda (D6 de la 110): el vendedor ve solo lo suyo; los montos cobrados al cliente se guardan para calcular y no se muestran a vendedores.
- Vista de equipo para vendedores.
- Cambiar el simulador ni sus reglas.

## Decisiones del propietario (04/12/2026)

- **I1. Integración por API con eventos** (no lectura de la base de Hospeda ni carga manual). Del lado de Hospeda, genérica y reutilizable.
- **I2. Vínculo sugerido, confirmación siempre humana.** El CRM sugiere por teléfono, email, nombre y ciudad; el admin confirma. Ni siquiera una coincidencia exacta se confirma sola. Descartados: código por vendedor, link de registro personalizado y reclamo del vendedor (no se le suma trabajo a nadie).
- **I3. Atribución separada del vínculo.** En la misma pantalla el admin decide si la venta cuenta para un vendedor (y cuál) o si «no es venta de un vendedor». Se le muestra la actividad del negocio en el CRM para decidir.
- **I4. Unificación con la confirmación de venta de la 111.** «Vendido · por confirmar» pasa a significar «el vendedor dice que lo vendió; esperamos que aparezca en Hospeda». La confirmación del vínculo resuelve esa venta pendiente.
- **I5. Estado «En prueba»** entre «Vendido · por confirmar» y «Cliente». Al confirmar el vínculo de un cliente en prueba, el negocio pasa a En prueba.
- **I6. Primer pago → Cliente automático**, en la Historia como cambio automático con causa «Primer pago en Hospeda».
- **I7. Prueba vencida sin pago →** el negocio vuelve a «Interesado» y el vendedor atribuido recibe la tarea «Se le terminó la prueba sin pagar: contactalo».
- **I8. Cliente que entró solo:** se vincula con «no es venta de un vendedor»; pasa por En prueba y Cliente igual; no genera ganancias.
- **R1. Verticales:** `accommodation` → Alojamiento, `venue` → Gastronomía («Comer y salir» en el simulador), `experience` → Experiencias, `partner` también genera ganancias aunque hoy el CRM no trabaja partners; `tourist` no genera.
- **R2. Base de comisión elegible por el admin en cada cliente:** precio de lista (por defecto) o lo efectivamente cobrado.
- **R3. Plan anual:** el vendedor cobra una mensualidad del mismo plan (Básico anual: el cliente paga 180.000, el vendedor 18.000), en dos tramos del 50% como el mensual; cuenta para el bono por cantidad solo en la tanda del mes de la venta, y para el bono por continuidad a los 6 meses, calculado sobre la mensualidad del plan equivalente.
- **R4.** Los pagos manuales cuentan igual que los de tarjeta.
- **R5. Devoluciones y contracargos:** el admin elige en cada caso si se descuenta al vendedor.
- **R6.** Meses gratis por cortesía o promo no son pagos: no generan comisión.
- **R7.** Una baja de plan no quita lo ganado; los pagos siguientes comisionan sobre el plan nuevo. La suba sigue D2 (cuenta solo si el admin la marca como provocada por el vendedor).
- **P1 (04/12).** Partner: sus reglas se definen después. Mientras tanto, sus eventos se guardan y se pueden vincular, sin generar ganancias.
- **P2 (04/12). Fecha de corte:** ningún vendedor vendió todavía; cuentan los pagos acreditados desde la activación en producción (`HOSPEDA_EARNINGS_START_DATE`, fecha del deploy que prende la integración). Lo anterior se guarda y se vincula, sin ganancias.
- **P4 (04/12).** Complemento y suba se pagan en el mes del primer pago del complemento o del plan nuevo.
- **P5 (04/12).** Las renovaciones de ciclos largos (año 2 del anual, etc.) no generan ganancia.
- **P6 (04/12). Liquidación:** el admin anota fecha y monto de cada pago al vendedor; queda detallado en la página de ganancias.
- **P7 (04/12). Catálogo:** el contrato expone planes y precios vigentes; el simulador y la guía los usan en vez de los precios fijos.
- **P8 (04/12). Otros ciclos:** hoy Hospeda vende mensual y anual, pero el CRM queda preparado para bimestral, trimestral, semestral o cualquier ciclo de más de un mes, con la misma lógica que el anual (una mensualidad en 50/50, cuenta para el bono en la tanda de su primer pago, continuidad en el pago que cubre el sexto mes).
- **P9 (04/12). Alcance del descuento por devolución:** se descuenta todo lo que generó ese pago (pago 1: tramo 1 y ficha; pago 2: tramo 2; pago que cubre el sexto mes: continuidad; ciclo largo devuelto entero: tramos 1 y 2 y continuidad). Proporcional si la devolución es parcial. Excepción: si se devuelve **entero el primer pago**, el cliente sale de las ganancias: se compensan todos sus renglones y se recalcula el bono por cantidad de su tanda sin él (renglón negativo si baja de tramo). Como en R5, el admin confirma el descuento; nada se aplica solo.
- **P10 (04/12). Pruebas viejas al vincular:** si al confirmar un vínculo la prueba venció hace más de 30 días sin pago, el negocio no cambia de estado ni se crea tarea; una venta pendiente igual se resuelve (rechazada, sin tarea de retomar). Hasta 30 días: Interesado + tarea (I7).
- **P11 (04/12). Atribución:** la venta solo se puede atribuir a vendedores activos, nunca a admins.
- **P12 (05/12). Suba antes del pago 2:** si el plan sube antes del pago 2, el pago 2 se calcula sobre el plan del pago 1; la suba solo paga si el admin marca que la provocó el vendedor. La baja sigue R7.
- **P13 (05/12). Cliente que vuelve:** una cadena nueva después de una baja (no un cambio de plan) aparece en «Para decidir». Si el admin marca que la vuelta la provocó el vendedor, cuenta como venta nueva (pago 1, pago 2, continuidad, tanda del mes del nuevo primer pago; la ficha no se repite). Si no, no genera nada.
- **P14 (05/12). Primer pago devuelto y pagado de nuevo:** el nuevo pago cuenta como pago 1; el cliente vuelve a las ganancias en la tanda del mes de ese pago.
- **P15 (05/12). Contracargo revertido:** si Hospeda gana el contracargo (evento `payment.chargeback_reversed`) y el admin lo había descontado, el descuento se deshace solo y el vendedor lo recupera; si no se había descontado, no pasa nada. Un contracargo revertido deja de estar pendiente en «Para decidir» y nunca es una decisión nueva.
- **P3 (04/12). Bono por cantidad:** la tanda se cuenta en el mes en que los clientes contratan (primer pago) y se paga en el tercer mes, aunque después algún cliente deje de pagar.
- Vigentes de la 110: D1 (bono por continuidad sobre el precio original del plan), D2, D3 (ficha completa solo con marca del admin), D4 (sin pago 1 no hay nada), D6, D7.

## Flujo

```
Vendedor registra «Vendido» ─► Vendido · por confirmar (espera Hospeda)
                                         │
Hospeda: user/listing + trial.started ─► sugerencia en «Clientes de Hospeda» (admin)
                                         │  admin confirma vínculo + atribución + base
                                         ▼
                                    En prueba ──trial.ended(expired) sin pago──► Interesado + tarea al vendedor
                                         │
                       payment.credited (sequence 1)
                                         ▼
                                      Cliente  (automático)
```

- Si llega `payment.credited` de un cliente **sin vínculo confirmado**, el evento se guarda y se calcula todo recién cuando el admin confirma (retroactivo, sin perder nada).
- Si el admin confirma un vínculo cuando el cliente ya pagó, el negocio pasa directo a Cliente.
- Si la venta pendiente del vendedor existe y el admin elige «no es venta de un vendedor» u otro vendedor, la venta pendiente se rechaza con el motivo «Hospeda: atribuida a otro / sin vendedor» (sin crear tarea de retomar, porque el negocio sigue a En prueba/Cliente).
- **Casos borde del estado:**
  - `trial.ended(converted)` sin pago (la suscripción queda pendiente o se rechaza el cobro): sigue En prueba hasta que llegue el pago o `subscription.status_changed` a `ABANDONED`, `CANCELLED` o `CHARGE_DECLINED` sin ningún pago; ahí aplica I7.
  - Suscripción cancelada durante la prueba: no cambia nada hasta que la prueba termina; al terminar sin pago, I7.
  - Prueba vencida antes de que el admin vincule: al confirmar, el negocio va a Interesado con la tarea (I7), salvo que ya haya pago (→ Cliente).
  - Sin prueba (partners, o pago directo): al confirmar sin pago el negocio no cambia de estado; con el primer pago → Cliente.
  - Vínculo movido de un negocio a otro: el negocio nuevo toma el estado que corresponde; el viejo **no cambia solo**: la pantalla avisa y ofrece cambiar su estado en el mismo paso.
  - Un dueño de Hospeda con dos negocios del CRM en la misma vertical (p. ej., dos alojamientos): Hospeda tiene una sola suscripción por usuario y vertical, así que se vincula uno solo; el otro se puede anotar en la nota del vínculo. Limitación conocida.
  - «En prueba» bloquea al vendedor igual que «Vendido · por confirmar» y «Cliente» (`isSellerLockedStatus` y `allowedOutcomes` suman `trial`): no puede registrar otra venta ni sacarlo de ese estado.
- **Venta pendiente:** función nueva `resolveSaleFromHospedaLink` en `businessWorkflow.ts` (no se reusa `decideSale`, que confirma hacia Cliente y exige fecha de retomar): confirma la venta hacia el estado que corresponde (En prueba/Cliente) o la rechaza sin crear tarea de retomar.
- La revisión de ventas pendientes de la 111 sigue mostrando la venta como «Esperando Hospeda». El admin la puede **rechazar** como hoy (el vendedor dijo que vendió y no es cierto); **confirmarla** solo se hace al vincular.

## Arquitectura

### Recepción de eventos

- `POST /_api/integrations/hospeda/events` (`src/endpoints/hospedaEvents.ts`, registrado en `src/server/app.ts`). Sin sesión.
  - Verifica `X-Hospeda-Signature` (HMAC-SHA256 de `timestamp.rawBody`, patrón `verifyInstagramSignature`), acepta cualquiera de las firmas `v1=` del header, rechaza timestamps fuera de ±5 min. Comparación en tiempo constante.
  - Sin configuración (`HOSPEDA_WEBHOOK_SECRET` vacío) → 503. Firma inválida → 401. No JSON → 415. Más de 256 KiB → 413. Sobre inválido (Zod) → 400 y se loguea el tipo, nunca el cuerpo.
  - Inserta en `hospeda_events` con `ON CONFLICT (event_id) DO NOTHING` y responde **200 rápido**; el procesamiento corre después (mismo proceso, cola en base: `processed_at IS NULL`).
- **Pull de recuperación:** un timer del servidor (patrón del timer existente en `src/server/index.ts`) cada 5 min pide `GET {HOSPEDA_API_URL}/api/v1/integrations/events?after=<último seq>` con `HOSPEDA_INTEGRATION_KEY` hasta `hasMore = false`. Guarda el cursor en `hospeda_sync_state`. El mismo camino sirve para la carga histórica.
- **Cursor con ventana.** Además del mecanismo seguro que implemente Hospeda, cada pull relee desde `last_seq - 500` y deduplica por `event_id` y `naturalKey`.
- **Procesador:** toma eventos sin procesar en orden de `seq`, con `pg_advisory_xact_lock` para que haya uno solo a la vez. Cada evento se procesa en su transacción. Un error deja `process_error` y no frena a los siguientes de otro sujeto; los del mismo sujeto esperan (orden por sujeto). Excepción (07/12): un evento histórico solo espera a históricos anteriores de su sujeto y a un `account.closed` en vivo pendiente; un crédito nuevo da intentos nuevos a los eventos de su sujeto que lo esperaban. Reintenta con backoff; tras 10 fallos queda visible en diagnósticos con dos acciones de admin: **reprocesar** y **saltear** (queda registrado quién y por qué).
- **El orden de llegada no decide el estado.** Las proyecciones (`hospeda_clients`, pagos) se actualizan por `occurred_at` y por hecho (`naturalKey`), no por `seq`: un evento viejo que llega tarde no pisa un estado más nuevo (p. ej., un `trial.started` histórico no devuelve a En prueba a un cliente que ya pagó).
- **Eventos históricos (`historical: true`):** solo actualizan proyecciones y libro de pagos. **No** crean tareas, avisos ni transiciones automáticas de estado. El estado del negocio se fija cuando el admin confirma el vínculo, a partir de la proyección actual.

### Datos (migraciones 079+)

- `hospeda_events`: `event_id` uuid PK, `seq` bigint único, `type`, `version`, `occurred_at`, `historical`, `subject_user_id`, `subject_vertical`, `data` jsonb, `received_via` (`push`|`pull`), `received_at`, `processed_at`, `process_error`, `attempts`.
- `hospeda_sync_state`: `last_seq`, `last_pull_at`, `last_error`.
- `hospeda_users`: proyección por `user_id` (email, nombres, teléfonos, ciudad, `closed`).
- `hospeda_listings`: proyección por `listing_id` (vertical, owner, nombre, ciudad, contacto, estado, `public_url`).
- `hospeda_clients`: un cliente = `(user_id, vertical)`. Estado de prueba (`trial_status`, `trial_ends_at`), cadena y plan vigentes (`chain_id`, `plan_slug`, `billing_cycle`, `monthly_list_amount`), `first_payment_at`, `subscription_status`.
- `hospeda_payments`: un renglón por `creditId`, con `sequence`, `kind`, `subscription_class`, ciclo y `cycle_months`, montos de lista y cobrado, `credited_at`, `released_at` (por `payment.released`) y `refunded_amount`. Las reglas usan solo créditos no liberados.
- `hospeda_links`: `(user_id, vertical)` único → `account_id`; `status` (`suggested`, `confirmed`, `dismissed`), `candidates` jsonb (snapshot de la sugerencia), `attribution` (`seller`|`none`), `seller_email`, `commission_base` (`list`|`charged`), marcas `ficha_completa`, decisiones de complemento y suba (tablas hijas `hospeda_link_marks`), `decided_by_email`, `decided_at`, `note`. Un negocio puede tener varios vínculos (p. ej., alojamiento y gastronomía del mismo dueño).
- `seller_earnings`: libro de ganancias **devengadas**. `seller_email`, `account_id`, `user_id`, `vertical`, `concept` (`payment1`, `payment2`, `ficha`, `quantity`, `complement`, `continuity`, `upgrade`, `clawback`), `amount` (pesos enteros, puede ser negativo en `clawback`), `earned_month` (`YYYY-MM`, mes en Argentina), `source_key` (clave determinística del hecho que lo genera: p. ej. `payment1:<user>:<vertical>`, `quantity:<seller>:<batch>:<tier>`, `clawback:<refundId>:<concept>`), `batch_month`, `retroactive` (bool), `created_at`. **Append-only:** nunca se borra ni se anula un renglón; las correcciones son renglones compensatorios. Único por `(seller_email, source_key)` para que reprocesar no duplique.
- **Datos personales:** `hospeda_events.data` de `user.*` y `listing.*` se vacía a los 400 días (se conservan tipo, sujeto y fechas). Al recibir `account.closed` se seudonimizan `hospeda_users`, `hospeda_listings`, los `candidates` guardados y el `data` crudo de sus eventos. Solo admins leen estas tablas.
- Estado: migración que agrega `trial` a `crm_accounts_status_check`, ajusta `crm_account_status_sync` (En prueba no es cliente) y agrega el origen `hospeda` a `crm.state_change_origin` y al timeline.
- `crm_tasks.kind`: agrega `trial_ended`. `crm_notices.kind`: agrega `hospeda_link_decided` y `payout_recorded` (aviso al vendedor cuando se le atribuye una venta).

### Sugerencias de vínculo

- Al procesar `trial.started`, `subscription.created` (PRINCIPAL) o `payment.credited` de un `(user, vertical)` sin vínculo, se crea/actualiza un `hospeda_links` `suggested`.
- Candidatos: `findSimilarBusinesses` con un actor admin del sistema, alimentado con el nombre de la ficha y del usuario, todos los teléfonos (usuario y ficha), email(s) y ciudad. Se guardan hasta 5 candidatos con `score` y motivos. Se suma un bono a los negocios en «Vendido · por confirmar» y a los que tienen la vertical correspondiente.
- La sugerencia nunca se confirma sola, aunque haya un único candidato con teléfono y email exactos (I2).
- Si `user.updated`/`listing.updated` cambian los datos, se recalculan los candidatos de los `suggested`.

### Pantalla «Clientes de Hospeda» (admin)

- Ruta `/admin/hospeda` (`AdminRoute`), entrada en la navegación de admin con contador de pendientes. Tres pestañas: **Por vincular**, **Para decidir** (devoluciones, complementos, subas) y **Vinculados**.
- **Por vincular**, por cliente: nombre de la ficha, vertical, plan y ciclo, ciudad, contacto, estado de prueba o primer pago, y la lista de candidatos con su motivo. Al elegir un candidato se abre el panel del negocio:
  - responsable actual, estado, venta pendiente (quién y cuándo registró «Vendido»), últimas comunicaciones (canal, fecha, quién, resultado), tareas, cambios de responsable y fecha de alta. Reusa la Historia (`businessHistoryServer.ts`).
- Decisión en un solo envío: negocio elegido (o «buscar otro negocio» por nombre/H-número, o «no está en el CRM»), atribución (vendedor sugerido = responsable actual, editable; o «no es venta de un vendedor»), base de comisión (lista por defecto), ficha completa (sí/no), nota opcional.
  - «No está en el CRM» crea el negocio desde los datos de Hospeda (con la lógica de alta y duplicados existente) y lo vincula.
  - «Descartar» (`dismissed`) para cuentas de prueba internas o basura; reversible.
- **Para decidir:**
  - `payment.refunded` de un pago que generó ganancias → «¿Descontar al vendedor?» Sí crea un `clawback` negativo en el mes actual por lo devengado de ese pago (proporcional si es parcial); No lo deja registrado como decidido.
  - Un complemento nuevo (`subscription.created` COMPLEMENTO) o una suba (`subscription.plan_changed` upgrade) de un cliente atribuido → «¿Lo provocó el vendedor?».
- **Vinculados:** buscador y filtro por vendedor; permite corregir atribución, base y marcas. Cada corrección recalcula y queda en el journal del negocio.
- Permisos: todo admin. Las acciones se validan en el servidor con `assertAdmin`.

### Reglas de cálculo reales

Solo cuentan clientes con vínculo confirmado y atribución `seller`, de verticales distintas de partner y tourist (P1), con pagos acreditados desde `HOSPEDA_EARNINGS_START_DATE` (P2), pagos de la suscripción **PRINCIPAL** (`subscriptionClass`) con `kind = 'period'` y créditos no liberados. Los complementos se tratan aparte (regla `complement`). Tasas, tramos e hitos salen de `earningsPolicy.ts` (`EARNINGS_RATES`, `QUANTITY_TIERS`, `CONTINUITY_PAYMENT`, `QUANTITY_PAYMENT`). La tabla de tarifas del simulador **no** se usa para reales: la mensualidad sale de Hospeda, así partner funciona sin tabla propia.

**Mensualidad del cliente** (pesos enteros):
- Base lista (por defecto): `monthlyListAmountMinor / 100` del plan del período.
- Base cobrado: lo cobrado en ese pago mensualizado (`chargedAmountMinor / 100 / cycleMonths`).
- Redondeo: a peso, mitad hacia arriba. El tramo del 50% del pago 1 se redondea y el del pago 2 es la mensualidad menos el tramo 1, para que la suma sea exacta.
- Continuidad (D1): sobre la mensualidad del **plan original** (lista del primer plan de la cadena, o lo cobrado en el pago 1 si la base es cobrado).

**Pagos mensuales** (`cycleMonths = 1`; el número de pago es `sequence`):
- `payment1`: 50% en el mes del pago 1.
- `payment2`: 50% en el mes del pago 2.
- `ficha`: una mensualidad con el pago 1, si el admin marcó ficha completa (D3).
- `continuity`: 30% en el mes del pago 6.

**Ciclos de más de un mes** (R3 y P8: anual, y con la misma lógica bimestral, trimestral, semestral o cualquier ciclo futuro; el motor decide solo por `cycleMonths`, nunca por el nombre del ciclo): el primer pago cuenta como pagos 1 a `cycleMonths`:
- `payment1` en el mes del pago y `payment2` en el mes siguiente.
- Cuenta para el bono por cantidad en la tanda del mes de su primer pago, igual que un mensual (Q3).
- `continuity` en el mes `pago + 5` (sexto mes cubierto), si el sexto mes queda dentro de lo pagado. Si no (trimestral), en el mes del pago que cubre el sexto mes.
- Las renovaciones (`sequence ≥ 2` de un ciclo largo) no generan nada (P5): el motor decide por **mes cubierto equivalente**, nunca por `sequence` crudo.
- Cambio de mensual a anual (o al revés) en la misma cadena: los meses cubiertos se cuentan seguidos; cada hito se paga una sola vez.

**Bono por cantidad (Q3, Q8):** se calcula por `(vendedor, tanda)`, separado del motor por cliente, porque depende de todos los clientes de esa tanda. La **tanda** es el mes (Argentina) del primer pago acreditado del cliente, es decir, el mes en que contrata. El **conteo** se hace en ese mes: cuenta los clientes distintos de la tanda que hicieron su pago 1, sin importar si después siguen pagando. El bono se **paga** en el mes `tanda + 2` (el mes del pago 3 de un cliente mensual), haya o no pago 3 de cada cliente. Un cliente cuyo vínculo se confirma tarde suma a su tanda y genera la diferencia de tramo con `retroactive = true`, según la regla de correcciones. Renglones con `source_key = quantity:u<users.id>:<tanda>:<tramo>` (clave estable del vendedor: un cambio de email no genera ruido); el total de una tanda es el de su mayor tramo (no acumulativo).

**Complemento y suba:** una mensualidad del complemento o del plan nuevo cuando el admin la marca como provocada por el vendedor (D2, R7), en el mes del primer pago del complemento o del plan nuevo (P4).

**Devoluciones (R5):** al llegar `payment.refunded` de un pago que generó ganancias, el admin decide. Si descuenta, se crean renglones `clawback` negativos en el mes actual por los conceptos de ese pago (alcance según P9), proporcionales si la devolución es parcial, con `source_key = clawback:<refundId>:<concept>` (varias devoluciones parciales del mismo pago no chocan). Nada se descuenta solo.

**Correcciones y retroactivos (un solo criterio):** el libro es devengado y append-only. Todo renglón que se genera tarde (vínculo confirmado después de los pagos, cambio de atribución, de base o de marcas) cae en `max(mes del hecho, mes actual)` con `retroactive = true`. Si una corrección le saca algo a un vendedor, se le crea un renglón compensatorio negativo en el mes actual; los meses pasados no se tocan. Al reatribuir, se recalcula el bono por cantidad de las tandas afectadas de **los dos** vendedores.

**Motor:** puro y nuevo en `src/helpers/earningsReal.ts` (RO-RO), en dos funciones:
- `clientEarnings`: recibe el historial de un cliente (pagos, prueba y decisiones del admin) y devuelve los renglones que le corresponden, sin el bono por cantidad.
- `batchQuantityEarnings`: recibe los clientes de una tanda de un vendedor y devuelve los renglones del bono.

El procesador compara lo que devuelve el motor con lo guardado y agrega solo la diferencia, como renglones nuevos o compensatorios. Así cualquier cliente o tanda se puede recalcular en cualquier momento.

### Catálogo de planes y precios

- El servidor del CRM lee `GET {HOSPEDA_API_URL}/api/v1/integrations/catalog` (con `ETag`) al arrancar, cada 6 h y al recibir `catalog.changed`, y guarda la última versión válida en `hospeda_catalog` (jsonb + `fetched_at`).
- `GET /_api/earnings/catalog` (todo usuario logueado) devuelve las verticales que el CRM muestra (Alojamiento, Gastronomía/«Comer y salir», Experiencias; partner y tourist no) con sus planes, precio mensual y complementos, más `fetchedAt`.
- El simulador y la guía usan ese catálogo para las tarifas y el texto de la tabla de planes. Si nunca se pudo leer (integración apagada o caída desde el arranque), usan `earningsPolicy.ts` como respaldo y muestran «Precios de referencia del {FEES_CHECKED_ON}». Si la última lectura tiene más de 24 h, muestran «Precios al {fecha}».
- El motor del simulador pasa a recibir las tarifas por parámetro (hoy las lee de `EARNINGS_PRICES`). Las pruebas de paridad con el PDF siguen usando las tarifas fijas como fixture: el criterio de la 110 se mantiene contra esos precios.
- Un plan nuevo en Hospeda aparece en el simulador sin cambiar código. Las celdas del simulador dejan de ser fijas 3 × 3 y se arman desde el catálogo (vertical × plan, ordenadas por `rank`). Los slugs de Hospeda son por vertical (`owner-basico`, `venue-basico`, `experience-basico`…), así que los planes de distintas verticales se comparan solo por **posición** (1.º, 2.º, 3.º por `rank`). Los presets del PDF se aplican por posición (1.º → Básico, 2.º → Profesional, 3.º → Premium del PDF) cuando las tres verticales tienen al menos tres planes, y se ocultan si no. El nombre que se muestra es el del plan sin la vertical delante («Comer y salir Básico» → «Básico»).

### Liquidación

- Tabla `seller_payouts`: `id`, `seller_email`, `paid_on` (fecha), `amount` (pesos enteros > 0), `note`, `created_by_email`, `created_at`, `voided_at`, `voided_by_email`, `void_reason`. Un pago anotado por error se anula con motivo; no se borra.
- Admin: en «Clientes de Hospeda → Ganancias», por vendedor: ganado por mes, pagos anotados y saldo (ganado − pagado). Botón «Anotar pago» (fecha, monto, nota).
- Vendedor, en Mis ganancias: lista de pagos recibidos (fecha, monto, nota) y saldo a cobrar. Aviso al vendedor cuando se le anota un pago (`crm_notices.kind` `payout_recorded`).
- Los pagos no se asignan a meses ni a renglones: el saldo es la diferencia simple.

**Implementación (fase 2b, 05/12/2026).** Migración `082_catalog_payouts.sql`.
- Catálogo: `src/helpers/hospedaCatalog.ts` (lectura con `If-None-Match`; 304 solo actualiza `fetched_at`; respuesta inválida, error HTTP o timeout se loguean sin secretos y queda la última versión válida). El esquema vive en `hospedaContract.ts`. Precio mensual de un plan: la opción mensual; si no hay, `monthlyListAmountMinor` del plan cuando Hospeda lo manda (campo opcional, tolerado); si no, la opción de ciclo más corto dividida por sus meses. Planes sin opción en ARS y slugs repetidos se ignoran. El ETag se manda solo si la versión guardada todavía valida; un 304 sin ETag enviado no cambia nada. `catalog.changed` en vivo pide una lectura al terminar la pasada del procesador (varios eventos = una lectura; los históricos no leen); si llega otro aviso al procesador durante esa lectura, la misma corrida vuelve a procesar. La vista del CRM (`earningsCatalog.ts`) relee y revalida lo guardado; si no valida, respaldo.
- Simulador y guía: la tabla de planes de la guía tiene una columna por posición (1.º, 2.º, 3.º… por `rank` dentro de cada vertical), titulada con el nombre más común en esa posición; si el plan de una vertical se llama distinto, la celda muestra «nombre · precio»; «—» si la vertical no tiene ese plan. Los ejemplos usan el primer plan de la primera vertical y el segundo para la suba. Los días de prueba salen del catálogo (respaldo: 30). Los complementos muestran su ciclo («por mes», «por año»…). Solo cuentan precios en ARS. Si el pedido del catálogo falla, usan el respaldo con «No pudimos cargar los precios de Hospeda. Precios de referencia del …». Con precios frescos se muestra «Precios vigentes de Hospeda.».
- Liquidación: `seller_payouts` no se borra ni se edita (trigger); solo se anula una vez con motivo. Se anota a vendedores activos (rol usuario, sin desactivar) o a cualquiera que ya tenga renglones de ganancias o pagos (un vendedor que se fue o que pasó a admin cobra lo que ganó); a un admin sin historia, no. La fecha del pago va del 01/01/2026 a hoy. El admin ve en la pestaña a todos los vendedores activos y a cualquiera con historia. El aviso `payout_recorded` sale al anotar; **anular no avisa**. El saldo cuenta los renglones con `earned_month` hasta el mes actual de Argentina (lo ya escrito para meses próximos todavía no se debe) y no cuenta pagos anulados. El vendedor ve pagos (los anulados tachados con su motivo) y saldo en `GET /_api/earnings/mine` (campos `payouts` y `balance`); el admin, en la pestaña Ganancias bajo el resumen del mes.

### Estado del negocio

- `new|contacted|interested|sold_pending|trial|client|not_interested`. Etiqueta «En prueba». Chip, menú manual (solo admin puede poner o sacar En prueba a mano), filtros de «Mis negocios» y del MCP.
- Transiciones automáticas con origen `hospeda` y causa legible: «Vínculo confirmado con Hospeda (en prueba)», «Primer pago en Hospeda», «Se le terminó la prueba sin pagar».
- El vendedor ve en la ficha «En prueba hasta el {fecha}».

### «Mis ganancias» (vendedor)

- Tercera pestaña en `EarningsTabs`: `/earnings/mine`.
- Arriba: ganado este mes, ganado el mes pasado y **próximo**: lo que se devengará si los clientes siguen pagando (proyección calculada al vuelo con el mismo motor sobre los clientes activos, marcada como estimada).
- Lista por mes y por cliente: negocio, concepto, monto, estado (ganado / estimado / descontado). Enlace a la ficha.
- Clientes en prueba atribuidos al vendedor con la fecha de fin de prueba (lo que ganaría con el pago 1).
- Nunca muestra lo que paga el cliente ni ingresos de Hospeda (D6), ni ganancias de otros vendedores.
- **Admin:** en «Clientes de Hospeda → Vinculados» y en un resumen por vendedor (`/admin/hospeda?tab=earnings`): ganado por mes y vendedor.

## API del CRM (nueva)

| Método | Ruta | Quién | Para qué |
|---|---|---|---|
| POST | `/_api/integrations/hospeda/events` | Hospeda (firma) | Recepción push |
| GET | `/_api/admin/hospeda/links?status=` | admin | Listado por vincular/vinculados |
| GET | `/_api/admin/hospeda/links/:id` | admin | Detalle con candidatos y actividad |
| POST | `/_api/admin/hospeda/links/:id/decide` | admin | Confirmar/descartar con atribución, base y marcas |
| POST | `/_api/admin/hospeda/decisions/:id` | admin | Devolución, complemento o suba |
| GET | `/_api/admin/hospeda/earnings?month=` | admin | Resumen por vendedor |
| GET | `/_api/earnings/mine?from=&to=` | usuario | Mis ganancias |
| GET | `/_api/admin/hospeda/diagnostics` | admin | Último seq, atraso, errores |
| GET | `/_api/earnings/catalog` | usuario | Planes y precios para simulador y guía |
| GET/POST | `/_api/admin/payouts` | admin | Listar y anotar pagos a vendedores |
| POST | `/_api/admin/payouts/:id/void` | admin | Anular un pago anotado |

Cada par `.schema.ts`/`.ts` según la convención; Zod en cada entrada; `decide` con `expectedVersion` para evitar dos admins pisándose (409).

## Configuración

- `HOSPEDA_API_URL`, `HOSPEDA_WEBHOOK_SECRET`, `HOSPEDA_INTEGRATION_KEY`, `HOSPEDA_EARNINGS_START_DATE`, `HOSPEDA_INTEGRATION_ENABLED` (apagado por defecto: sin flag, el endpoint responde 503 y el timer no corre).
- Documentar en `.env.example` y `docs/`.

## Pruebas

- **Unitarias:** firma (válida, inválida, rotación con dos firmas, timestamp viejo), parseo del sobre y de cada `data` contra los ejemplos que entregue Hospeda (tests de contrato), `earningsReal.ts` con casos mensuales y anuales (pago 1 y 2, sin pago 1, ficha, continuidad en plan original tras baja, cantidad por tanda con tramos exactos y uno menos, anual en cantidad y continuidad, base cobrada vs lista, devolución con y sin descuento, cambio de atribución), sugerencias (ranking, vertical, venta pendiente).
- **Integración (PostgreSQL descartable, `scripts/test-hospeda-integration.ts`, sumado a CI):** recepción idempotente (mismo evento dos veces), orden por sujeto, pull con cursor, vínculo → En prueba → primer pago → Cliente, prueba vencida → Interesado + tarea, venta pendiente resuelta y rechazada por atribución distinta, clawback (doble devolución parcial del mismo pago), recálculo al cambiar vendedor (incluido el bono por cantidad de las dos tandas), permisos (vendedor no ve admin ni ganancias ajenas), hueco de seq (evento confirmado tarde recuperado por la ventana), histórico intercalado con eventos en vivo (sin tareas ni avisos, sin retroceder estados), renovación anual (sin pago 2 ni continuidad repetidos), ciclo trimestral, partner sin prueba, `converted` sin pago, período liberado y reacreditado, seudonimización por `account.closed`, evento venenoso reprocesado y salteado.
- **Navegador:** pantalla de vincular (elegir candidato, ver actividad, confirmar), Mis ganancias en 1366 y 390 px.

## Fases

1. **Recepción y vínculo:** endpoint, pull, tablas de eventos y proyecciones, sugerencias, pantalla «Por vincular», estado En prueba y transiciones. Se puede probar con eventos sintéticos antes de que Hospeda termine.
2. **Ganancias:** motor real, libro, «Mis ganancias», resumen de admin, decisiones de devolución/complemento/suba.
3. **Carga histórica en producción** con el propietario: activar flag, correr el pull completo, vincular el backlog.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Hospeda cambia un evento | Versión en el sobre, tests de contrato con ejemplos reales, campos desconocidos ignorados |
| Se pierden pushes | Pull cada 5 min por cursor |
| Atribución equivocada | Siempre humana, corregible, con recálculo y rastro en el journal |
| Backlog grande al arrancar | Pestaña con filtros y «descartar»; la fecha de corte (P2) acota |
| Datos personales de Hospeda en el CRM | Solo para admins; vendedores ven el negocio, no los datos crudos de Hospeda |
| Doble procesamiento | Claves únicas por hecho y por renglón de ganancia; procesador único con lock |

## Preguntas abiertas (para el propietario, antes de implementar)

- Partner (P1): pendiente, fuera de esta spec.

## Decisiones del dueño posteriores (P12–P15)

- **P12 · Suba antes del pago 2.** Si la mensualidad subió, el pago 2 se calcula sobre el plan del pago 1 (el resto de su mensualidad). La plata de la suba entra solo por la decisión «¿Lo provocó el vendedor?» de la suba. Una baja mantiene R7 (50% de la mensualidad menor).
- **P13 · Vuelta después de dar de baja.** Hospeda permite una sola suscripción PRINCIPAL por usuario y vertical, así que las cadenas no se superponen. Una cadena PRINCIPAL nueva (sin `succeeds`, `chainId` distinto) que no sea un pago de nuevo de P14 es una posible venta nueva, también si se acreditó antes de la devolución de un pago 1. Aparece en «Para decidir» como «¿La vuelta la provocó el vendedor?» (marca `return`, `subject_key` = la cadena nueva) cuando el primer crédito de esa cadena es igual o posterior a la fecha de inicio, sin importar la fecha de `subscription.created`. Las cadenas que empiezan antes de la fecha de inicio no se ofrecen y no generan nada. Sí → venta nueva: pago 1, pago 2 y continuidad contados desde la cadena nueva, con tanda propia (mes del primer pago nuevo); la ficha no se repite. No o sin decidir → la vuelta no genera nada y no continúa el conteo viejo. Los hitos de la cadena vieja quedan como estaban. Claves de la venta nueva: `<concepto>:<cliente>:s<cadena>.<secuencia>`.
- **P14 · Pago 1 devuelto y pagado de nuevo.** Aplica solo si el pago 1 se devolvió completo y se descontó **y** la suscripción se cortó ahí: la venta no tiene otro crédito antes de que se ejecute la devolución. Entonces el pago de nuevo es el siguiente crédito PRINCIPAL de la misma cadena, o el primero de una cadena nueva dentro de los 30 días corridos (Argentina) posteriores a la devolución. Es un pago 1 nuevo, sin decisión: tanda en el mes de ese pago y sus devoluciones llegan a «Para decidir» como siempre. Si la venta siguió (hubo pagos posteriores al pago 1 antes de la devolución), el cliente queda fuera (solo P9) y las renovaciones nunca son un pago 1 nuevo. Una cadena nueva a más de 30 días es una vuelta de P13. La devolución descuenta la ficha; con el pago de nuevo la ficha se vuelve a pagar (neto: una vez).
- **P15 · Contracargo revertido a favor de Hospeda.** Un contracargo llega como `payment.refunded` con `kind: 'chargeback'`, `refundId: null`, `partial: false`, el monto entero del pago y el `creditId` del período acreditado. Si Hospeda lo gana emite `payment.chargeback_reversed` (contrato §Eventos v1, 13). El procesador lo registra contra el contracargo que revierte (`hospeda_chargeback_reversals`, migración 083): mismo `creditId`, `chainId` y `sequence`, y mismos `paymentId` / `manualPaymentId` cuando vienen de los dos lados. Solo reintenta con backoff si todavía no llegó el crédito o el contracargo (y cuando el contracargo llega, la reversión en espera recibe intentos nuevos); una reversión repetida o que no coincide (cadena, secuencia, pagos, monto, moneda) termina sin efecto con una nota visible en diagnósticos y no frena al cliente. Con `creditId` nulo no hace nada (no hay comisión). Al aplicarse, el monto vuelve a restarse de `refunded_amount_minor` del crédito. Para las ganancias ese contracargo nunca pasó: si el admin lo había descontado, el reconciliador compensa los renglones de descuento (renglones positivos en `max(mes del hecho, mes actual)`, «Reintegro por contracargo revertido») y, si era la devolución entera del pago 1, el cliente vuelve a contar y se recalcula el bono de su tanda. Sin descuento no se escribe nada. Si el cliente había pagado de nuevo en una cadena nueva dentro de los 30 días del contracargo (pago de nuevo de P14), al revertirse esa cadena continúa la venta original (mismos meses cubiertos, tanda y ficha), sin decisión de vuelta; más tarde sigue siendo una vuelta de P13. En «Para decidir» deja de estar pendiente: sin decidir desaparece; decidido queda en los decididos con «Contracargo revertido a favor de Hospeda» y ya no se puede cambiar. Vale también para eventos históricos (es contabilidad).
- **Complementos y subas** siguen las reglas de la venta: la suba pertenece a la venta de su crédito y el complemento a la venta activa cuando se compró. Comprados durante una vuelta no provocada o sin decidir, después de una salida y antes del pago de nuevo, o en una venta anterior a la fecha de inicio, no generan nada aunque estén marcados como provocados por el vendedor.
- **Reimputación.** Un crédito liberado por reimputación u otra causa y vuelto a acreditar para la misma cadena y secuencia conserva el mes y la tanda del crédito original. Mientras no llega el nuevo crédito se sostiene como vigente hasta 30 días corridos (Argentina) desde la liberación; desde el día 31, sin nuevo crédito, se compensa. Un barrido diario (en el timer de Hospeda, una vez por día de Argentina, bajo el lock del procesador) reconcilia los clientes cuya ventana venció, sin necesidad de «Recalcular».
- **Recalcular ganancias.** Botón en la pestaña Ganancias (`POST /_api/admin/hospeda/earnings/recalculate`, solo administración): reconcilia todos los clientes y tandas bajo el lock del procesador e inserta solo la diferencia (idempotente). Sirve tras cambiar `HOSPEDA_EARNINGS_START_DATE` o vencer una ventana de reimputación.
