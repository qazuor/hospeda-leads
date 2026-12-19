import {randomUUID} from 'node:crypto';
import {sql,type Selectable,type Transaction} from 'kysely';
import {db} from '../helpers/db';
import type {CrmAccounts,CrmTasks,DB} from '../helpers/schema';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {CrmForbidden,assertAccountNoteWritable,assertAccountReadable,assertAccountWritable,assertBusinessVisible,lockAccounts} from '../helpers/crmPermissions';
import {DO_NOT_CONTACT_READ_ONLY} from '../helpers/doNotContactPermission';
import {BUSINESS_TASK_ALL_SELLERS_MESSAGE,BUSINESS_TASK_ASSIGNEE_MESSAGE,businessTaskAssignees} from '../helpers/businessPermissions';
import {insertBusinessNote} from '../helpers/businessNotes';
import {setWorkActor} from '../helpers/workAudit';
import {assertActiveAssignee} from '../helpers/activeAssignee';
import {calendarDay,localDay} from '../helpers/workDates';
import {businessCode} from '../helpers/businessWorkflow';
import {createNotice} from '../helpers/notices';
import {monthGrid,postponeError,taskBucketFor,taskContext,weekEnd} from '../helpers/taskList';
import {TASK_SAVE_CONFLICT_MESSAGE,TASK_SAVE_STALE_PAGE_MESSAGE,sameTaskVersion} from '../helpers/taskSaveConflict';
import {WorkflowError,assertAdmin,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {formatTaskDay} from '../helpers/communicationOutcome';
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import {workMutation,workQuery,type WorkCounts,type WorkData,type WorkMutation,type WorkResult,type WorkTask} from './work.schema';

/**
 * `/_api/work` (spec 111, D15). Sellers see and act on the tasks assigned to them; admins see anyone's (`responsible`) and assign tasks to
 * several sellers at once. Every write runs in a transaction with the actor set for the work journal, locks the business first and checks
 * permissions and No contactar on the server.
 */

type Trx=Transaction<DB>;
type Actor={email:string;role:'admin'|'user';displayName:string};
type TaskRow=Selectable<CrmTasks>;
type AccountRow=Selectable<CrmAccounts>;

/** Type of the tasks created from «Nueva tarea» (the new screens do not ask for a type). */
const MANUAL_TASK_TYPE='followup';
const LIST_PAGE_SIZE=100,DONE_PAGE_SIZE=50,CALENDAR_LIMIT=3000;
/** Shown when a task changed after the client loaded it. */
const TASK_CHANGED='La tarea cambió mientras tanto. Cargá lo último y volvé a intentar.';

/** Filters shared by the list, the calendar and the counts: live tasks of live businesses, in the requested scope. */
function scopedTasks({user,input}:{user:Actor;input:ReturnType<typeof workQuery.parse>}){
 let query=db.selectFrom('crmTasks as t').leftJoin('crmAccounts as a','a.id','t.accountId').where('t.deletedAt','is',null)
  .where(eb=>eb.or([eb('t.accountId','is',null),eb.and([eb('a.deletedAt','is',null),eb('a.mergedIntoId','is',null)])]));
 if(input.accountId)return query.where('t.accountId','=',input.accountId);
 // A seller does not work on archived businesses (only an admin modifies them); her general tasks stay.
 if(user.role!=='admin')query=query.where(eb=>eb.or([eb('t.accountId','is',null),eb('a.archivedAt','is',null)]));
 const responsible=input.responsible??user.email;
 return responsible==='all'?query:query.where('t.assignedUserEmail','=',responsible);
}

/** Assignee of a listed task as the viewer may see it: an admin reads every email and name, a seller only her own (`WorkTask`). */
export function assigneeFields({viewer,email,name,role}:{viewer:{email:string;role:'admin'|'user'};email:string|null;name:string|null;role:string|null}):Pick<WorkTask,'assignedUserEmail'|'assigneeName'|'mine'|'assigneeKind'> {
 const mine=!!email&&email===viewer.email,kind=!email?'none':mine?'mine':role==='admin'?'admin':'seller';
 return viewer.role==='admin'||mine?{assignedUserEmail:email,assigneeName:name,mine,assigneeKind:kind}:{assignedUserEmail:null,assigneeName:null,mine,assigneeKind:kind};
}

async function list(user:Actor,input:ReturnType<typeof workQuery.parse>):Promise<WorkData> {
 if(input.responsible&&input.responsible!==user.email&&user.role!=='admin')throw new CrmForbidden('Solo un administrador puede ver las tareas de otras personas.');
 if(input.accountId){
  const account=await db.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
  if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
  assertBusinessVisible(user,account);
 }
 const now=new Date(),today=localDay(now),sunday=weekEnd({day:today});
 const base=scopedTasks({user,input});
 const overdue=sql<boolean>`(t.due_date<${today}::date OR (t.due_date=${today}::date AND t.due_at IS NOT NULL AND t.due_at<${now}))`;
 const countsRow=await base.where('t.status','=','pending').select([
  sql<string>`count(*)`.as('pending'),sql<string>`count(*) FILTER (WHERE ${overdue})`.as('overdue'),
  sql<string>`count(*) FILTER (WHERE NOT ${overdue} AND t.due_date=${today}::date)`.as('today'),
  sql<string>`count(*) FILTER (WHERE t.due_date>${today}::date AND t.due_date<=${sunday}::date)`.as('thisWeek'),
  sql<string>`count(*) FILTER (WHERE t.due_date>${sunday}::date)`.as('later'),
  sql<string>`count(*) FILTER (WHERE t.account_id IS NULL)`.as('general'),sql<string>`count(*) FILTER (WHERE t.account_id IS NOT NULL)`.as('withBusiness'),
 ]).executeTakeFirstOrThrow();
 const counts=Object.fromEntries(Object.entries(countsRow).map(([key,value])=>[key,Number(value)])) as WorkCounts;
 let filtered=input.filter==='done'?base.where('t.status','=','completed'):base.where('t.status','=','pending');
 if(input.filter==='general')filtered=filtered.where('t.accountId','is',null);
 if(input.filter==='with_business')filtered=filtered.where('t.accountId','is not',null);
 const select=filtered.leftJoin('users as u','u.email','t.assignedUserEmail').selectAll('t').select(['a.nombre as accountName','a.ciudad as city','a.noAnswerStreak','u.displayName as assigneeName','u.role as assigneeRole',
  sql<boolean>`(a.id IS NOT NULL AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (${user.role==='admin'} OR a.assigned_user_email=${user.email} OR a.archived_at IS NULL))`.as('canOpenAccount'),
  sql<string>`(t.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date::text`.as('createdDay'),
  sql<string>`(SELECT count(*) FROM crm_task_postponements p WHERE p.task_id=t.id)`.as('postponedCount')]);
 let rows,total=0,page=input.page,pageSize=LIST_PAGE_SIZE,extra:Partial<WorkData>={};
 if(input.view==='calendar'){
  const month=input.month??today.slice(0,7),grid=monthGrid({month});
  rows=await select.where(sql<string>`t.due_date`,'>=',grid.from).where(sql<string>`t.due_date`,'<=',grid.to).orderBy('t.dueDate').orderBy(sql`t.due_at NULLS LAST`).orderBy('t.id').limit(CALENDAR_LIMIT+1).execute();
  extra={month,from:grid.from,to:grid.to,truncated:rows.length>CALENDAR_LIMIT};rows=rows.slice(0,CALENDAR_LIMIT);total=rows.length;page=1;pageSize=CALENDAR_LIMIT;
 }else{
  pageSize=input.filter==='done'?DONE_PAGE_SIZE:LIST_PAGE_SIZE;
  const ordered=input.filter==='done'?select.orderBy('t.completedAt','desc').orderBy('t.id','desc'):select.orderBy('t.dueDate').orderBy(sql`t.due_at NULLS LAST`).orderBy('t.id');
  [rows,total]=await Promise.all([ordered.limit(pageSize).offset((page-1)*pageSize).execute(),filtered.select(sql<string>`count(*)`.as('n')).executeTakeFirstOrThrow().then(row=>Number(row.n))]);
 }
 const tasks:WorkTask[]=rows.map(row=>{
  const dueDate=calendarDay(row.dueDate),accountId=row.accountId==null?null:String(row.accountId);
  return {id:String(row.id),accountId,accountCode:accountId?businessCode(accountId):null,accountName:row.accountName??null,city:row.city??null,title:row.title,description:row.description,typeId:row.typeId,
   dueDate,dueAt:row.dueAt,status:row.status,kind:row.kind,origin:row.origin,fromAdmin:row.origin==='admin',automatic:row.origin==='automatic',
   context:taskContext({kind:row.kind,noAnswerStreak:row.noAnswerStreak??0,createdDay:row.createdDay}),bucket:row.status==='pending'?taskBucketFor({dueDate,dueAt:row.dueAt,today,now}):null,
   ...assigneeFields({viewer:user,email:row.assignedUserEmail,name:row.assigneeName??null,role:row.assigneeRole??null}),completedAt:row.completedAt,result:row.result,updatedAt:row.updatedAt,postponedCount:Number(row.postponedCount),canOpenAccount:!!row.canOpenAccount};
 });
 const [types,assignableUsers]=await Promise.all([
  db.selectFrom('crmWorkTypes').selectAll().orderBy('name').execute(),
  user.role==='admin'?db.selectFrom('users').select(['email','displayName','role']).where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('displayName').execute():Promise.resolve([]),
 ]);
 return {view:input.view,tasks,counts,total,page,pageSize,...extra,types,assignableUsers:assignableUsers.map(u=>({email:u.email,displayName:u.displayName,role:u.role==='admin'?'admin':'user'}))};
}

/** GET /_api/work */
export async function get(request:Request){
 try{
  const {user}=await getServerUserSession(request);
  return jsonResponse(await list(user,workQuery.parse(queryParams(request))));
 }catch(error){return errorJson(error);}
}

/** Loads and locks a live task with its business (business first, as every write path does). */
async function lockTask(trx:Trx,taskId:string):Promise<{task:TaskRow;account:AccountRow|null}> {
 const found=await trx.selectFrom('crmTasks').select('accountId').where('id','=',taskId).where('deletedAt','is',null).executeTakeFirst();
 if(!found)throw new WorkflowError('No encontramos esa tarea. Puede que la hayan borrado.',404);
 await lockAccounts(trx,[found.accountId]);
 const task=await trx.selectFrom('crmTasks').selectAll().where('id','=',taskId).where('deletedAt','is',null).forUpdate().executeTakeFirst();
 if(!task)throw new WorkflowError('No encontramos esa tarea. Puede que la hayan borrado.',404);
 const account=task.accountId==null?null:await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(task.accountId)).executeTakeFirstOrThrow();
 return {task,account};
}

