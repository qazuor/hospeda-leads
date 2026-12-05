import {EARNING_CONCEPT_LABELS} from './earningsReal';
import {formatArs,monthLabel} from './earningsSimulator';
import {hospedaVerticalLabel} from './hospedaLinkRules';
import type {BatchProgress,EarningsRow} from '../endpoints/earnings_mine.schema';

/** Spec 113 «Mis ganancias» and the admin summary: pure text helpers shared by both screens. */

/** «dic. 2026» for `2026-12`. */
export function yearMonthLabel({month}:{month:string}):string {
 const [year,m]=month.split('-').map(Number) as [number,number];
 return monthLabel({index:year*12+m-1});
}
/** «$ 9.000», with the sign for negatives («-$ 3.000»). */
export const pesos=({amount}:{amount:number}):string=>amount<0?`-${formatArs({amount:-amount})}`:formatArs({amount});
/** What a row is about: the business (code, name, vertical) or the batch of a quantity bonus. */
export function rowSubject({row}:{row:EarningsRow}):string {
 if(row.concept==='quantity')return row.batchMonth?`Tanda de ${yearMonthLabel({month:row.batchMonth})}`:'Tanda';
 if(!row.account)return row.vertical?hospedaVerticalLabel({vertical:row.vertical}):'Cliente';
 return [`${row.account.code} · ${row.account.name}`,row.vertical?hospedaVerticalLabel({vertical:row.vertical}):null].filter(Boolean).join(' · ');
}
/** Label of a positive clawback row: the admin changed a refund discount back to «no». */
export const CLAWBACK_REVERSAL_LABEL='Reintegro de descuento por devolución';
/** Label of a positive clawback row written because Hospeda won the chargeback (P15). */
export const CHARGEBACK_REVERSED_LABEL='Reintegro por contracargo revertido';
/**
 * Concept label; a negative row that is not a clawback is a correction, and a positive clawback is the reversal of a discount (the admin
 * changed it to «no», or Hospeda won the chargeback).
 */
export function rowConcept({row}:{row:EarningsRow}):string {
 if(row.concept==='clawback')return row.amount>0?(row.chargebackReversed?CHARGEBACK_REVERSED_LABEL:CLAWBACK_REVERSAL_LABEL):EARNING_CONCEPT_LABELS.clawback;
 return row.amount<0?`${EARNING_CONCEPT_LABELS[row.concept]} (corrección)`:EARNING_CONCEPT_LABELS[row.concept];
}
/** «Tanda de dic. 2026: 9 clientes. Te falta 1 para el tramo de $ 50.000, que se cobra en feb. 2027.» */
export function batchText({batch}:{batch:BatchProgress}):string {
 const head=`Tanda de ${yearMonthLabel({month:batch.batchMonth})}: ${batch.clients} ${batch.clients===1?'cliente':'clientes'}.`;
 const pay=yearMonthLabel({month:batch.payMonth});
 const reached=batch.tier?` Llegaste al tramo de ${pesos({amount:batch.tier.bonus})}.`:'';
 if(!batch.nextTier)return `${head}${reached} Es el tramo más alto; se cobra en ${pay}.`;
 const missing=batch.nextTier.clients-batch.clients;
 return `${head}${reached} Te ${missing===1?'falta 1':`faltan ${missing}`} para el tramo de ${pesos({amount:batch.nextTier.bonus})}, que se cobra en ${pay}.`;
}
