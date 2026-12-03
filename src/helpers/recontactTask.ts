import type {Kysely,Transaction} from 'kysely';
import type {DB} from './schema';

/** Result written on every pending task the system cancels when a business becomes No contactar (factual, not a verdict about the business). */
export const DNC_TASK_CANCEL_REASON='Se canceló porque el negocio quedó marcado No contactar.';

type Db=Kysely<DB>|Transaction<DB>;

/**
 * Owner decision D3: when a business becomes No contactar, every pending task of it (any kind or assignee) is cancelled with a factual reason.
 * Completed, cancelled and deleted tasks and tasks of other businesses are untouched. Lifting the block later does not restore them.
 * Runs in the caller's transaction, after its permission checks; the audit trigger records the acting user (`setWorkActor`). Returns how many tasks it cancelled.
 */
export async function cancelPendingTasksForDnc(trx:Db,{accountId}:{accountId:string|number}):Promise<number> {
 const rows=await trx.updateTable('crmTasks').set({status:'cancelled',result:DNC_TASK_CANCEL_REASON,completedAt:null,updatedAt:new Date()}).where('accountId','=',String(accountId) as never).where('status','=','pending').where('deletedAt','is',null).returning('id').execute();
 return rows.length;
}

/**
 * Spec 111: a business that stops being workable. No contactar cancels every pending task (D3); archiving cancels nothing, since
 * «Volver a contactar» is now a dated task the seller owns (D3 of spec 111), not a stored business date.
 * Call it BEFORE the account update, in the caller's transaction and after its permission checks.
 */
export async function cancelRecontactTaskFor(trx:Db,{accountId,cause}:{accountId:string|number;cause:'dnc'|'archived'}):Promise<void> {
 if(cause==='dnc')await cancelPendingTasksForDnc(trx,{accountId});
}