/**
 * Who may act on an existing task: an admin, or the seller it is assigned to. Its business must be live; for a seller it must not be
 * archived or No contactar (read-only, decision 1C).
 */
function assertTaskWritable(user:Actor,task:TaskRow,account:AccountRow|null):void {
 if(account){
  if(account.mergedIntoId)throw new CrmForbidden('Este negocio se fusionó con otro. Abrí el negocio que quedó.');
  assertAccountReadable(user,account);
  if(user.role!=='admin'&&account.doNotContact)throw new CrmForbidden(DO_NOT_CONTACT_READ_ONLY);
 }
 if(user.role!=='admin'&&task.assignedUserEmail!==user.email)throw new CrmForbidden('La tarea corresponde a otra persona.');
}

/** The assignees of a new task: the actor by default; several users or every active seller only for admins. All must be active users. */
async function resolveAssignees(trx:Trx,{user,assignees}:{user:Actor;assignees:string[]|'all_sellers'|undefined}):Promise<string[]> {
 if(!assignees)return [user.email];
 const own=Array.isArray(assignees)&&assignees.length===1&&assignees[0]===user.email;
 if(!own)assertAdmin({user,message:'Solo un administrador puede asignar tareas a otras personas.'});
 if(assignees==='all_sellers'){
  const sellers=(await trx.selectFrom('users').select('email').where('role','=','user').where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('email').execute()).map(row=>row.email);
  if(!sellers.length)throw new WorkflowError('No hay vendedores activos para asignar la tarea.',400);
  return sellers;
 }
 const unique=[...new Set(assignees)];
 const found=await trx.selectFrom('users').select(['email','deactivatedAt']).where('email','in',unique).execute();
 for(const email of unique){
  const row=found.find(item=>item.email===email);
  if(!row)throw new WorkflowError('Una de las personas elegidas no existe.',400);
  if(row.deactivatedAt)throw new WorkflowError('Elegí personas activas. Una de las elegidas está inactiva.',400);
 }
 return unique;
}

