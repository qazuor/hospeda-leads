import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import {localDay} from '../helpers/workDates';
import type {EarningsBalance} from '../helpers/earningsBalance';

/** Earliest payout date accepted (earnings did not exist before). */
export const PAYOUTS_FROM='2026-01-01';
const isRealDay=(value:string)=>{const date=new Date(`${value}T12:00:00Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;};
/**
 * POST /_api/admin/payouts (spec 113 P6): a payout to a seller (see `canRecord`). `paidOn` is the Argentina calendar day of the payment
 * (from 2026-01-01, not in the future); `amount` whole pesos > 0; `note` optional.
 */
export const payoutInput=z.object({
 sellerEmail:z.string().trim().email('Elegí un vendedor.').max(320),
 paidOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Fecha inválida.').refine(isRealDay,'Fecha inválida.').refine(value=>value>=PAYOUTS_FROM,'La fecha del pago no puede ser anterior a 2026.').refine(value=>value<=localDay(),'La fecha del pago no puede ser futura.'),
 amount:z.number({invalid_type_error:'Ingresá el monto.'}).int('El monto va en pesos enteros.').positive('El monto tiene que ser mayor que cero.').max(1_000_000_000,'El monto es demasiado grande.'),
 note:z.string().trim().max(1000,'La nota puede tener hasta 1000 caracteres.').optional(),
}).strict();
/** Body of «Anotar pago». */
export type PayoutInput=z.input<typeof payoutInput>;
/** POST /_api/admin/payouts/:id/void: the reason is required. */
export const voidPayoutInput=z.object({reason:z.string().trim().min(3,'Escribí el motivo (3 caracteres o más).').max(1000,'El motivo puede tener hasta 1000 caracteres.')}).strict();
/** Body of «Anular pago». */
export type VoidPayoutInput=z.input<typeof voidPayoutInput>;

/** A payout as the screens show it. `paidOn` is `YYYY-MM-DD`. A voided payout keeps its row and shows who voided it and why. */
export type SellerPayout={id:string;sellerEmail:string;paidOn:string;amount:number;note:string|null;createdAt:Date;createdByName:string|null;voidedAt:Date|null;voidedByName:string|null;voidReason:string|null};
/** Earned in one ledger month; `counted` = up to the current month (it is part of the balance). */
export type EarnedMonth={month:string;total:number;counted:boolean};
/**
 * One person in the admin «Ganancias» tab: every active seller, plus anyone (any role, active or not) with ledger rows or payouts, so the
 * history of a seller who left or was promoted never vanishes. `active` = account not deactivated; `canRecord` = a payout can be recorded
 * (an active seller, or anyone with history).
 */
export type PayoutSellerSummary={email:string;name:string;active:boolean;canRecord:boolean;months:EarnedMonth[];payouts:SellerPayout[];balance:EarningsBalance};
/** GET /_api/admin/payouts. */
export type AdminPayoutsOutput={currentMonth:string;sellers:PayoutSellerSummary[]};
/** Query key of the admin payouts. */
export const ADMIN_PAYOUTS_QUERY_KEY=['admin-payouts'] as const;

/** Loads every seller's balance and payouts (admin). */
export const getAdminPayouts=(init:RequestInit={}):Promise<AdminPayoutsOutput>=>apiJson<AdminPayoutsOutput>('/_api/admin/payouts',init,{fallback:'No se pudieron cargar los pagos a vendedores.'});
/** Records a payout (admin). */
export const recordPayout=(body:PayoutInput):Promise<{payout:SellerPayout}>=>postJson<{payout:SellerPayout}>('/_api/admin/payouts',payoutInput.parse(body),{fallback:'No se pudo anotar el pago.'});
/** Voids a payout with a reason (admin). */
export const voidPayout=({id,reason}:{id:string}&VoidPayoutInput):Promise<{payout:SellerPayout}>=>
 postJson<{payout:SellerPayout}>(`/_api/admin/payouts/${encodeURIComponent(z.string().regex(/^\d+$/).parse(id))}/void`,voidPayoutInput.parse({reason}),{fallback:'No se pudo anular el pago.'});
