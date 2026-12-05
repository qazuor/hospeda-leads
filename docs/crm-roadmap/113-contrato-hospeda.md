# Spec 113 — Contrato de integración Hospeda → CRM (v1) y pedido para la plataforma Hospeda

Este documento es el **contrato** entre la plataforma Hospeda y el CRM, y a la vez el **pedido** que el propietario le pasa a un agente que trabaja en el repo de Hospeda (`hospeda2`). La parte del CRM está en `113-ganancias-reales.md`. Si algo de este contrato tiene que cambiar, se cambia acá primero y se versiona (`version` del evento).

Todo lo que sigue, desde «Pedido», es el texto que se le pasa al agente de Hospeda.

---

## Pedido

Sos un agente trabajando en el monorepo de la plataforma Hospeda. Tenés que **escribir la spec completa siguiendo el proceso de Hospeda** (Linear, equipo `Hospeda`, clave `HOS`; carpeta `.specs/HOS-NNNN-<slug>/`; commits `[HOS-NNN] type(scope): ...`; tiers de rutas, route factories, Zod en `packages/schemas`, variables `HOSPEDA_*` registradas en el env registry) **y después implementarla**. Antes de escribir, leé el `CLAUDE.md`/`AGENTS.md` del repo y las specs de facturación vigentes (`.specs/HOS-1352-billing-verticals-redesign/spec-consolidada/`, `.specs/HOS-1354-billing-cobro-y-proveedor/`), y coordiná con HOS-2686 (el CRM ya está previsto como consumidor de plantillas de correo directo).

### Qué hay que construir

Un mecanismo **genérico de integraciones salientes**: Hospeda publica eventos de negocio en una cola propia y los entrega a uno o más **clientes de integración** suscriptos. Hoy el único cliente es el CRM de Hospeda, pero **nada en el diseño puede ser específico del CRM**: mañana se suma otro consumidor (un tablero, una automatización, un ERP) solo con configurar un cliente nuevo y elegir sus eventos.

Hoy Hospeda no tiene nada de esto: `domain_event` es un registro de auditoría append-only sin relay, y le faltan los hechos que el CRM necesita (pago acreditado, prueba iniciada/terminada, devolución, suba de plan por sucesión). Por eso hace falta un outbox nuevo y emisores nuevos; no alcanza con leer `domain_event`.

### Requisitos

1. **Outbox transaccional.** Cada evento se escribe en una tabla propia (nombre sugerido: `integration_event`) **en la misma transacción** que el cambio de dominio que lo origina. Si la transacción se revierte, el evento no existe. Columnas mínimas: `id` uuid, `seq` bigint identity único y monótono, `type`, `version` (entero, hoy 1), `occurred_at`, `subject_user_id`, `subject_vertical` (nullable), `natural_key` (texto único: identifica el hecho de origen, p. ej. `payment.credited:<covered_period.id>`; lo usan la carga histórica y los reintentos para no duplicar), `data` jsonb, `historical` boolean, `created_at`. Append-only.
   - **Cursor seguro.** `seq` se asigna al insertar, no al confirmar: dos transacciones pueden confirmar fuera de orden y un lector por `after=seq` saltearía para siempre el evento que confirmó tarde. El feed debe evitarlo: servir solo eventos cuya transacción ya no puede estar abierta (p. ej., `created_at < now() - 60 s` con un límite de duración de transacción menor, o un cursor por orden de commit con `xid8`/`pg_snapshot_xmin`). La spec de Hospeda elige el mecanismo y lo prueba con dos transacciones concurrentes.