/**
 * Owner decision N14: a task about a business goes only to its effective responsible (the original owner too while referred) or to the
 * acting admin herself; never to «Todos los vendedores». 400 with a Spanish message otherwise. General tasks are not checked here.
 */
function assertBusinessTaskAssignees({user,account,assignees}:{user:Actor;account:AccountRow;assignees:readonly string[]|'all_sellers'}):void {
 if(assignees==='all_sellers')throw new WorkflowError(BUSINESS_TASK_ALL_SELLERS_MESSAGE,400,'TASK_ASSIGNEE_NOT_RESPONSIBLE');
 const allowed=businessTaskAssignees({account,actor:user});
 if(assignees.some(email=>!allowed.includes(email)))throw new WorkflowError(BUSINESS_TASK_ASSIGNEE_MESSAGE,400,'TASK_ASSIGNEE_NOT_RESPONSIBLE');
}

/** A timed task: the instant has to fall on the chosen Argentine day. */
function dueInstant({dueDate,dueAt}:{dueDate:string;dueAt?:string|null}):Date|null {
 const instant=dueAt?new Date(dueAt):null;
 if(instant&&localDay(instant)!==dueDate)throw new WorkflowError('La fecha y hora deben pertenecer al mismo día en Argentina.',400);
 return instant;
}

