/**
 * Owner decision 2026-12-24: a sale exists only when the business becomes Cliente (it subscribed and paid). `crm_account_sales` starts when
 * the business accepts, and linking it with Hospeda confirms the seller's credit already during the trial, so its `status` alone is not
 * the number of sales. Every count reads this stage instead.
 */
export type SaleStage='pending'|'trial'|'confirmed'|'rejected';

/** Screen label of each stage. */
export const saleStageLabels:Readonly<Record<SaleStage,string>>={pending:'Aceptaron',trial:'En prueba',confirmed:'Ventas',rejected:'No se concretaron'};

/** A business can accept again after a trial it did not pay: only its latest acceptance speaks for its current status. */
const IS_LATEST_SALE=`NOT EXISTS(SELECT 1 FROM public.crm_account_sales sl WHERE sl.account_id=s.account_id AND sl.sold_at>s.sold_at)`;

/**
 * SQL CASE over `s` (crm_account_sales) and `a` (its crm_accounts). `confirmed`: it became Cliente at or after the acceptance, even if it
 * left later and before any newer acceptance (one payment is never two sales); `trial`: credited and still in the trial; `rejected`: the admin rejected it, or the trial ended without paying.
 * A constant without parameters: safe for `sql.raw` and for the MCP's `unsafe`.
 */
export const SALE_STAGE_SQL=`CASE WHEN s.status='pending' THEN 'pending' WHEN s.status='rejected' THEN 'rejected'
 WHEN (a.status='client' AND ${IS_LATEST_SALE}) OR EXISTS(SELECT 1 FROM public.crm_commercial_journal sj WHERE sj.account_id=s.account_id AND sj.metadata->'after'->>'status'='client' AND sj.created_at>=s.sold_at
  AND NOT EXISTS(SELECT 1 FROM public.crm_account_sales sn WHERE sn.account_id=s.account_id AND sn.sold_at>s.sold_at AND sn.sold_at<=sj.created_at)) THEN 'confirmed'
 WHEN a.status='trial' AND ${IS_LATEST_SALE} THEN 'trial' ELSE 'rejected' END`;
