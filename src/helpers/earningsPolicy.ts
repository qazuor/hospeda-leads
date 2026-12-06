/** Sales verticals, in display order. */
export const EARNINGS_VERTICALS = ['lodging', 'experiences', 'dining'] as const;
/** A sales vertical. */
export type EarningsVertical = typeof EARNINGS_VERTICALS[number];
/** Plans, in display order. */
export const EARNINGS_PLANS = ['basic', 'professional', 'premium'] as const;
/** A plan inside a vertical. */
export type EarningsPlan = typeof EARNINGS_PLANS[number];
/** Spanish labels for the verticals. */
export const VERTICAL_LABELS: Readonly<Record<EarningsVertical, string>> = { lodging: 'Alojamiento', experiences: 'Experiencias', dining: 'Comer y salir' };
/** Spanish labels for the plans. */
export const PLAN_LABELS: Readonly<Record<EarningsPlan, string>> = { basic: 'Básico', professional: 'Profesional', premium: 'Premium' };
/** Reference monthly price in ARS (whole pesos) per vertical and plan (spec 110 PDF). Since spec 113 P7 only the fallback when no Hospeda catalog was ever read, and the PDF parity fixture. */
export const EARNINGS_PRICES: Readonly<Record<EarningsVertical, Readonly<Record<EarningsPlan, number>>>> = {
  lodging: { basic: 18000, professional: 35000, premium: 65000 },
  experiences: { basic: 15000, professional: 35000, premium: 50000 },
  dining: { basic: 30000, professional: 65000, premium: 80000 },
} as const;
/** Commission rates, as whole percentages of one monthly fee. */
export const EARNINGS_RATES = { payment1Percent: 50, payment2Percent: 50, continuityPercent: 30 } as const;
/** Quantity bonus tiers, by clients of the batch that reach payment 3. Ascending. */
export const QUANTITY_TIERS = [{ clients: 10, bonus: 50000 }, { clients: 25, bonus: 100000 }, { clients: 40, bonus: 180000 }, { clients: 60, bonus: 300000 }] as const;
/** Free trial length in days; it is not counted as a payment. */
export const TRIAL_DAYS = 30;
/** Payment number that triggers the continuity bonus. */
export const CONTINUITY_PAYMENT = 6;
/** Payment number that settles the quantity bonus. */
export const QUANTITY_PAYMENT = 3;
/** Default payment number for the recurring complement. */
export const DEFAULT_COMPLEMENT_PAYMENT = 5;
/** Default monthly fee of the recurring complement. */
export const DEFAULT_COMPLEMENT_AMOUNT = 10000;
/** Default payment number for a plan upgrade. */
export const DEFAULT_UPGRADE_PAYMENT = 9;
/** Date the reference fees were last checked (dd/mm/yyyy), shown as «Precios de referencia del …». */
export const FEES_CHECKED_ON = '20/11/2026';
/** Maximum number of sales months in a scenario. */
export const MAX_SALES_MONTHS = 12;

/** Rule of the quantity bonus as the guide and the simulator explain it (spec 111 D19); the engine does not change. */
export const QUANTITY_BONUS_RULE = 'Cada venta cuenta una vez, en el mes en que la cerraste, sin importar cuántos meses pague o adelante el cliente después.';