2. **Clientes de integración.** Tabla (sugerida `integration_client`): `id`, `slug` único (`crm`), `name`, `active`, `webhook_url` (nullable: un cliente puede solo leer el feed), `event_types` (lista de tipos suscriptos), secreto de firma y clave de API. Los secretos nunca se guardan ni se loguean en claro de forma recuperable salvo lo que exija la firma; seguí la convención de Hospeda para secretos (cifrado en base o env registry). Rotación de secreto y de clave sin downtime: durante la rotación se aceptan/firman con el anterior y el nuevo por un período configurable.
3. **Entregas.** Tabla (sugerida `integration_delivery`) por `(client, event)`: `status` (`pending`, `delivered`, `failed`, `dead`), `attempts`, `next_attempt_at`, `last_http_status`, `last_error` (sin datos personales), `delivered_at`. Un job (cron de Hospeda) toma las pendientes y hace `POST` al `webhook_url`.
   - Timeout 10 s. 2xx = entregado. 4xx distinto de 408/429 = `failed` con reintentos igual (el consumidor puede estar mal configurado temporalmente). 5xx, timeout, 408, 429 = reintento.
   - Backoff: 1 min, 5 min, 30 min, 2 h, 6 h y después cada 12 h hasta 7 días desde el primer intento; luego `dead`.
   - No se garantiza orden de entrega. El consumidor ordena por `seq` y deduplica por `id`.
   - Reentregar un evento ya entregado es válido (el consumidor es idempotente).
4. **Feed de lectura (pull) y catálogo.** El catálogo se describe más abajo («Catálogo de planes y precios»).
   **Feed:** `GET /api/v1/integrations/events` autenticado con la clave del cliente (header `x-hospeda-integration-key`). El `apiKeyMiddleware` actual compara contra una sola clave por ruta: no sirve para varios clientes ni para rotar con dos claves vigentes. Hace falta un middleware nuevo que busque el cliente por hash de la clave en `integration_client`, acepte la clave anterior durante la rotación y responda 403 si el cliente está inactivo. Devuelve solo los tipos a los que el cliente está suscripto. Es la fuente para recuperar lo que no llegó por push y para la carga inicial.
5. **Carga histórica.** Un comando/job idempotente que genera, para todo lo existente, los mismos eventos que se habrían emitido (usuarios, fichas, pruebas, suscripciones, pagos acreditados, devoluciones, cambios de plan) con `historical: true` y su `occurred_at` real, en orden cronológico. Se corre una vez por cliente nuevo y se puede volver a correr sin duplicar (clave natural por hecho de origen).
6. **Retención.** Los eventos se conservan al menos 400 días. Los eventos de usuarios con cuenta cerrada se emiten pseudonimizados según la política de Hospeda (ver `account.closed`).
7. **Administración.** Endpoints admin (y la UI mínima que la convención de Hospeda pida) para: ver clientes, rotar secreto y clave, activar/desactivar, ver entregas `failed`/`dead` con el último error y **reencolar** una o todas. Auditado con `auditLog`.
8. **Sin datos de más.** Cada cliente recibe solo los tipos suscriptos. Los datos personales (email, teléfonos, nombre) viajan solo en `user.*` y `listing.*`.
9. **Pruebas.** Unitarias de cada emisor (qué evento sale y con qué datos ante cada transición), integración del outbox (rollback = sin evento), del job de entregas (reintentos, backoff, `dead`, firma), del feed (paginación, filtro por suscripción, auth) y de la carga histórica (idempotencia, orden). Un test de contrato que valide cada `data` contra los esquemas Zod publicados en `packages/schemas`.

### Entrega HTTP (push)

```
POST {webhook_url}
Content-Type: application/json
X-Hospeda-Event-Id: <uuid del evento>
X-Hospeda-Event-Type: payment.credited
X-Hospeda-Delivery-Id: <uuid de la entrega>
X-Hospeda-Timestamp: <unix seconds>
X-Hospeda-Signature: v1=<hex>
```

- **Cada intento se firma de nuevo** con el timestamp del intento (si se reusara el original, todo reintento después de 5 minutos sería rechazado).
- Firma: `HMAC-SHA256(secret, "<timestamp>.<raw body>")` en hex minúscula. Durante una rotación, el header lleva dos firmas separadas por coma: `v1=<nueva>,v1=<anterior>`.
- El consumidor rechaza timestamps con más de 5 minutos de diferencia (anti-replay) y compara en tiempo constante.
- Cuerpo: un único sobre de evento (formato abajo). Máximo 256 KiB.

### Feed (pull)

```
GET /api/v1/integrations/events?after=<seq>&limit=<1..500>
x-hospeda-integration-key: <clave del cliente>
```

Respuesta `200`:

```json
{
  "events": [ { "...sobre de evento..." } ],
  "nextAfter": 18452,
  "hasMore": true
}
```

