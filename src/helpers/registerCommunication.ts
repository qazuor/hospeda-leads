import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {assertAccountWritable,lockAccounts} from './crmPermissions';
import {setWorkActor} from './workAudit';
import {localDay} from './workDates';
import {communicationHowLabels,communicationOutcomeLabels,isExpectedStatus,type BusinessStatus,type CommunicationHow,type CommunicationOutcome} from './businessStatus';
import {planCommunication,RESOLVED_ON_REGISTER,type NextStep} from './communicationOutcome';
import {completeTasksOfKinds,createAutomaticTask,createPendingSale,dayText,saleOwnerFor,setStateChangeOrigin,taskOwnerFor,type CreatedTask} from './businessWorkflow';
import {STATUS_CHANGED_MESSAGE,WorkflowError} from './workflowHttp';

/**
 * Spec 111 (D4, D5, §Registrar comunicación): the service behind `POST /_api/business/communication`. One transaction locks the business,
 * checks permissions (`canModifyBusiness` through `assertAccountWritable`: owner or admin; No contactar, archived for sellers, trash and
 * merged rejected), inserts the activity, applies `planCommunication` (status with origin `communication`, streak, verified mark), closes
 * the pending automatic `next_contact` / `retake` tasks of the responsible and the task it was opened from, creates the next task and,
 * for Aceptó, the pending sale. A retry with the same `requestKey` returns the original result without writing again.
 */

/** Input of the service (already validated by the endpoint schema). */
export type RegisterCommunicationInput={accountId:string;requestKey:string;how:CommunicationHow;outcome:CommunicationOutcome;next:NextStep;note?:string;fromTaskId?:string;expectedStatus?:BusinessStatus};
/** What the endpoint returns. */
export type RegisterCommunicationResult={status:BusinessStatus;previousStatus:BusinessStatus;verified:boolean;noAnswerStreak:number;createdTask:CreatedTask|null;closedTaskIds:string[];saleId:string|null};

/** `crm_activities.type_id` per «¿Cómo fue?». */
const activityTypeByHow:Readonly<Record<CommunicationHow,string>>={call:'call',whatsapp:'message',instagram:'message',in_person:'visit',other:'other'};
/**
 * `crm_activities.channel` of a registered communication: the «¿Cómo fue?» value, except Instagram, stored as `'social'` like every other
 * Instagram activity and message (composer, user script, webhook echo), so channel readers see one value. `how` keeps `'instagram'`.
 */
export const activityChannelForHow=(how:CommunicationHow):string=>how==='instagram'?'social':how;

/** Rebuilds the result of an already registered communication (same `requestKey`) from what it wrote. */
async function replay(trx:Kysely<DB>,{activity,actorEmail,requestKey}:{activity:{id:string;accountId:string;actorEmail:string|null;createdAt:Date};actorEmail:string;requestKey:string}):Promise<RegisterCommunicationResult> {
 if(activity.actorEmail!==actorEmail)throw new WorkflowError('Ese intento ya se usó para otra comunicación.',409,'REQUEST_KEY_REUSED');
 const account=await trx.selectFrom('crmAccounts').select(['status','verifiedAt','noAnswerStreak']).where('id','=',activity.accountId).executeTakeFirstOrThrow();
 const journal=(await sql<{before:string|null}>`SELECT metadata->'before'->>'status' AS before FROM crm_commercial_journal WHERE account_id=${activity.accountId} AND metadata->>'cause'=${`communication:${activity.id}`} AND metadata->'before' ? 'status' ORDER BY id LIMIT 1`.execute(trx)).rows[0];
 const [created,sale,closed]=await Promise.all([
  trx.selectFrom('crmTasks').select(['id','title','dueDate','assignedUserEmail']).where('requestKey','=',requestKey).executeTakeFirst(),
  trx.selectFrom('crmAccountSales').select(['id']).where('activityId','=',activity.id).executeTakeFirst(),
  // Closed in the same transaction: completed_at is that transaction's now(), the activity's created_at. Compared in SQL, because a
  // JavaScript Date drops the microseconds.
  trx.selectFrom('crmTasks').select('id').where('accountId','=',activity.accountId).where('status','=','completed').where('result','=',RESOLVED_ON_REGISTER)
   .where(sql<boolean>`completed_at=(SELECT created_at FROM crm_activities WHERE id=${activity.id})`).orderBy('id').execute(),
 ]);
 return {status:account.status,previousStatus:(journal?.before??account.status) as BusinessStatus,verified:!!account.verifiedAt,noAnswerStreak:account.noAnswerStreak,
  createdTask:created?{id:String(created.id),title:created.title,dueDate:dayText(created.dueDate),forActor:(created.assignedUserEmail??'').toLowerCase()===actorEmail.toLowerCase()}:null,closedTaskIds:closed.map(row=>String(row.id)),saleId:sale?String(sale.id):null};
}

