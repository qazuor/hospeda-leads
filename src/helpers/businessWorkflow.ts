import {activeAssigneeOrNull} from './activeAssignee';
import {sql,type Selectable,type Transaction} from 'kysely';
import type {CrmAccounts,DB} from './schema';
import {isSalePreviousStatus,businessStatusLabels,type BusinessStatus} from './businessStatus';
import {hospedaSaleDecision} from './hospedaLinkRules';
import {SALE_REJECTED_RETAKE_TITLE,SOLD_FOLLOWUP_DAYS,formatTaskDay} from './communicationOutcome';
import {localDay} from './workDates';
import {createNotice} from './notices';
import {acceptedInvitation} from './operationalUsersSql';
import {WorkflowError} from './workflowHttp';

/**
 * Spec 111 server rules shared by «Registrar comunicación», the manual status change, the sale decision, requests and referrals:
 * the status-change origin read by the journal trigger, automatic tasks and pending sales. Every function runs in the caller's
 * transaction, after its permission checks and with the business rows already locked (`lockAccounts`).
 */

type Trx=Transaction<DB>;
/** A business row as read with `selectAll()`. */
export type AccountRow=Selectable<CrmAccounts>;
/** Origin stored in the journal metadata by `crm_audit_business_state` (migration 068); `hospeda` = automatic change from Hospeda (spec 113). */
export type StateChangeOrigin='communication'|'manual'|'sale_confirmed'|'sale_rejected'|'hospeda'|'system';

/** Sets `crm.state_change_origin` (and optionally `crm.state_change_cause`) for the rest of the transaction. */
export async function setStateChangeOrigin(trx:Trx,{origin,cause=null}:{origin:StateChangeOrigin;cause?:string|null}):Promise<void> {
 await sql`SELECT set_config('crm.state_change_origin',${origin},true),set_config('crm.state_change_cause',${cause??''},true)`.execute(trx);
}

/** Business code shown everywhere (D11). */
export const businessCode=(id:string|number|bigint):string=>`H${id}`;

/**
 * Who owns the business: its responsible. A referral never splits ownership (owner decision 2026-12-02): «Pedir ayuda» keeps the seller as
 * responsible and «Pasárselo al admin» makes an admin the responsible until she gives it back.
 */
export const effectiveOwnerEmail=(account:Pick<AccountRow,'assignedUserEmail'>):string|null=>account.assignedUserEmail;

/** A free text as one sentence ending in a single period (a reason typed with its own «.» never reads «todavía.. Volvió»). */
export const sentence=({text}:{text:string}):string=>`${text.trim().replace(/[.\s]+$/,'')}.`;
export const AUTOMATIC_TASK_KINDS=['next_contact','retake','sold_followup','trial_ended'] as const;
/** Task type used for automatic tasks. */
const AUTOMATIC_TASK_TYPE='followup';

/** A task as returned by the workflow endpoints. */
/** A task a write created. `forActor` (smoke 3 m1): false when it is someone else's (an admin acting on a seller's business), so the toast does not say «Te agendamos». */
export type CreatedTask={id:string;title:string;dueDate:string;forActor?:boolean};

/** Inserts an automatic task (`origin='automatic'`). `requestKey` ties it to the request that created it (replays find it). */
export async function createAutomaticTask(trx:Trx,{accountId,title,kind,dueDate,assigneeEmail,actorEmail,requestKey=null}:{accountId:string;title:string;kind:'next_contact'|'retake'|'sold_followup'|'trial_ended';dueDate:string;assigneeEmail:string;/** Null: created by the system (a live Hospeda event). */actorEmail:string|null;requestKey?:string|null}):Promise<CreatedTask> {
 const row=await trx.insertInto('crmTasks').values({accountId,title,typeId:AUTOMATIC_TASK_TYPE,assignedUserEmail:assigneeEmail,dueDate,kind,origin:'automatic',createdByEmail:actorEmail,requestKey}).returning(['id','title','dueDate']).executeTakeFirstOrThrow();
 return {id:String(row.id),title:row.title,dueDate:dayText(row.dueDate),forActor:!!actorEmail&&assigneeEmail.toLowerCase()===actorEmail.toLowerCase()};
}