/** «Nueva tarea»: one task per assignee (shared batch id), «Del admin» when an admin assigns it to someone else, and its notice. */
async function createTasks(trx:Trx,user:Actor,input:Extract<WorkMutation,{action:'task_save'}>):Promise<WorkResult> {
 const requestKey=input.requestKey!;
 const replay=await trx.selectFrom('crmTasks').select(['id','createdByEmail','assignmentBatchId']).where('requestKey','=',requestKey).executeTakeFirst();
 if(replay){
  if(replay.createdByEmail!==user.email)throw new WorkflowError('Ese intento ya se usó para otra tarea.',409,'REQUEST_KEY_REUSED');
  const ids=replay.assignmentBatchId?(await trx.selectFrom('crmTasks').select('id').where('assignmentBatchId','=',replay.assignmentBatchId).orderBy('id').execute()).map(row=>String(row.id)):[String(replay.id)];
  return {id:String(replay.id),ids,batchId:replay.assignmentBatchId};
 }
 let account:AccountRow|null=null;
 if(input.accountId){
  await lockAccounts(trx,[input.accountId]);
  account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst()??null;
  if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
  if(user.role==='admin'){if(account.mergedIntoId)throw new CrmForbidden('Este negocio se fusionó con otro. Abrí el negocio que quedó.');assertAccountReadable(user,account);}
  else assertAccountWritable(user,account);
  if(input.assignees==='all_sellers')assertBusinessTaskAssignees({user,account,assignees:'all_sellers'});
 }
 const today=localDay();
 if(input.dueDate<today)throw new WorkflowError('Elegí hoy o una fecha posterior.',400);
 const dueAt=dueInstant(input);
 const assignees=await resolveAssignees(trx,{user,assignees:input.assignees});
 if(account)assertBusinessTaskAssignees({user,account,assignees});
 const batchId=assignees.length>1?randomUUID():null;
 const ids:string[]=[];
 for(const [index,assignee] of assignees.entries()){
  const origin=user.role==='admin'&&assignee!==user.email?'admin':'self';
  const row=await trx.insertInto('crmTasks').values({accountId:input.accountId??null,title:input.title,description:input.description||null,typeId:MANUAL_TASK_TYPE,assignedUserEmail:assignee,
   dueDate:input.dueDate,dueAt,kind:'manual',origin,createdByEmail:user.email,assignmentBatchId:batchId,requestKey:index===0?requestKey:null}).returning('id').executeTakeFirstOrThrow();
  ids.push(String(row.id));
  // «Del admin»: the notice never names the admin.
  if(origin==='admin')await createNotice(trx,{userEmail:assignee,kind:'task_assigned',accountId:input.accountId??null,link:'/tasks',
   title:`Tenés una tarea nueva del admin: ${input.title}`,body:account?`${account.nombre} · ${businessCode(account.id)} · para el ${formatTaskDay({day:input.dueDate})}`:`Tarea general · para el ${formatTaskDay({day:input.dueDate})}`});
 }
 // «Nota (opcional)»: one real business note for the whole batch, in the same transaction (a replay returned above, so it never repeats).
 if(account&&input.note){assertAccountNoteWritable(user,account);await insertBusinessNote(trx,{accountId:String(account.id),authorEmail:user.email,body:input.note});}
 return {id:ids[0]!,ids,batchId};
}

