# Spec 110 — Simulador de ganancias y «Cómo funcionan las ganancias»

Estado: **aprobada para MVP** (01/12/2026, decisiones D1–D8 del propietario). Objetivo: simulador funcionando en el día.

## Problema

Los vendedores empiezan a usar el CRM y necesitan entender cuánto pueden ganar y cuándo lo cobran. Hoy las reglas viven en un PDF interno (`Hospeda_Guia_de_comisiones`, 18 páginas, 15 ejemplos) y en una planilla de Google. Ninguna de las dos se puede usar desde el CRM ni deja jugar con escenarios propios.

## Objetivos

1. Página **Simulador de ganancias** (`/earnings/simulator`): el vendedor arma un escenario (altas por vertical y plan, meses de venta, abandonos, fichas, complementos y subas) y ve su calendario mensual de cobros estimados con el detalle por concepto.
2. Página **Cómo funcionan las ganancias** (`/earnings/guide`): explica cada regla con ejemplos, la tabla de planes y tramos, y el calendario prueba gratis → pago 1 → pago 2 → pago 3 → pago 6.
3. Las dos páginas se enlazan entre sí.
4. Un motor de cálculo puro, con política (tarifas, porcentajes, tramos) en un módulo compartido, testeado contra los 15 ejemplos del PDF.

## No objetivos (post MVP)

- Ganancias reales («Mis ganancias»), vista de equipo, liquidaciones, cobros, evidencia y marcas del admin. Spec aparte.
- Firma, fecha y versión visibles con historial de cambios de política (**D8**: se quiere, pero después del MVP).
- Guardar escenarios. El simulador usa solo estado local.
- Suba de plan antes del sexto pago que cambie la base del bono por continuidad (**D1**).
- Varias filas de complementos o de subas en un mismo escenario (el MVP admite una fila de cada uno).
- Cualquier dato de lo que cobra Hospeda (**D6**).

## Decisiones del propietario

- **D1.** El simulador no modela que una suba anterior al sexto pago cambie la base del bono por continuidad: el bono usa siempre el precio original del plan. Para las ganancias reales, ese dato debería venir de la plataforma Hospeda (API o lectura de su base).
- **D2.** La suba de plan paga **una mensualidad completa del plan nuevo**. En las ganancias reales cuenta solo si un admin la marca como provocada por el vendedor. En el simulador es una entrada hipotética.
- **D3.** La ficha completa cuenta solo si un admin la marca (ganancias reales). En el simulador es una entrada hipotética.
- **D4.** Si el cliente nunca hace el primer pago, el vendedor no cobra nada, ficha incluida.
- **D5.** Los presets del PDF usan un reparto de abandonos por vertical y plan deducido para reproducir exactamente los montos del PDF (el PDF solo da cantidades totales).
- **D6.** El CRM nunca muestra ingresos de Hospeda (bruto, saldo ni totales). Solo lo del vendedor.
- **D7.** Las reglas mandan. Si el motor difiere del PDF, no se corrige ninguno de los dos sin evaluar antes con el propietario si es una regla mal implementada o un error del PDF.
- **D8.** Firma y versión: post MVP.
- Complemento recurrente: misma exigencia que la suba (intervención del vendedor; en reales, marca del admin).

## Reglas de cálculo

Tarifas mensuales en ARS (consultadas el 20/11/2026):

| Vertical | Básico | Profesional | Premium |
|---|---:|---:|---:|
| Alojamiento | 18.000 | 35.000 | 65.000 |
| Experiencias | 15.000 | 35.000 | 50.000 |
| Comer y salir | 30.000 | 65.000 | 80.000 |

- **Calendario.** Alta en el mes M. Prueba gratis de 30 días. El pago n del cliente se ubica en el mes M + n (estimado).
- **Venta inicial.** 100% de una mensualidad en dos tramos del 50%: con el pago 1 y con el pago 2, sobre los clientes que hacen cada pago.
- **Bono por continuidad.** Una vez, 30% de la mensualidad de los clientes que llegan al pago 6. Sin complemento.
- **Bono por cantidad.** Por tanda (mes de alta), no acumulativo, el mayor tramo cumplido según los clientes distintos de esa tanda que hicieron el pago 1, aunque después dejen de pagar (spec 113 P3, reemplaza «llegan al pago 3»): 10 → 50.000; 25 → 100.000; 40 → 180.000; 60 → 300.000. Se cobra en el mes del pago 3. Cada tanda se evalúa por separado. Redondeo como el motor real (spec 113): pago 1 a peso mitad hacia arriba, pago 2 el resto de la mensualidad.
- **Ficha completa.** Una mensualidad del plan del cliente, con el pago 1. Solo clientes que hacen el pago 1 (D4).
- **Complemento recurrente.** Una mensualidad del complemento por unidad, en el mes del pago N del plan (por defecto N = 5, 10.000).
- **Suba de plan.** Una mensualidad del plan nuevo por unidad, en el mes del pago N (por defecto N = 9; ejemplo: Básico → Profesional de Alojamiento = 35.000).
- **Supervivencia entre hitos** (solo para validar topes de extras): en los pagos 3 a 5 siguen los clientes del pago 3; desde el 6, los del pago 6.
- **Varios meses de venta.** La tanda se repite igual cada mes; cada una se calcula sola y los flujos se suman por mes calendario.
- Importes enteros en pesos (sin decimales en los ejemplos); el motor opera en enteros.

