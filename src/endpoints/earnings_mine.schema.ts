import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';
import type {EarningConcept} from '../helpers/earningsReal';
import type {EarningsBalance} from '../helpers/earningsBalance';
import type {SellerPayout} from './admin_payouts.schema';

const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/,'Mes inválido (AAAA-MM).');
/** GET /_api/earnings/mine?from=&to= (spec 113 «Mis ganancias»): months `YYYY-MM`, both optional (default: 5 months back to 6 ahead), at most 24. */
export const mineQuery=z.object({from:month.optional(),to:month.optional()}).strict();

/** One line of a month: a concept for a client (or a batch for the quantity bonus), summed. Never shows what the client pays (D6). */
export type EarningsRow={
 concept:EarningConcept;amount:number;retroactive:boolean;
 account:{id:string;code:string;name:string}|null;vertical:string|null;
 /** Batch of a quantity bonus line. */batchMonth:string|null;
 /** A positive clawback written because Hospeda won the chargeback it had discounted (P15). */chargebackReversed:boolean;
};
/** One month of the ledger. */
export type EarningsMonth={month:string;total:number;rows:EarningsRow[]};
/** Quantity bonus progress of one batch (P3). */
export type BatchProgress={batchMonth:string;payMonth:string;clients:number;tier:{clients:number;bonus:number}|null;nextTier:{clients:number;bonus:number}|null};
/**
 * «Mis ganancias» of the signed-in user only. `enabled` false = earnings are not switched on yet (no start date). `payouts` = what the
 * admin recorded as paid to her (voided ones included, marked); `balance` = earned up to the current month − paid (spec 113 §Liquidación).
 */
export type MineOutput={from:string;to:string;currentMonth:string;enabled:boolean;months:EarningsMonth[];batches:BatchProgress[];payouts:SellerPayout[];balance:EarningsBalance};

/** Loads «Mis ganancias». */
export const getMyEarnings=(input:z.input<typeof mineQuery>={},init:RequestInit={}):Promise<MineOutput>=>{
 const p=mineQuery.parse(input);
 return apiJson<MineOutput>('/_api/earnings/mine?'+new URLSearchParams({...(p.from?{from:p.from}:{}),...(p.to?{to:p.to}:{})}),init,{fallback:'No se pudieron cargar tus ganancias.'});
};