- `after` por defecto 0; orden ascendente por `seq`; `limit` por defecto 200.
- `401` sin clave o clave inválida; `403` cliente inactivo; `400` parámetros inválidos.

### Catálogo de planes y precios (lectura)

El CRM muestra en su simulador y en su guía de ganancias los planes y precios vigentes de Hospeda, en vez de tenerlos fijos. Por eso el feed se complementa con una consulta del catálogo, con la misma autenticación por cliente:

```
GET /api/v1/integrations/catalog
x-hospeda-integration-key: <clave del cliente>
```

Respuesta `200` (solo planes vendibles y vigentes; `ETag` y soporte de `If-None-Match` → `304`):

```ts
{
  generatedAt: string;
  verticals: Array<{
    vertical: 'accommodation'|'venue'|'experience'|'tourist'|'partner';
    trialDays: number|null;                 // null si la vertical no tiene prueba
    plans: Array<{
      planId; planSlug; planName; planVersionId; rank: number;
      options: Array<{ billingOptionId; billingCycle: string; cycleMonths: number; amountMinor: number; currency: 'ARS' }>;
    }>;
  }>;
  addons: Array<{ addonId; slug; name; chargeKind: 'UNA_VEZ'|'PERIODICO'; cycle|null; priceMinor: number; currency: 'ARS'; compatibleVerticals: string[] }>;
}
```

Además, un evento **`catalog.changed`** (`subject.userId = null`, `subject.vertical` = la vertical afectada o `null`; `data: { reason: 'price_set'|'plan_published'|'plan_retired'|'addon_published'|'addon_retired' }`) cada vez que cambia algo de lo anterior (hoy existen `billing_option.price_set` y `addon_product.version_published` en `domain_event`), para que el consumidor refresque sin esperar.

### Sobre de evento

```json
{
  "id": "6f1c2b9e-…",
  "seq": 18452,
  "type": "payment.credited",
  "version": 1,
  "occurredAt": "2026-12-04T15:02:11.000Z",
  "emittedAt": "2026-12-04T15:02:11.420Z",
  "historical": false,
  "naturalKey": "payment.credited:9b2d…",
  "subject": { "userId": "a3e1…", "vertical": "accommodation" },
  "data": { }
}
```

- `subject.vertical`: `accommodation` | `venue` | `experience` | `tourist` | `partner` | `null` (eventos de usuario).
- Importes: siempre enteros en **unidades menores** (`…Minor`) con `currency` (hoy `ARS`).
- Fechas: ISO 8601 UTC.
- Campos desconocidos se ignoran del lado consumidor; agregar campos opcionales no cambia la versión. Quitar o cambiar el significado de un campo sube `version`.

### Eventos v1

Tipos de plan comunes en `data`:

```ts
type PlanRef = {
  planId: string; planSlug: string; planName: string; planVersionId: string;
  vertical: 'accommodation'|'venue'|'experience'|'tourist'|'partner';
  billingCycle: string;   // valor de BILLING_CYCLES (hoy monthly|quarterly|semiannual|annual); abierto para ciclos futuros como bimonthly
  cycleMonths: number;    // meses que cubre un pago (1, 2, 3, 6, 12...). El CRM decide solo por este número, nunca por el nombre del ciclo
  listAmountMinor: number;                   // billing_option.amount del ciclo
  monthlyListAmountMinor: number;            // precio mensual del mismo plan_version (para anual: la opción mensual equivalente)
  currency: 'ARS';
};
```

1. **`user.created`** y **`user.updated`** (solo cuando cambian los campos de abajo). `subject.vertical = null`.
   ```ts
   { userId; email; displayName|null; firstName|null; lastName|null;
     phones: { mobile|null; whatsapp|null; work|null; home|null };   // texto tal cual, sin normalizar
     city|null; region|null; createdAt }
   ```
2. **`listing.created`**, **`listing.updated`** (nombre, ciudad, contacto, slug) y **`listing.status_changed`**. Una ficha de cualquier vertical (alojamiento, comercio, experiencia, partner).
   ```ts
   { listingId; vertical; ownerUserId; name; slug; publicUrl|null;
     city|null; destinationName|null; email|null; phone|null; whatsapp|null;
     status: 'DRAFT'|'PUBLISHED'|'UNPUBLISHED_BY_BILLING'|'ARCHIVED'|'MODERATED'|'PURGED';
     previousStatus|null }
   ```
