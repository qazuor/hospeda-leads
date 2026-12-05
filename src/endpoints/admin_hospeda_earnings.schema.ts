import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import type {EarningsRow} from './earnings_mine.schema';

/** GET /_api/admin/hospeda/earnings?month= (spec 113, «Clientes de Hospeda → Ganancias»): one Argentina month `YYYY-MM` (default: current). */
export const adminEarningsQuery=z.object({month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/,'Mes inválido (AAAA-MM).').optional()}).strict();

/** Earnings of one seller in the month, with the drill-down rows. */
export type SellerEarningsSummary={email:string;name:string;total:number;rows:EarningsRow[]};
/** Admin summary of a month. */
export type AdminEarningsOutput={month:string;enabled:boolean;total:number;sellers:SellerEarningsSummary[]};
/** Query key of the admin summary. */
export const HOSPEDA_EARNINGS_QUERY_KEY=['hospeda-earnings'] as const;

/** Loads the admin summary of a month. */
export const getAdminEarnings=(input:z.input<typeof adminEarningsQuery>={},init:RequestInit={}):Promise<AdminEarningsOutput>=>{
 const p=adminEarningsQuery.parse(input);
 return apiJson<AdminEarningsOutput>('/_api/admin/hospeda/earnings?'+new URLSearchParams(p.month?{month:p.month}:{}),init,{fallback:'No se pudo cargar el resumen de ganancias.'});
};
/** «Recalcular ganancias» response: rows inserted, clients and batches reconciled. */
export type RecalculateOutput={inserted:number;clients:number;batches:number};
/** Recalculates every seller's earnings (idempotent). */
export const recalculateEarnings=():Promise<RecalculateOutput>=>postJson<RecalculateOutput>('/_api/admin/hospeda/earnings/recalculate',{},{fallback:'No se pudieron recalcular las ganancias.'});