/** Registers one communication. Throws `CrmForbidden` (403) or `WorkflowError` (400/404/409) with the codes of §API. */
export async function registerCommunication(database:Kysely<DB>,{actor,input,today=localDay()}:{actor:{email:string;role:'admin'|'user'};input:RegisterCommunicationInput;today?:string}):Promise<RegisterCommunicationResult> {
 return database.transaction().execute(async trx=>{
  await setWorkActor(trx,actor);
  await lockAccounts(trx,[input.accountId]);
  const previous=await trx.selectFrom('crmActivities').select(['id','accountId','actorEmail','createdAt']).where('requestKey','=',input.requestKey).executeTakeFirst();
  if(previous)return replay(trx,{activity:{id:String(previous.id),accountId:String(previous.accountId),actorEmail:previous.actorEmail,createdAt:previous.createdAt},actorEmail:actor.email,requestKey:input.requestKey});
  const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
  if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
  assertAccountWritable(actor,account);
  if(input.expectedStatus&&!isExpectedStatus({expected:input.expectedStatus,current:account.status}))throw new WorkflowError(STATUS_CHANGED_MESSAGE,409,'STATUS_CHANGED');
  const planned=planCommunication({status:account.status,outcome:input.outcome,how:input.how,next:input.next,verified:!!account.verifiedAt,noAnswerStreak:account.noAnswerStreak,today});
  if(!planned.ok)throw new WorkflowError(planned.error.message,planned.error.code==='OUTCOME_NOT_ALLOWED'?409:400,planned.error.code);
  const plan=planned.plan;
  if(input.fromTaskId){
   const task=await trx.selectFrom('crmTasks').select(['id','accountId','status','assignedUserEmail']).where('id','=',input.fromTaskId).where('deletedAt','is',null).executeTakeFirst();
   if(!task||String(task.accountId)!==String(account.id))throw new WorkflowError('La tarea no corresponde a este negocio.',400,'TASK_MISMATCH');
  }
  const activity=await trx.insertInto('crmActivities').values({accountId:String(account.id),taskId:input.fromTaskId??null,typeId:activityTypeByHow[input.how],
   title:`${communicationHowLabels[input.how]} · ${communicationOutcomeLabels[input.outcome]}`,occurredAt:sql`now()`,channel:activityChannelForHow(input.how),how:input.how,outcome:input.outcome,
   notes:input.note?.trim()||null,actorEmail:actor.email,requestKey:input.requestKey}).returning(['id']).executeTakeFirstOrThrow();
  const activityId=String(activity.id);
  await setStateChangeOrigin(trx,{origin:'communication',cause:`communication:${activityId}`});
  await trx.updateTable('crmAccounts').set({
   ...(plan.statusChanged?{status:plan.status}:{}),noAnswerStreak:plan.noAnswerStreak,
   ...(plan.verify?{verifiedAt:sql`now()`,verifiedByEmail:actor.email}:{}),updatedAt:sql`now()`,
  }).where('id','=',String(account.id)).execute();
  const owner=taskOwnerFor({account,actorEmail:actor.email});
  const closedTaskIds=await completeTasksOfKinds(trx,{accountId:String(account.id),kinds:plan.closeKinds,assigneeEmail:owner,result:RESOLVED_ON_REGISTER});
  if(input.fromTaskId&&!closedTaskIds.includes(input.fromTaskId)){
   const closed=await trx.updateTable('crmTasks').set({status:'completed',result:RESOLVED_ON_REGISTER,completedAt:sql`now()`,updatedAt:sql`now()`}).where('id','=',input.fromTaskId).where('status','=','pending').returning('id').execute();
   closedTaskIds.push(...closed.map(row=>String(row.id)));
  }
  let createdTask:CreatedTask|null=null,saleId:string|null=null;
  if(plan.createSale){
   const sale=await createPendingSale(trx,{account,previousStatus:plan.previousStatus,sellerEmail:await saleOwnerFor(trx,{account,actorEmail:actor.email}),actorEmail:actor.email,activityId,today,requestKey:input.requestKey});
   saleId=sale.saleId;createdTask=sale.task;
  }else if(plan.task){
   createdTask=await createAutomaticTask(trx,{accountId:String(account.id),title:plan.task.title,kind:plan.task.kind,dueDate:plan.task.dueDate,assigneeEmail:owner,actorEmail:actor.email,requestKey:input.requestKey});
  }
  return {status:plan.status,previousStatus:plan.previousStatus,verified:!!account.verifiedAt||plan.verify,noAnswerStreak:plan.noAnswerStreak,createdTask,closedTaskIds,saleId};
 });
}