Los eventos `trial.*`, `subscription.*` y `payment.*` siempre traen `subject.vertical` no nulo: la vertical del cliente sale de ahí.

3. **`trial.started`**: `{ trialId; startedAt; endsAt }`.
4. **`trial.extended`**: `{ trialId; endsAt; previousEndsAt }`.
5. **`trial.ended`**: `{ trialId; outcome: 'expired'|'converted'; endedAt }`.
6. **`subscription.created`**: una suscripción nueva (`PRINCIPAL` o `COMPLEMENTO`; nunca `LAPIDA`).
   ```ts
   { subscriptionId; class: 'PRINCIPAL'|'COMPLEMENTO'; chainId;   // chainId = id de la primera suscripción de la cadena succeeds_id
     succeedsSubscriptionId|null; plan: PlanRef|null;               // null para COMPLEMENTO
     addon: { addonId; slug; name; chargeKind: 'UNA_VEZ'|'PERIODICO'; cycle|null; priceMinor }|null;
     paymentMethod: 'CARD'|'MANUAL'; status }
   ```
7. **`subscription.status_changed`**: `{ subscriptionId; chainId; from; to; cancellationReason|null; serviceEndsAt|null }`. Estados de `SUBSCRIPTION_STATUSES` tal cual.
8. **`subscription.plan_changed`**: suba (sucesión inmediata), baja (cambio programado aplicado) o cambio de ciclo (mismo plan, otro ciclo de cobro, p. ej. Pro mensual → Pro anual: `cycle_change`, agregado el 05/12). `direction` es un string abierto: el CRM solo trata `upgrade` como suba (decisión «¿Lo provocó el vendedor?»); cualquier otro valor actualiza el plan y no genera decisión.
   ```ts
   { chainId; direction: 'upgrade'|'downgrade'|'cycle_change';
     fromSubscriptionId; toSubscriptionId;   // iguales si la baja se aplica sobre la misma fila
     from: PlanRef; to: PlanRef; effectiveAt }
   ```
9. **`payment.credited`**: un período quedó acreditado con un pago real (tarjeta o manual registrado). **No** se emite para cortesías, grants permanentes ni promociones que cubren un período sin pago.
   ```ts
   { creditId;                  // id estable del período acreditado (covered_period.id)
     paymentId|null; manualPaymentId|null; source: 'card'|'manual';
     subscriptionId; chainId; subscriptionClass: 'PRINCIPAL'|'COMPLEMENTO';
     sequence: number;          // 1 = primer pago real de la cadena (siguiendo succeeds_id); cuenta solo períodos acreditados con pago real
     kind: 'period'|'proration'; // un cobro prorrateado o retenido por sucesión (succession_retained_payment) es 'proration' y NO avanza sequence (repite el del último período)
     periodStart; periodEnd; creditedAt;
     plan: PlanRef|null;        // plan vigente del período (null si es pago de un complemento de pago único)
     addonInstanceId|null;
     chargedAmountMinor: number; currency: 'ARS' }
   ```
   - `sequence` lo calcula Hospeda porque solo Hospeda conoce la cadena. Un pago anual es **un** período: `sequence = 1` para el primer anual.
   - `periodEnd` no existe en `covered_period`: Hospeda lo calcula como `periodStart + cycleMonths`.
   - Un pago de cualquier ciclo de más de un mes (bimestral, trimestral, semestral, anual o uno futuro) es **un** período. Si Hospeda agrega un ciclo nuevo, alcanza con emitir su `cycleMonths`; el contrato no cambia: `sequence = 1` para el primero, `2` para la primera renovación, etc. El consumidor interpreta según `plan.cycleMonths`.
   - Si un período se libera (`covered_period.released_at`) se emite `payment.released`; si después se vuelve a acreditar, el nuevo `payment.credited` trae un `creditId` nuevo y el mismo `sequence`.
   - La spec de Hospeda define y documenta cómo cuenta `sequence` en sucesiones, pausas y pagos manuales reimputados.
