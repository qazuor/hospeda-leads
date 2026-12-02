import type {ContactFollowUps,PendingOutcome} from '../endpoints/communication.schema';

/**
 * Spec 100 §6 (D2) and spec 111: «Anotá cómo salió» asks once per business (there are no managements nor delegated sends).
 * The server limits and counts the same groups (`pendingContactFollowUps`, `groupCount`), so a group never reaches the client cut.
 */
export type OutcomeGroup={key:string;accountId:string;accountName:string;/** Newest first (ties by id, newest id first). */items:PendingOutcome[];/** The send whose outcome dialog resolves the whole group. */newest:PendingOutcome;/** Sends in the group on the server (`groupTotal`), which may pass `items` (capped at 10 per group); never below `items.length`. */total:number};

const newestFirst=(a:PendingOutcome,b:PendingOutcome)=>new Date(b.lastInteractionAt).getTime()-new Date(a.lastInteractionAt).getTime()||(a.id<b.id?1:a.id>b.id?-1:0);

/** The group of a pending outcome: its business. */
export const outcomeGroupKey=(item:Pick<PendingOutcome,'accountId'>):string=>item.accountId;

/** Groups the server's `outcomes.items` by business, newest group first (by its newest send, ties by that send's id). */
export function groupOutcomeFollowUps({items}:{items:readonly PendingOutcome[]}):OutcomeGroup[]{
 const groups=new Map<string,PendingOutcome[]>();
 for(const item of [...items].sort(newestFirst)){const key=outcomeGroupKey(item);groups.set(key,[...(groups.get(key)??[]),item]);}
 return [...groups.entries()].map(([key,list])=>{const newest=list[0];return {key,accountId:newest.accountId,accountName:newest.accountName,items:list,newest,total:Math.max(newest.groupTotal??0,list.length)};}).sort((a,b)=>newestFirst(a.newest,b.newest));
}

/** Spec 100 §5.1: the shared «N pendientes»: messages to review, unconfirmed sends and business outcome groups. Expired items never count. */
export function pendingCount({review,followUps}:{review:number;followUps:ContactFollowUps|undefined}):number{
 return review+(followUps?.unconfirmed.count??0)+(followUps?.outcomes.groupCount??0);
}

/** Spec 100 §5.4: the business «Comunicación» with «Requiere acción» expanded, for Hoy «Ver en el negocio» and the work editor toast. */
export const businessPendingHref=(accountId:string):string=>'/accounts/'+accountId+'?section=communication&pending=open';
