import {sql,type RawBuilder} from 'kysely';

/**
 * Smoke 3 m1: email of who marked a pending sale (alias `s` for `crm_account_sales`), which is not always its seller (an admin can mark a
 * seller's business as sold). The activity's actor when the sale came from a communication, else the actor of the journal entry written in
 * the same transaction (same `now()`). Null when unknown.
 */
export function saleMarkerEmailSql():RawBuilder<string|null>{
 return sql<string|null>`coalesce((SELECT act.actor_email FROM crm_activities act WHERE act.id=s.activity_id),(SELECT j.actor_email FROM crm_commercial_journal j WHERE j.account_id=s.account_id AND j.created_at=s.sold_at AND j.actor_email IS NOT NULL ORDER BY j.id LIMIT 1))`;
}

/**
 * Smoke 3 m1: who marked a pending sale, when it was not its seller. `markedByMe` when the viewing admin did; `markedByName` for another
 * user. Nothing when the seller marked it herself or the marker is unknown.
 */
export function saleMarker({markedByEmail,sellerEmail,viewerEmail,nameOf}:{markedByEmail:string|null;sellerEmail:string|null;viewerEmail:string;nameOf:ReadonlyMap<string,string>}):{markedByMe?:true;markedByName?:string} {
 const marker=markedByEmail?.toLowerCase();
 if(!marker||marker===sellerEmail?.toLowerCase())return {};
 if(marker===viewerEmail.toLowerCase())return {markedByMe:true};
 return {markedByName:nameOf.get(markedByEmail!)??'Otro usuario'};
}