/** Edit of a pending task (title, description, date, time and, for an admin, a single new assignee). */
async function editTask(trx:Trx,user:Actor,input:Extract<WorkMutation,{action:'task_save'}>):Promise<WorkResult> {
 const {task,account}=await lockTask(trx,input.id!);
 assertTaskWritable(user,task,account);
 if(task.status!=='pending')throw new WorkflowError('Solo se pueden editar tareas pendientes.',409,'TASK_NOT_PENDING');
 if(input.accountId!==undefined&&String(input.accountId??'')!==String(task.accountId??''))throw new WorkflowError('Una tarea no se mueve a otro negocio.',400);
 if(!input.expectedUpdatedAt)throw new WorkflowError(TASK_SAVE_STALE_PAGE_MESSAGE,400);
 const dueAt=dueInstant(input);
 let assignee=task.assignedUserEmail,origin=task.origin;
 if(input.assignees!==undefined){
  if(input.assignees==='all_sellers'||input.assignees.length!==1)throw new WorkflowError('Al editar, la tarea queda para una sola persona.',400);
  if(input.assignees[0]!==task.assignedUserEmail){assertAdmin({user,message:'Solo un administrador puede cambiar a quién le toca una tarea.'});assignee=input.assignees[0]!;if(account)assertBusinessTaskAssignees({user,account,assignees:[assignee]});await assertActiveAssignee(trx,{next:assignee,previous:task.assignedUserEmail});if(task.origin!=='automatic')origin=assignee===user.email?'self':'admin';}
 }
 const fields={title:input.title,description:input.description||null,dueDate:input.dueDate,dueAt,assignedUserEmail:assignee,origin};
 if(!sameTaskVersion(task.updatedAt,input.expectedUpdatedAt)){
  const same=task.title===fields.title&&(task.description??null)===fields.description&&calendarDay(task.dueDate)===fields.dueDate&&(task.dueAt?.getTime()??null)===(dueAt?.getTime()??null)&&task.assignedUserEmail===assignee;
  if(same)return {id:String(task.id)};
  throw new WorkflowError(TASK_SAVE_CONFLICT_MESSAGE,409,'TASK_CHANGED');
 }
 if(input.dueDate<localDay()&&input.dueDate!==calendarDay(task.dueDate))throw new WorkflowError('Elegí hoy o una fecha posterior.',400);
 await trx.updateTable('crmTasks').set({...fields,updatedAt:sql`now()`}).where('id','=',String(task.id)).execute();
 if(assignee!==task.assignedUserEmail&&origin==='admin')await createNotice(trx,{userEmail:assignee,kind:'task_assigned',accountId:task.accountId==null?null:String(task.accountId),link:'/tasks',
  title:`Tenés una tarea nueva del admin: ${input.title}`,body:account?`${account.nombre} · ${businessCode(account.id)} · para el ${formatTaskDay({day:input.dueDate})}`:`Tarea general · para el ${formatTaskDay({day:input.dueDate})}`});
 return {id:String(task.id)};
}

