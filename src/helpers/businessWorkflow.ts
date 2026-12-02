import {sql,type Selectable,type Transaction} from 'kysely';
import type {CrmAccounts,DB} from './schema';
import {isSalePreviousStatus,businessStatusLabels,type BusinessStatus} from './businessStatus';
import {SOLD_FOLLOWUP_DAYS} from './communicationOutcome';
import {createNotice} from './notices';
import {WorkflowError} from './workflowHttp';

/**
 * Spec 111 server rules shared by «Registrar comunicación», the manual status change, the sale decision, requests and referrals:
 * the status-change origin read by the journal trigger, automatic tasks and pending sales. Every function runs in the caller's
 * transaction, after its permission checks and with the business rows already locked (`lockAccounts`).
 */

type Trx=Transaction<DB>;
/** A business row as read with `selectAll()`. */
export type AccountRow=Selectable<CrmAccounts>;
/** Origin stored in the journal metadata by `crm_audit_business_state` (migration 068). */
export type StateChangeOrigin='communication'|'manual'|'sale_confirmed'|'sale_rejected'|'system';

/** Sets `crm.state_change_origin` (and optionally `crm.state_change_cause`) for the rest of the transaction. */
export async function setStateChangeOrigin(trx:Trx,{origin,cause=null}:{origin:StateChangeOrigin;cause?:string|null}):Promise<void> {
 await sql`SELECT set_config('crm.state_change_origin',${origin},true),set_config('crm.state_change_cause',${cause??''},true)`.execute(trx);
}

/** Business code shown everywhere (D11). */
export const businessCode=(id:string|number|bigint):string=>`H${id}`;

/** The seller who owns the business: its responsible, or the original owner while it is referred to Leandro (`effectiveSellerEmail`). */
export const effectiveOwnerEmail=(account:Pick<AccountRow,'assignedUserEmail'|'referredToLeandro'|'referredOriginalOwnerEmail'>):string|null=>account.referredToLeandro?account.referredOriginalOwnerEmail??account.assignedUserEmail:account.assignedUserEmail;

/** Automatic task kinds that follow the responsible when it changes (§Casos borde, Reasignación). */
export const AUTOMATIC_TASK_KINDS=['next_contact','retake','sold_followup'] as const;
/** Task type used for automatic tasks. */
const AUTOMATIC_TASK_TYPE='followup';

/** A task as returned by the workflow endpoints. */
export type CreatedTask={id:string;title:string;dueDate:string};

/** Inserts an automatic task (`origin='automatic'`). `requestKey` ties it to the request that created it (replays find it). */
export async function createAutomaticTask(trx:Trx,{accountId,title,kind,dueDate,assigneeEmail,actorEmail,requestKey=null}:{accountId:string;title:string;kind:'next_contact'|'retake'|'sold_followup';dueDate:string;assigneeEmail:string;actorEmail:string;requestKey?:string|null}):Promise<CreatedTask> {
 const row=await trx.insertInto('crmTasks').values({accountId,title,typeId:AUTOMATIC_TASK_TYPE,assignedUserEmail:assigneeEmail,dueDate,kind,origin:'automatic',createdByEmail:actorEmail,requestKey}).returning(['id','title','dueDate']).executeTakeFirstOrThrow();
 return {id:String(row.id),title:row.title,dueDate:dayText(row.dueDate)};
}

/** YYYY-MM-DD of a `date` column (postgres.js returns it as a UTC-midnight Date or as text). */
export const dayText=(value:unknown):string=>value instanceof Date?value.toISOString().slice(0,10):String(value??'').slice(0,10);

