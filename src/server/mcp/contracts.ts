import {businessStatusLabels,communicationHowLabels,communicationOutcomeLabels,isBusinessStatus} from '../../helpers/businessStatus';

export type Page<T>={items:T[];nextCursor:string|null;truncated?:boolean};
export const page=<T>(rows:T[],limit:number,cursor:(item:T)=>string):Page<T>=>{const items=rows.slice(0,limit);return {items,nextCursor:rows.length>limit&&items.length?cursor(items[items.length-1]!):null,...(rows.length>limit?{truncated:true}:{})};};
export const businessState=(row:Record<string,unknown>)=>({doNotContact:Boolean(row.do_not_contact)});
/** Spec 111: label of a stored business status; null for an unknown value (never guessed). */
export const statusLabel=(status:unknown):string|null=>isBusinessStatus(status)?businessStatusLabels[status]:null;
/** Spec 111: the business status, its label and the «Verificado» mark (a mark, not a status). Staff emails of the verification are never returned. */
export const businessStatusContract=(row:Record<string,unknown>)=>({status:isBusinessStatus(row.status)?row.status:null,statusLabel:statusLabel(row.status),verified:row.verified_at!==null&&row.verified_at!==undefined,verifiedAt:row.verified_at??null});
/** A registered communication («Registrar comunicación»): how it happened and how it went, with catalog labels. */
export const registeredCommunicationContract=(row:Record<string,unknown>)=>({how:row.how??null,howLabel:communicationHowLabels[row.how as keyof typeof communicationHowLabels]??null,outcome:row.outcome??null,outcomeLabel:communicationOutcomeLabels[row.outcome as keyof typeof communicationOutcomeLabels]??null});
/** A sale of the business (spec 111 D8): pending until an admin confirms or rejects it. Seller and decider are names, never emails. */
export const saleContract=(row:Record<string,unknown>)=>({id:String(row.id),status:String(row.status),soldAt:row.sold_at??null,previousStatus:row.previous_status??null,previousStatusLabel:statusLabel(row.previous_status),sellerName:row.seller_name??null,decidedAt:row.decided_at??null,decidedByName:row.decided_by_name??null});