10. **`payment.released`**: un período acreditado se liberó (devolución, reimputación de un pago manual —`manual_payment.reimputed`— u otra causa). `{ creditId; subscriptionId; chainId; sequence; reason: 'refund'|'reimputed'|'other'; releasedAt }`.
11. **`payment.refunded`**: una devolución ejecutada o un contracargo.
    ```ts
    { creditId|null; paymentId|null; manualPaymentId|null; refundId|null; subscriptionId|null; chainId|null;
      sequence|null; kind: 'refund'|'chargeback'; amountMinor; partial: boolean; executedAt; currency: 'ARS' }
    ```
    - Un contracargo trae `kind: 'chargeback'`, `refundId: null`, `partial: false`, `amountMinor` = el pago entero y el `creditId` del período acreditado (`covered_period.id`; nulo solo si no hay período acreditado).
    - Un pago que nunca tuvo período acreditado (addon de pago único, `COBRO_DUPLICADO`, lápida, addon instance sin suscripción) trae `creditId`, `subscriptionId`, `chainId` y `sequence` nulos (agregado el 05/12). El CRM lo guarda y no hace nada: no hay comisión que descontar. Lo mismo vale para `payment.chargeback_reversed`.
12. **`account.closed`**: `{ userId }`. A partir de acá los eventos de ese usuario no traen datos personales. El consumidor debe borrar o seudonimizar lo que ya guardó.
13. **`payment.chargeback_reversed`** (agregado el 05/12, decisión P15 de la spec 113): Hospeda ganó un contracargo y recuperó la plata.
    ```ts
    { creditId|null;            // el mismo creditId del contracargo (payment.refunded kind 'chargeback'); null si no hay período acreditado
      markId; paymentId|null; manualPaymentId|null; subscriptionId; chainId;
      sequence; amountMinor; reversedAt; currency: 'ARS' }
    ```
    - El CRM lo asocia al contracargo por `creditId` + `chainId` + `sequence` (y `paymentId` / `manualPaymentId` cuando vienen). Siempre tiene un `seq` mayor que el contracargo que revierte.

### Errores y casos borde que la spec de Hospeda debe resolver explícitamente

- Pagos con promo: `chargedAmountMinor` es lo cobrado real; `plan.listAmountMinor` y `monthlyListAmountMinor` son precio de lista.
- Pago acreditado de una suscripción `MANUAL` sin `payment` (solo `manual_payment` `REGISTERED`): `source: 'manual'`, `paymentId: null`, `chargedAmountMinor` = monto de la opción de facturación del período.
- Webhooks de MercadoPago repetidos: un mismo hecho no puede generar dos `payment.credited` (clave natural por período acreditado).
- Carga histórica y emisión en vivo concurrentes: no pueden duplicar eventos de un mismo hecho.
- Usuario sin ficha publicada, con prueba: válido (`trial.started` igual).
- Partners: no tienen prueba (`activation_event` nulo) pero sí suscripciones y pagos; se emiten igual.
- El catálogo incluye planes con precio pero sin prueba, y verticales sin planes vendibles (lista vacía).

### Configuración para el CRM

- Cliente `crm`, suscripto a todos los tipos v1.
- `webhook_url`: `https://crm.hospeda.com.ar/_api/integrations/hospeda/events` en producción; la de staging la da el propietario.
- El propietario carga el secreto de firma y la clave del feed en el CRM (`HOSPEDA_WEBHOOK_SECRET`, `HOSPEDA_INTEGRATION_KEY`, `HOSPEDA_API_URL`).

### Fuera de alcance de este pedido

- Comandos CRM → Hospeda (fase siguiente). El modelo de cliente de integración tiene que permitir sumarlos después (claves con alcances).
- Cualquier cálculo de comisiones: lo hace el CRM.
- Cambios en la facturación existente más allá de emitir los eventos.

### Qué devolver al propietario

1. La spec en `.specs/HOS-NNNN-…/` con el issue de Linear, para que la apruebe antes de implementar.
2. Después de implementar: PR(s) a `staging` con CI verde, cómo configurar el cliente `crm` en staging, y un ejemplo real de cada tipo de evento (con datos sintéticos) para que el CRM lo use en sus tests de contrato.