/** Closes as done the pending tasks of these kinds of the business (optionally only those assigned to one user). Returns their ids. */
export async function completeTasksOfKinds(trx:Trx,{accountId,kinds,assigneeEmail,result}:{accountId:string;kinds:readonly ('next_contact'|'retake'|'sold_followup'|'manual')[];assigneeEmail?:string|null;result:string}):Promise<string[]> {
 if(!kinds.length)return [];
 let query=trx.updateTable('crmTasks').set({status:'completed',result,completedAt:sql`now()`,updatedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','pending').where('deletedAt','is',null).where('kind','in',[...kinds]);
 if(assigneeEmail!==undefined)query=assigneeEmail===null?query.where('assignedUserEmail','is',null):query.where('assignedUserEmail','=',assigneeEmail);
 return (await query.returning('id').execute()).map(row=>String(row.id));
}

/** Cancels the pending tasks of these kinds of the business with a factual reason. Returns their ids. */
export async function cancelTasksOfKinds(trx:Trx,{accountId,kinds,result}:{accountId:string;kinds:readonly ('next_contact'|'retake'|'sold_followup')[];result:string}):Promise<string[]> {
 return (await trx.updateTable('crmTasks').set({status:'cancelled',result,completedAt:null,updatedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','pending').where('deletedAt','is',null).where('kind','in',[...kinds]).returning('id').execute()).map(row=>String(row.id));
}

/** Moves the pending automatic tasks of the business to the new responsible (manual and admin tasks stay). No-op without a new responsible. */
export async function reassignAutomaticTasks(trx:Trx,{accountId,toEmail}:{accountId:string|number;toEmail:string|null}):Promise<string[]> {
 if(!toEmail)return [];
 return (await trx.updateTable('crmTasks').set({assignedUserEmail:toEmail,updatedAt:sql`now()`}).where('accountId','=',String(accountId)).where('status','=','pending').where('deletedAt','is',null).where('kind','in',[...AUTOMATIC_TASK_KINDS]).where(eb=>eb.or([eb('assignedUserEmail','is',null),eb('assignedUserEmail','!=',toEmail)])).returning('id').execute()).map(row=>String(row.id));
}

/** Who gets the automatic tasks of a business: its responsible, or whoever registers when it has none (§Casos borde). */
export const taskOwnerFor=({account,actorEmail}:{account:Pick<AccountRow,'assignedUserEmail'>;actorEmail:string}):string=>account.assignedUserEmail??actorEmail;

/** Days after today (Argentine calendar) as YYYY-MM-DD. */
export const addDaysTo=(day:string,days:number):string=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};

/**
 * Creates the pending sale of a business moving to Vendido · por confirmar and its «Preguntarle cómo le va» task (+7 days). A pending sale
 * already there is a 409 (§Casos borde, Venta repetida); a status that cannot start a sale (sold_pending/client) is a 400.
 */
export async function createPendingSale(trx:Trx,{account,previousStatus,sellerEmail,actorEmail,activityId=null,today,requestKey=null}:{account:AccountRow;previousStatus:BusinessStatus;sellerEmail:string;actorEmail:string;activityId?:string|null;today:string;requestKey?:string|null}):Promise<{saleId:string;task:CreatedTask}> {
 if(!isSalePreviousStatus(previousStatus))throw new WorkflowError('Este negocio ya tiene una venta o es cliente.',400,'SALE_NOT_ALLOWED');
 const pending=await trx.selectFrom('crmAccountSales').select('id').where('accountId','=',String(account.id)).where('status','=','pending').executeTakeFirst();
 if(pending)throw new WorkflowError('Este negocio ya tiene una venta por confirmar.',409,'SALE_PENDING');
 const sale=await trx.insertInto('crmAccountSales').values({accountId:String(account.id),sellerEmail,previousStatus,activityId}).returning('id').executeTakeFirstOrThrow();
 const task=await createAutomaticTask(trx,{accountId:String(account.id),title:'Preguntarle cómo le va',kind:'sold_followup',dueDate:addDaysTo(today,SOLD_FOLLOWUP_DAYS),assigneeEmail:taskOwnerFor({account,actorEmail}),actorEmail,requestKey});
 return {saleId:String(sale.id),task};
}

/** Result written on the «Preguntarle cómo le va» task when the admin rejects the sale. */
export const SALE_REJECTED_TASK_RESULT='Se canceló porque el admin rechazó la venta';

/**
 * Admin decision on a pending sale. Confirm: sale `confirmed`, business → Cliente (origin `sale_confirmed`). Reject: sale `rejected` with the
 * reason, business back to `previous_status` (origin `sale_rejected`, the reason as cause), the pending follow-up task cancelled. Either way the
 * seller gets `sale_decided`. A sale that is not pending is a 409. Locks the sale and its business.
 */
export async function decideSale(trx:Trx,{saleId,action,reason,actor}:{saleId:string;action:'confirm'|'reject';reason?:string;actor:{email:string}}):Promise<{accountId:string;status:BusinessStatus}> {
 const sale=await trx.selectFrom('crmAccountSales').selectAll().where('id','=',saleId).forUpdate().executeTakeFirst();
 if(!sale)throw new WorkflowError('No encontramos esa venta.',404);
 await sql`SELECT id FROM crm_accounts WHERE id=${sale.accountId} FOR UPDATE`.execute(trx);
 if(sale.status!=='pending')throw new WorkflowError('Esta venta ya se decidió.',409,'SALE_ALREADY_DECIDED');
 if(action==='reject'&&!(reason&&reason.trim().length>=3))throw new WorkflowError('Escribí el motivo del rechazo (al menos 3 caracteres).',400);
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(sale.accountId)).executeTakeFirstOrThrow();
 const status:BusinessStatus=action==='confirm'?'client':sale.previousStatus;
 await setStateChangeOrigin(trx,{origin:action==='confirm'?'sale_confirmed':'sale_rejected',cause:action==='reject'?reason!.trim():null});
 await trx.updateTable('crmAccountSales').set({status:action==='confirm'?'confirmed':'rejected',decidedByEmail:actor.email,decidedAt:sql`now()`,rejectReason:action==='reject'?reason!.trim():null}).where('id','=',saleId).execute();
 if(account.status!==status)await trx.updateTable('crmAccounts').set({status,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
 if(action==='reject')await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:['sold_followup'],result:SALE_REJECTED_TASK_RESULT});
 await createNotice(trx,{userEmail:sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,
  title:action==='confirm'?`El admin confirmó la venta de ${account.nombre}`:`El admin rechazó la venta de ${account.nombre}`,
  body:action==='confirm'?`${businessCode(account.id)} ya es Cliente.`:`Motivo: ${reason!.trim()}. Volvió a ${businessStatusLabels[status]}.`});
 return {accountId:String(account.id),status};
}