/** Throws 409 when the client saw another version of the task. */
const assertVersion=(task:TaskRow,expected:string|undefined)=>{if(expected&&!sameTaskVersion(task.updatedAt,expected))throw new WorkflowError(TASK_CHANGED,409,'TASK_CHANGED');};

async function mutate(trx:Trx,user:Actor,input:WorkMutation):Promise<WorkResult> {
 await setWorkActor(trx,user);
 switch(input.action){
  case 'type_save':{
   assertAdmin({user,message:'Solo un administrador puede configurar tipos.'});
   if(input.id===MANUAL_TASK_TYPE&&!input.active)throw new WorkflowError('«Seguimiento» lo usan las tareas nuevas y las automáticas: no se puede desactivar.',400);
   await trx.insertInto('crmWorkTypes').values({id:input.id,name:input.name,agenda:input.agenda,active:input.active}).onConflict(oc=>oc.column('id').doUpdateSet({name:input.name,agenda:input.agenda,active:input.active})).execute();
   return {id:input.id};
  }
  case 'task_save':return input.id?editTask(trx,user,input):createTasks(trx,user,input);
  case 'task_status':{
   const {task,account}=await lockTask(trx,input.id);
   assertTaskWritable(user,task,account);
   if(task.status!=='pending')throw new WorkflowError('Esta tarea ya fue completada o cancelada.',409,'TASK_NOT_PENDING');
   assertVersion(task,input.expectedUpdatedAt);
   await trx.updateTable('crmTasks').set({status:input.status,result:input.result||null,completedAt:input.status==='completed'?sql`now()`:null,updatedAt:sql`now()`}).where('id','=',input.id).execute();
   return {id:input.id};
  }
  case 'task_postpone':{
   const {task,account}=await lockTask(trx,input.taskId);
   assertTaskWritable(user,task,account);
   if(task.status!=='pending')throw new WorkflowError('Solo se posponen tareas pendientes.',409,'TASK_NOT_PENDING');
   assertVersion(task,input.expectedUpdatedAt);
   const fromDate=calendarDay(task.dueDate),error=postponeError({reasonCode:input.reasonCode,reasonText:input.reasonText,date:input.date,dueDate:fromDate,today:localDay()});
   if(error)throw new WorkflowError(error,400);
   await trx.insertInto('crmTaskPostponements').values({taskId:String(task.id),accountId:task.accountId==null?null:String(task.accountId),fromDate,toDate:input.date,reasonCode:input.reasonCode,reasonText:input.reasonText?.trim()||null,actorEmail:user.email}).execute();
   await trx.updateTable('crmTasks').set({dueDate:input.date,dueAt:null,updatedAt:sql`now()`}).where('id','=',String(task.id)).execute();
   return {id:String(task.id),dueDate:input.date};
  }
  case 'task_delete':{
   const {task,account}=await lockTask(trx,input.id);
   assertTaskWritable(user,task,account);
   // A seller deletes only what she created for herself; automatic and «Del admin» tasks are closed with «Hecha» or cancelled.
   if(user.role!=='admin'&&(task.origin!=='self'||task.createdByEmail!==user.email))throw new CrmForbidden('Esta tarea no la creaste vos: marcala como hecha o cancelala.');
   await trx.updateTable('crmTasks').set({deletedAt:sql`now()`,updatedAt:sql`now()`}).where('id','=',input.id).execute();
   return {id:input.id};
  }
 }
}

/** POST /_api/work */
export async function post(request:Request){
 try{
  const {user}=await getServerUserSession(request);
  const input=workMutation.parse(await parseBody(request));
  return jsonResponse(await db.transaction().execute(trx=>mutate(trx,user,input)));
 }catch(error){return errorJson(error);}
}