## Entradas del simulador

- Mes de inicio (por defecto, mes actual en Argentina) y meses de venta (1–12).
- Matriz 3 × 3 de altas por mes (vertical × plan).
- Avanzado, plegable: por celda, clientes que hacen el pago 1, 2, 3 y 6. Vacío = hereda el hito anterior (el pago 1 hereda las altas). Debe cumplirse altas ≥ p1 ≥ p2 ≥ p3 ≥ p6.
- Fichas completas por celda, con tope en p1 de esa celda.
- Complementos: cantidad, importe mensual, número de pago. Suba: cantidad, plan nuevo (vertical + plan, la comisión es su tarifa), número de pago. Número de pago entre 1 y 12. Cantidad con tope en los clientes vivos de la tanda en ese pago.
- Enteros no negativos. Errores visibles junto al campo; el cálculo no se rompe con entradas inválidas.
- Presets de los 15 ejemplos del PDF (5 ritmos; los meses de venta los elige el usuario). Cargar un preset reemplaza el escenario.

## Salida

- Total estimado del período y total por concepto.
- Calendario mensual: mes, total y desglose (pago 1, pago 2, fichas, bono por cantidad, complementos, continuidad, subas) con la tanda de origen. Meses sin cobro omitidos.
- Por tanda: clientes que hicieron el pago 1 y tramo alcanzado (o cuántos faltan para el siguiente).
- Aviso fijo: montos estimados, fechas estimadas, dependen de pagos efectivos.
- Sin scroll horizontal en laptop ni en celular.

## Presets (reparto por celda)

Celdas: AB, AP, AR (Alojamiento Básico/Profesional/Premium), EB, EP, ER, CB, CP, CR. Complemento 10.000 en el pago 5; suba a Alojamiento Profesional (35.000) en el pago 9.

| Preset | Altas | p1 | p2 = p3 | p6 | Fichas | Compl. | Subas |
|---|---|---|---|---|---|---|---|
| Poca venta (5) | AB3 EP1 CB1 | = altas | AB2 EP1 CB1 | = p3 | AB1 | 0 | 0 |
| Un Básico por día (20) | AB20 | = altas | = altas | AB15 | 0 | 0 | 0 |
| Venta media (18) | AB8 AP1 EB4 EP2 CB2 CP1 | = altas | AB6, resto = altas | AB6 AP1 EB3 EP2 CB1 CP1 | AB2 CB1 | 3 | 2 |
| A full (35) | AB12 AP2 AR2 EB6 EP3 ER2 CB5 CP2 CR1 | = altas | AB9, resto = altas | AB9 AP2 AR2 EB6 EP2 ER0 CB2 CP2 CR1 | AB3 EB1 CB1 | 6 | 4 |
| Tramo máximo (60) | AB21 AP3 AR4 EB10 EP5 ER3 CB9 CP3 CR2 | = altas | = altas | AB16 AP2 AR3 EB8 EP4 ER2 CB6 CP2 CR2 | AB5 EB2 CB2 | 10 | 7 |

Los repartos de abandono de Poca venta, Venta media y A full son deducidos (D5); en A full hay 34 combinaciones válidas para el pago 6 y se eligió una.

## Paridad con el PDF (criterio de aceptación)

Con inicio en diciembre de 2026, el calendario mes a mes del motor debe coincidir con las páginas 4–18 del PDF:

| Preset | 1 mes | 2 meses | 3 meses |
|---|---:|---:|---:|
| Poca venta | 158.300 | 316.600 | 474.900 |
| Un Básico por día | 491.000 | 982.000 | 1.473.000 |
| Venta media | 737.900 | 1.475.800 | 2.213.700 |
| A full | 1.680.600 | 3.361.200 | 5.041.800 |
| Tramo máximo | 3.082.900 | 6.165.800 | 9.248.700 |

Ejemplo, Tramo máximo 1 mes: dic 0; ene 1.101.500; feb 921.500; mar 300.000; may 100.000; jun 414.900; sep 245.000.

## Implementación

- `src/helpers/earningsPolicy.ts`: tarifas, tasas, tramos, fecha de consulta. Constantes `as const`.
- `src/helpers/earningsSimulator.ts`: motor puro (RO-RO), validación de entradas, calendario y resumen. `src/helpers/earningsPresets.ts`: presets.
- Specs: `earningsSimulator.spec.ts` con los 15 casos mes a mes y bordes (0 altas, abandono antes de cada pago, umbrales exactos y uno por debajo, varios meses superpuestos, cambio de año, tope de fichas y extras).
- Páginas `src/pages/earnings-simulator.tsx` y `src/pages/earnings-guide.tsx`, rutas en `src/main.tsx` con `UserRoute`, entradas en `src/helpers/appNavigation.ts`. Componentes y estilos existentes (`CrmLayout.module.css`, Mantine).
- Sin endpoints, sin migraciones, sin datos de negocios.