/** YYYY-MM-DD of a `date` column (postgres.js returns it as a UTC-midnight Date or as text). */
export const dayText=(value:unknown):string=>value instanceof Date?value.toISOString().slice(0,10):String(value??'').slice(0,10);

/** Closes as done the pending tasks of these kinds of the business (optionally only those assigned to one user). Returns their ids. */
export async function completeTasksOfKinds(trx:Trx,{accountId,kinds,assigneeEmail,result}:{accountId:string;kinds:readonly ('next_contact'|'retake'|'sold_followup'|'trial_ended'|'manual')[];assigneeEmail?:string|null;result:string}):Promise<string[]> {
 if(!kinds.length)return [];
 let query=trx.updateTable('crmTasks').set({status:'completed',result,completedAt:sql`now()`,updatedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','pending').where('deletedAt','is',null).where('kind','in',[...kinds]);
 if(assigneeEmail!==undefined)query=assigneeEmail===null?query.where('assignedUserEmail','is',null):query.where('assignedUserEmail','=',assigneeEmail);
 return (await query.returning('id').execute()).map(row=>String(row.id));
}

/** Cancels the pending tasks of these kinds of the business with a factual reason. Returns their ids. */
export async function cancelTasksOfKinds(trx:Trx,{accountId,kinds,result}:{accountId:string;kinds:readonly ('manual'|'next_contact'|'retake'|'sold_followup'|'trial_ended')[];result:string}):Promise<string[]> {
 return (await trx.updateTable('crmTasks').set({status:'cancelled',result,completedAt:null,updatedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','pending').where('deletedAt','is',null).where('kind','in',[...kinds]).returning('id').execute()).map(row=>String(row.id));
}

/** Result written on the pending tasks of a business sent to the Papelera (smoke 2). */
export const TRASHED_TASK_RESULT='Se canceló porque el negocio se mandó a la Papelera';

/**
 * Side effects of sending a business to the Papelera (smoke 2; mirrors the archive, which stops its automatic tasks): nobody can work a
 * trashed business, so every pending task on it is cancelled with {@link TRASHED_TASK_RESULT}, and its pending «Avisan que no existe»
 * reports are resolved as `trashed` (they leave «Para revisar»). Restoring it reopens those tasks ({@link restoreBusinessTasks}); the reports
 * stay resolved.
 */
export async function trashBusinessCleanup(trx:Trx,{accountId,actorEmail}:{accountId:string;actorEmail:string}):Promise<{cancelledTasks:string[]}> {
 const cancelledTasks=await cancelTasksOfKinds(trx,{accountId,kinds:['manual','next_contact','retake','sold_followup','trial_ended'],result:TRASHED_TASK_RESULT});
 await trx.updateTable('crmAccountReports').set({status:'trashed',decidedByEmail:actorEmail,decidedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','pending').execute();
 return {cancelledTasks};
}

/**
 * Restoring a business from the Papelera (review of ac1001ca): the tasks its trash cancelled are pending again. Only tasks cancelled with
 * {@link TRASHED_TASK_RESULT} at or after the trash mark (`trashedAt`; the cancel and the mark share the transaction time, a few
 * seconds of slack cover businesses trashed when the mark was a client clock) reopen; tasks cancelled by anything else,
 * or by an earlier trash of the same business that was already restored, stay as they are. A reopened task whose assignee is no longer
 * active goes to the current responsible (or stays unassigned when she is not active either). Returns their ids.
 */
export async function restoreBusinessTasks(trx:Trx,{accountId,trashedAt,responsibleEmail}:{accountId:string;trashedAt:Date;/** Receives the reopened tasks whose assignee is no longer active. */responsibleEmail:string|null}):Promise<string[]> {
 const reopened=await trx.updateTable('crmTasks').set({status:'pending',result:null,completedAt:null,updatedAt:sql`now()`}).where('accountId','=',accountId).where('status','=','cancelled')
  .where('result','=',TRASHED_TASK_RESULT).where('deletedAt','is',null).where('updatedAt','>=',sql<Date>`${trashedAt}::timestamptz - interval '5 seconds'`).returning(['id','assignedUserEmail']).execute();
 const responsible=await activeAssigneeOrNull(trx,responsibleEmail);
 for(const task of reopened)if(task.assignedUserEmail&&task.assignedUserEmail!==responsible&&!await activeAssigneeOrNull(trx,task.assignedUserEmail))
  await trx.updateTable('crmTasks').set({assignedUserEmail:responsible}).where('id','=',String(task.id)).execute();
 return reopened.map(row=>String(row.id));
}

/**
 * Moves the pending tasks of the business held by its previous responsible (any kind or origin, owner decision 2026-12-02) to the new
 * responsible, plus pending automatic tasks left without assignee. Tasks held by anybody else (for example an admin's own task) stay.
 * No-op without a new responsible or when nothing changes. Returns the moved ids.
 */
export async function reassignPendingTasks(trx:Trx,{accountId,fromEmail,toEmail,keepOwnTasks=false}:{accountId:string|number;fromEmail:string|null;toEmail:string|null;/** Keep the tasks `fromEmail` created for herself (origin `self`): an admin giving a business back keeps her own reminders. */keepOwnTasks?:boolean}):Promise<string[]> {
 if(!toEmail||fromEmail===toEmail)return [];
 let query=trx.updateTable('crmTasks').set({assignedUserEmail:toEmail,updatedAt:sql`now()`}).where('accountId','=',String(accountId)).where('status','=','pending').where('deletedAt','is',null)
  .where(eb=>eb.or([...(fromEmail?[eb('assignedUserEmail','=',fromEmail)]:[]),eb.and([eb('assignedUserEmail','is',null),eb('kind','in',[...AUTOMATIC_TASK_KINDS])])]));
 // Null-safe: a task without creator is never «her own».
 if(keepOwnTasks&&fromEmail)query=query.where(eb=>eb.or([eb('origin','!=','self'),eb('createdByEmail','is',null),eb('createdByEmail','!=',fromEmail)]));
 return (await query.returning('id').execute()).map(row=>String(row.id));
}

/** Who gets the automatic tasks of a business: its responsible, or whoever registers when it has none (§Casos borde). */
export const taskOwnerFor=({account,actorEmail}:{account:Pick<AccountRow,'assignedUserEmail'>;actorEmail:string}):string=>account.assignedUserEmail??actorEmail;

/**
 * Who a sale counts for (owner decision 2026-12-02): the business's responsible, whoever registers or closes it, so a seller who asked the
 * admin for help keeps the sale and a handed-over business sells for its admin. A business without responsible, or whose responsible is not
 * an active user who accepted her invitation, counts for whoever registers.
 */
export async function saleOwnerFor(trx:Trx,{account,actorEmail}:{account:Pick<AccountRow,'assignedUserEmail'>;actorEmail:string}):Promise<string> {
 // Owner decision 2026-12-02: the responsible counts only while she is an active user who accepted her invitation; otherwise the actor.
 const owner=account.assignedUserEmail;
 if(!owner)return actorEmail;
 const active=await trx.selectFrom('users').select('email').where('email','=',owner).where('deactivatedAt','is',null).where(acceptedInvitation('users')).executeTakeFirst();
 return active?owner:actorEmail;
}

/** Days after today (Argentine calendar) as YYYY-MM-DD. */
export const addDaysTo=(day:string,days:number):string=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};

/**
 * Creates the pending sale of a business moving to Aceptó and its «Preguntarle cómo le va» task (+7 days). A pending sale
 * already there is a 409 (§Casos borde, Venta repetida); a status that cannot start a sale (sold_pending/client) is a 400.
 */
export async function createPendingSale(trx:Trx,{account,previousStatus,sellerEmail,actorEmail,activityId=null,today,requestKey=null}:{account:AccountRow;previousStatus:BusinessStatus;sellerEmail:string;actorEmail:string;activityId?:string|null;today:string;requestKey?:string|null}):Promise<{saleId:string;task:CreatedTask}> {
 if(!isSalePreviousStatus(previousStatus))throw new WorkflowError('Este negocio ya tiene una venta o es cliente.',400,'SALE_NOT_ALLOWED');
 const pending=await trx.selectFrom('crmAccountSales').select('id').where('accountId','=',String(account.id)).where('status','=','pending').executeTakeFirst();
 if(pending)throw new WorkflowError('Este negocio ya está marcado como que aceptó.',409,'SALE_PENDING');
 const sale=await trx.insertInto('crmAccountSales').values({accountId:String(account.id),sellerEmail,previousStatus,activityId}).returning('id').executeTakeFirstOrThrow();
 const task=await createAutomaticTask(trx,{accountId:String(account.id),title:'Preguntarle cómo le va',kind:'sold_followup',dueDate:addDaysTo(today,SOLD_FOLLOWUP_DAYS),assigneeEmail:taskOwnerFor({account,actorEmail}),actorEmail,requestKey});
 return {saleId:String(sale.id),task};
}

/**
 * Contact tasks a sale review cancels (owner decision N6): on confirm, or with «Cancelar sus tareas» while the sale is pending. Also what
 * becoming Cliente cancels (by hand or from Hospeda). `trial_ended` (spec 113) is a contact task like `retake`: a client who paid needs no call.
 */
export const SALE_REVIEW_TASK_KINDS=['next_contact','retake','trial_ended'] as const;
/** Result of the contact tasks cancelled when the admin confirms the sale. */
export const SALE_CONFIRMED_TASK_RESULT='Se canceló porque el admin confirmó que ya es Cliente';
/** Result of the contact tasks the admin cancelled from «Para revisar» while the sale is pending. */
export const SALE_REVIEW_TASK_RESULT='El admin canceló las tareas mientras revisa si aceptó';
/** Result written on the «Preguntarle cómo le va» task when the admin rejects the sale. */
export const SALE_REJECTED_TASK_RESULT='Se canceló porque el admin indicó que no aceptó';

/** Locks a pending sale in the order every sale path uses: its business first, then the sale (B-4: no deadlock between paths). */
async function lockPendingSale(trx:Trx,{saleId}:{saleId:string}) {
 const found=await trx.selectFrom('crmAccountSales').select('accountId').where('id','=',saleId).executeTakeFirst();
 if(!found)throw new WorkflowError('No encontramos esa venta.',404);
 await sql`SELECT id FROM crm_accounts WHERE id=${found.accountId} FOR UPDATE`.execute(trx);
 const sale=await trx.selectFrom('crmAccountSales').selectAll().where('id','=',saleId).forUpdate().executeTakeFirstOrThrow();
 if(sale.status!=='pending')throw new WorkflowError('Esta venta ya se decidió.',409,'SALE_ALREADY_DECIDED');
 return sale;
}

/** «Cancelar sus tareas» of a pending sale (owner decision N6): cancels the business's contact tasks; the sale stays pending. Idempotent. */
export async function cancelSaleReviewTasks(trx:Trx,{saleId}:{saleId:string}):Promise<{accountId:string;cancelled:string[]}> {
 const sale=await lockPendingSale(trx,{saleId});
 return {accountId:String(sale.accountId),cancelled:await cancelTasksOfKinds(trx,{accountId:String(sale.accountId),kinds:SALE_REVIEW_TASK_KINDS,result:SALE_REVIEW_TASK_RESULT})};
}

/** Who picks a rejected sale up again (B-5): the effective responsible when it is an active seller who accepted the invitation, else the seller of the sale. */
async function retakeOwner(trx:Trx,{account,sellerEmail}:{account:AccountRow;sellerEmail:string|null}):Promise<string|null> {
 const owner=effectiveOwnerEmail(account);
 if(owner){const active=await trx.selectFrom('users').select('email').where('email','=',owner).where('role','=','user').where('deactivatedAt','is',null).where(acceptedInvitation('users')).executeTakeFirst();if(active)return owner;}
 return sellerEmail??owner;
}

/**
 * Admin decision on a pending sale. Confirm: sale `confirmed`, business → Cliente (origin `sale_confirmed`), its contact tasks cancelled.
 * Reject (reason and `retakeOn` required, not before today): sale `rejected`, business back to `status` (default `previous_status`; origin
 * `sale_rejected`, the reason as cause), the follow-up task cancelled and the «Retomar» step for the seller: an existing pending
 * `next_contact` task moves to that day with the reason appended, otherwise a new admin task. The confirm notice goes to the seller of the sale;
 * the reject notice too (the task goes to the responsible). A sale that is not pending is a 409. Locks the business, then the sale.
 */
export async function decideSale(trx:Trx,{saleId,action,reason,retakeOn,status:target,today=localDay(),actor}:{saleId:string;action:'confirm'|'reject';reason?:string;/** Reject: day of the «Retomar» step (not before today). */retakeOn?:string;/** Reject: status to return to (a pre-sale status). */status?:BusinessStatus;today?:string;actor:{email:string}}):Promise<{accountId:string;status:BusinessStatus;retakeTask?:CreatedTask}> {
 const sale=await lockPendingSale(trx,{saleId});
 if(action==='reject'&&!(reason&&reason.trim().length>=3))throw new WorkflowError('Escribí el motivo del rechazo (al menos 3 caracteres).',400);
 if(action==='reject'&&!retakeOn)throw new WorkflowError('Elegí cuándo retomar.',400,'RETAKE_REQUIRED');
 if(action==='reject'&&retakeOn!<today)throw new WorkflowError('La fecha para retomar no puede ser anterior a hoy.',400,'RETAKE_IN_PAST');
 if(action==='reject'&&target&&!isSalePreviousStatus(target))throw new WorkflowError('Elegí un estado anterior a Aceptó.',400);
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(sale.accountId)).executeTakeFirstOrThrow();
 const status:BusinessStatus=action==='confirm'?'client':target??sale.previousStatus;
 await setStateChangeOrigin(trx,{origin:action==='confirm'?'sale_confirmed':'sale_rejected',cause:action==='reject'?reason!.trim():null});
 await trx.updateTable('crmAccountSales').set({status:action==='confirm'?'confirmed':'rejected',decidedByEmail:actor.email,decidedAt:sql`now()`,rejectReason:action==='reject'?reason!.trim():null}).where('id','=',saleId).execute();
 if(account.status!==status)await trx.updateTable('crmAccounts').set({status,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
 if(action==='confirm'){
  await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:SALE_REVIEW_TASK_KINDS,result:SALE_CONFIRMED_TASK_RESULT});
  if(sale.sellerEmail)await createNotice(trx,{userEmail:sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:`Se confirmó tu venta de ${account.nombre}`,body:`${businessCode(account.id)} ya es Cliente.`});
  return {accountId:String(account.id),status};
 }
 await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:['sold_followup'],result:SALE_REJECTED_TASK_RESULT});
 const owner=await retakeOwner(trx,{account,sellerEmail:sale.sellerEmail});
 const why=`Motivo del admin: ${sentence({text:reason!})}`;
 const existing=await trx.selectFrom('crmTasks').select(['id','description','dueDate']).where('accountId','=',String(account.id)).where('status','=','pending').where('deletedAt','is',null).where('kind','=','next_contact').orderBy('dueDate').orderBy('id').executeTakeFirst();
 // Review of ac1001ca: moving the existing step keeps its original day. Later → a postponement row (what «Tarea creada» reads); earlier →
 // the original day is written in the description (a postponement must move forward).
 const fromDay=existing?dayText(existing.dueDate):null;
 if(existing&&fromDay&&retakeOn!>fromDay)await trx.insertInto('crmTaskPostponements').values({taskId:String(existing.id),accountId:String(account.id),fromDate:fromDay,toDate:retakeOn!,reasonCode:'other',reasonText:`El admin indicó que no aceptó. ${why}`.slice(0,300),actorEmail:actor.email}).execute();
 const movedEarlier=existing&&fromDay&&retakeOn!<fromDay?`Estaba para el ${formatTaskDay({day:fromDay})}; se adelantó porque el admin indicó que no aceptó.`:null;
 const row=existing
  ?await trx.updateTable('crmTasks').set({dueDate:retakeOn!,description:[existing.description?.trim(),why,movedEarlier].filter(Boolean).join('\n'),updatedAt:sql`now()`}).where('id','=',existing.id).returning(['id','title','dueDate','assignedUserEmail']).executeTakeFirstOrThrow()
  :await trx.insertInto('crmTasks').values({accountId:String(account.id),title:SALE_REJECTED_RETAKE_TITLE,description:why,typeId:AUTOMATIC_TASK_TYPE,assignedUserEmail:owner,dueDate:retakeOn!,kind:'manual',origin:'admin',createdByEmail:actor.email}).returning(['id','title','dueDate','assignedUserEmail']).executeTakeFirstOrThrow();
 const retakeTask:CreatedTask={id:String(row.id),title:row.title,dueDate:dayText(row.dueDate),forActor:(row.assignedUserEmail??'').toLowerCase()===actor.email.toLowerCase()};
 // Owner decision 2026-12-02: the decision is told to the seller of the sale (the responsible when the sale has none).
 const told=sale.sellerEmail??owner;
 if(told)await createNotice(trx,{userEmail:told,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:`El admin indicó que ${account.nombre} no aceptó`,
  body:`Motivo: ${sentence({text:reason!})} Volvió a ${businessStatusLabels[status]}. Te dejamos la tarea «${retakeTask.title}» para el ${formatTaskDay({day:retakeTask.dueDate})}.`});
 return {accountId:String(account.id),status,retakeTask};
}

/** Outcome of {@link resolveSaleFromHospedaLink}. `previousStatus`: where a rejected sale returns when Hospeda sets no status. */
export type HospedaSaleResolution={saleId:string;outcome:'confirmed'|'rejected'|'kept';reason:string|null;previousStatus:BusinessStatus;sellerEmail:string|null};

/**
 * Spec 113 (I4, §Flujo): resolves the pending sale of a business whose Hospeda link was confirmed, or whose linked client paid / ended the
 * trial. Not `decideSale` (that confirms toward Cliente and requires a «Retomar» day): the same seller confirms it toward the status Hospeda
 * sets (En prueba / Cliente); another seller or «no es venta de un vendedor» rejects it with «Hospeda: atribuida a otro / sin vendedor»,
 * and an ended trial rejects it too, both WITHOUT a retake task (the business follows Hospeda); with neither trial nor payment in Hospeda
 * the same seller's sale keeps waiting. A rejection cancels the «Preguntarle cómo le va» task and tells the seller of the sale; a
 * confirmation tells her only with `notifyConfirm` (the decide endpoint sends its own notice). The caller sets the business status, has
 * the business locked and set the status-change origin. Null without a pending sale.
 */
export async function resolveSaleFromHospedaLink(trx:Trx,{account,attribution,sellerEmail,target,actorEmail,notifyConfirm=false}:{account:AccountRow;attribution:'seller'|'none';sellerEmail:string|null;/** Status Hospeda sets (null: none). */target:BusinessStatus|null;/** Who decides: the admin, or the admin who confirmed the link for a live event. */actorEmail:string|null;notifyConfirm?:boolean}):Promise<HospedaSaleResolution|null> {
 const sale=await trx.selectFrom('crmAccountSales').selectAll().where('accountId','=',String(account.id)).where('status','=','pending').forUpdate().executeTakeFirst();
 if(!sale)return null;
 const decision=hospedaSaleDecision({saleSellerEmail:sale.sellerEmail,attribution,sellerEmail,target});
 const base={saleId:String(sale.id),reason:decision.reason,previousStatus:sale.previousStatus,sellerEmail:sale.sellerEmail};
 if(decision.action==='keep')return {...base,outcome:'kept'};
 const confirmed=decision.action==='confirm';
 await trx.updateTable('crmAccountSales').set({status:confirmed?'confirmed':'rejected',decidedByEmail:actorEmail,decidedAt:sql`now()`,rejectReason:decision.reason}).where('id','=',sale.id).execute();
 if(confirmed){
  if(notifyConfirm&&sale.sellerEmail)await createNotice(trx,{userEmail:sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,
   title:target==='client'?`Se confirmó tu venta de ${account.nombre}`:`${account.nombre} empezó la prueba y quedó a tu nombre`,
   body:target==='client'?`${businessCode(account.id)} pagó en Hospeda y ya es Cliente.`:`${businessCode(account.id)} está En prueba en Hospeda. La venta cuenta cuando se suscriba y pague.`});
  return {...base,outcome:'confirmed'};
 }
 await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:['sold_followup'],result:SALE_REJECTED_TASK_RESULT});
 if(sale.sellerEmail)await createNotice(trx,{userEmail:sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,
  title:`${account.nombre} no quedó a tu nombre`,body:`Motivo: ${sentence({text:decision.reason!})}`});
 return {...base,outcome:'rejected'};
}
