import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';
import {get,post} from '../src/endpoints/work';
import {handle as liveVersion} from '../src/endpoints/live_version_GET';
import {handle as timeline} from '../src/endpoints/business_timeline_GET';
import type {WorkData,WorkResult} from '../src/endpoints/work.schema';
import type {OutputType as LiveVersion} from '../src/endpoints/live_version_GET.schema';
import {localDay} from '../src/helpers/workDates';
import {addDaysTo} from '../src/helpers/businessWorkflow';
import {BUSINESS_TASK_ALL_SELLERS_MESSAGE,BUSINESS_TASK_ASSIGNEE_MESSAGE} from '../src/helpers/businessPermissions';

/**
 * Spec 111 T-210: «Mis tareas» (`/_api/work`). General tasks, admin multi-assignment («Todos los vendedores», shared batch, «Del admin»
 * without the admin's name, `task_assigned` notices), «Hecha», «Posponer» with a mandatory reason (history and postponements table),
 * list groups and counts, calendar grid, permissions and No contactar on every write, replays by `requestKey` and live versions.
 */

const today=localDay(),tomorrow=addDaysTo(today,1);
const read=async(user:TestUser,query:Record<string,string>={},status=200)=>expectStatus(await call<WorkData&ApiError>(get,{user,query}),status,'GET work '+JSON.stringify(query));
const write=async(user:TestUser,body:Record<string,unknown>,status=200)=>expectStatus(await call<WorkResult&ApiError>(post,{user,body}),status,'POST work '+JSON.stringify(body));
const version=async(id:string)=>(await db.selectFrom('crmTasks').select('updatedAt').where('id','=',id).executeTakeFirstOrThrow()).updatedAt.toISOString();
const live=async(user:TestUser)=>(await call<LiveVersion>(liveVersion,{user})).data.domains!;

try{
 // Every live trigger bumps a domain, the dropped management tables are gone and the new spec 111 tables are live.
 const legacy=await sql<{name:string}>`SELECT t.tgname AS name FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal AND p.proname='bump_crm_live_version'`.execute(db);
 assert.deepEqual(legacy.rows,[],'Every live trigger must bump a domain');
 const liveTables=(await sql<{table:string}>`SELECT DISTINCT c.relname AS table FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND p.proname='bump_crm_live_domain'`.execute(db)).rows.map(row=>row.table);
 for(const table of ['crm_tasks','crm_task_postponements','crm_notices','crm_account_sales','crm_account_notes','crm_business_requests','crm_account_reports','crm_work_types'])assert(liveTables.includes(table),`${table} must bump a live domain`);
 for(const table of ['leads','lead_notes','lead_journal','crm_stages','crm_pipeline_events','crm_objections'])assert(!liveTables.includes(table),`${table} must be gone`);

 const admin=await makeUser({role:'admin',tag:'work-admin',displayName:'Leandro Admin'});
 const seller=await makeUser({role:'user',tag:'work-seller'}),other=await makeUser({role:'user',tag:'work-other'});
 // Smoke N11: a pending invitation is never an active seller.
 const invited=await makeUser({role:'user',tag:'work-invited',invited:true});
 const inactive=await makeUser({role:'user',tag:'work-inactive'});await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',inactive.email).execute();
 const own=await makeAccount({nombre:'Cabañas del Palmar '+randomUUID().slice(0,4),assignedUserEmail:seller.email,ciudad:'Colón'});
 const foreign=await makeAccount({assignedUserEmail:other.email});
 const dnc=await makeAccount({assignedUserEmail:seller.email,doNotContact:true});
 const archived=await makeAccount({assignedUserEmail:seller.email,archived:true});
 assert.equal((await call(get,{user:{...seller,cookie:''}})).status,401);

 // Nueva tarea (seller): business or «Tarea general», exactly one; never before today; never another seller's business.
 const key=()=>randomUUID();
 await write(seller,{action:'task_save',title:'Sin contexto',dueDate:today,requestKey:key()},400);
 await write(seller,{action:'task_save',title:'Ambos',accountId:own,general:true,dueDate:today,requestKey:key()},400);
 await write(seller,{action:'task_save',title:'Pasado',accountId:own,dueDate:addDaysTo(today,-1),requestKey:key()},400);
 await write(seller,{action:'task_save',title:'Ajena',accountId:foreign,dueDate:today,requestKey:key()},403);
 await write(seller,{action:'task_save',title:'No contactar',accountId:dnc,dueDate:today,requestKey:key()},403);
 await write(seller,{action:'task_save',title:'Archivado',accountId:archived,dueDate:today,requestKey:key()},403);
 await write(seller,{action:'task_save',title:'Para otra',accountId:own,dueDate:today,assignees:[other.email],requestKey:key()},403);
 await write(seller,{action:'task_save',title:'Hora de otro día',accountId:own,dueDate:today,dueAt:`${tomorrow}T10:00:00-03:00`,requestKey:key()},400);
 const liveBefore=await live(seller);
 const ownKey=key();
 const ownTask=await write(seller,{action:'task_save',title:'Mandar fotos',accountId:own,dueDate:today,requestKey:ownKey});
 const liveAfter=await live(seller);
 assert.notEqual(liveAfter.work,liveBefore.work,'Task writes bump work');assert.notEqual(liveAfter.business,liveBefore.business,'Task writes bump business');
 assert.equal(liveAfter.communication,liveBefore.communication,'Task writes do not bump communication');
 assert.deepEqual(await write(seller,{action:'task_save',title:'Mandar fotos',accountId:own,dueDate:today,requestKey:ownKey}),{id:ownTask.id,ids:[ownTask.id],batchId:null},'A retry returns the same task');
 await write(other,{action:'task_save',title:'Robo de clave',general:true,dueDate:today,requestKey:ownKey},409);
 const general=await write(seller,{action:'task_save',title:'Renovar el celular',general:true,dueDate:addDaysTo(today,30),requestKey:key()});
 const stored=await db.selectFrom('crmTasks').selectAll().where('id','in',[ownTask.id,general.id]).orderBy('id').execute();
 assert.deepEqual(stored.map(t=>[t.kind,t.origin,t.assignedUserEmail,t.createdByEmail,t.accountId==null]),[['manual','self',seller.email,seller.email,false],['manual','self',seller.email,seller.email,true]]);

 // Admin multi-assignment: several sellers or «Todos los vendedores» → one task per seller, shared batch, «Del admin», notices.
 await write(admin,{action:'task_save',title:'Con inactiva',general:true,dueDate:today,assignees:[seller.email,inactive.email],requestKey:key()},400);
 await write(admin,{action:'task_save',title:'Inexistente',general:true,dueDate:today,assignees:['nadie-'+randomUUID()+'@example.com'],requestKey:key()},400);
 // Owner decision N14: a task about a business goes only to its responsible seller (or the admin herself), never to several sellers,
 // another seller or «Todos los vendedores»; nothing is created when it is refused.
 const tasksOfOwn=async()=>Number((await db.selectFrom('crmTasks').select(eb=>eb.fn.countAll<string>().as('n')).where('accountId','=',own).executeTakeFirstOrThrow()).n);
 const beforeRefused=await tasksOfOwn();
 const notResponsible=await write(admin,{action:'task_save',title:'Para otra vendedora',accountId:own,dueDate:tomorrow,assignees:[other.email],requestKey:key()},400);
 assert.deepEqual([notResponsible.error,notResponsible.code],[BUSINESS_TASK_ASSIGNEE_MESSAGE,'TASK_ASSIGNEE_NOT_RESPONSIBLE']);
 assert.equal((await write(admin,{action:'task_save',title:'Para las dos',accountId:own,dueDate:tomorrow,assignees:[seller.email,other.email],requestKey:key()},400)).error,BUSINESS_TASK_ASSIGNEE_MESSAGE);
 assert.equal((await write(admin,{action:'task_save',title:'Para todos',accountId:own,dueDate:tomorrow,assignees:'all_sellers',requestKey:key()},400)).error,BUSINESS_TASK_ALL_SELLERS_MESSAGE);
 assert.equal(await tasksOfOwn(),beforeRefused,'A refused assignment creates nothing');
 const forOwner=await write(admin,{action:'task_save',title:'Visitar la feria',accountId:own,dueDate:tomorrow,assignees:[seller.email],requestKey:key()});
 assert.equal(forOwner.ids?.length,1);assert.equal(forOwner.batchId,null);
 assert.deepEqual(await db.selectFrom('crmTasks').select(['assignedUserEmail','origin']).where('id','=',forOwner.id).executeTakeFirstOrThrow(),{assignedUserEmail:seller.email,origin:'admin'});
 const adminOnBusiness=await write(admin,{action:'task_save',title:'Revisar la ficha',accountId:own,dueDate:tomorrow,assignees:[admin.email],requestKey:key()});
 assert.equal((await db.selectFrom('crmTasks').select('origin').where('id','=',adminOnBusiness.id).executeTakeFirstOrThrow()).origin,'self','The admin keeps creating business tasks for herself');
 const multi=await write(admin,{action:'task_save',title:'Visitar la feria',general:true,dueDate:tomorrow,assignees:[seller.email,other.email],requestKey:key()});
 assert.equal(multi.ids?.length,2);assert(multi.batchId);
 const multiRows=await db.selectFrom('crmTasks').selectAll().where('assignmentBatchId','=',multi.batchId!).orderBy('id').execute();
 assert.deepEqual(multiRows.map(t=>[t.accountId,t.origin,t.kind]),[[null,'admin','manual'],[null,'admin','manual']]);
 assert.deepEqual(new Set(multiRows.map(t=>t.assignedUserEmail)),new Set([seller.email,other.email]));
 const allSellers=await write(admin,{action:'task_save',title:'Leer la guía nueva',general:true,dueDate:today,assignees:'all_sellers',requestKey:key()});
 // Smoke N11: a pending invitation (no password yet) is not an active seller.
 const activeSellers=(await db.selectFrom('users').select('email').where('role','=','user').where('deactivatedAt','is',null).where(({exists,selectFrom})=>exists(selectFrom('userPasswords').select('userPasswords.id').whereRef('userPasswords.userId','=','users.id'))).execute()).map(u=>u.email);
 assert.equal(allSellers.ids?.length,activeSellers.length,'One task per active seller');
 assert(!(await db.selectFrom('crmTasks').select('assignedUserEmail').where('assignmentBatchId','=',allSellers.batchId!).execute()).some(t=>t.assignedUserEmail===inactive.email||t.assignedUserEmail===admin.email||t.assignedUserEmail===invited.email));
 const selfAdmin=await write(admin,{action:'task_save',title:'Propia del admin',general:true,dueDate:today,requestKey:key()});
 assert.equal((await db.selectFrom('crmTasks').select('origin').where('id','=',selfAdmin.id).executeTakeFirstOrThrow()).origin,'self');
 const notices=await db.selectFrom('crmNotices').selectAll().where('userEmail','=',seller.email).where('kind','=','task_assigned').execute();
 assert.equal(notices.length,3,'One notice per admin task');
 assert(notices.every(n=>!n.title.includes('Leandro')&&!n.body.includes('Leandro')),'The admin is never named');
 await db.updateTable('users').set({noticePreferences:sql`'{"task_assigned":false}'::jsonb`}).where('email','=',other.email).execute();
 await write(admin,{action:'task_save',title:'Silenciada',general:true,dueDate:today,assignees:[other.email],requestKey:key()});
 assert.equal((await db.selectFrom('crmNotices').select('id').where('userEmail','=',other.email).where('kind','=','task_assigned').execute()).length,2,'A switched-off notice is not created (the two earlier ones stay)');
 // N14 + owner decision 2026-12-02: in «Pedir ayuda» the seller is still the responsible (the admin may add tasks for her); any other seller is refused.
 const referred=await makeAccount({assignedUserEmail:other.email});
 await db.updateTable('crmAccounts').set({referredToLeandro:true,referralMode:'help',referredOriginalOwnerEmail:other.email}).where('id','=',referred).execute();
 await write(admin,{action:'task_save',title:'Llamar al dueño',accountId:referred,dueDate:tomorrow,assignees:[other.email],requestKey:key()});
 assert.equal((await write(admin,{action:'task_save',title:'Llamar al dueño',accountId:referred,dueDate:tomorrow,assignees:[seller.email],requestKey:key()},400)).error,BUSINESS_TASK_ASSIGNEE_MESSAGE);
 // «Pasárselo al admin»: the admin is the responsible; the seller who handed it over can no longer receive its tasks.
 const handedOver=await makeAccount({assignedUserEmail:admin.email});
 await db.updateTable('crmAccounts').set({referredToLeandro:true,referralMode:'handover',referredOriginalOwnerEmail:other.email}).where('id','=',handedOver).execute();
 await write(admin,{action:'task_save',title:'Llamar al dueño',accountId:handedOver,dueDate:tomorrow,assignees:[admin.email],requestKey:key()});
 assert.equal((await write(admin,{action:'task_save',title:'Llamar al dueño',accountId:handedOver,dueDate:tomorrow,assignees:[other.email],requestKey:key()},400)).error,BUSINESS_TASK_ASSIGNEE_MESSAGE);
 // A task assigned before N14 to another seller still shows in the business tab (legacy data is not rewritten).
 await db.insertInto('crmTasks').values({accountId:own,title:'Tarea vieja de otra vendedora',typeId:'followup',assignedUserEmail:other.email,dueDate:addDaysTo(today,5),kind:'manual',origin:'admin'}).execute();

 // Automatic task with context; overdue task.
 await db.updateTable('crmAccounts').set({noAnswerStreak:2}).where('id','=',own).execute();
 const auto=await db.insertInto('crmTasks').values({accountId:own,title:'Volver a llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:addDaysTo(today,-2),kind:'next_contact',origin:'automatic'}).returning('id').executeTakeFirstOrThrow();
 const later=await db.insertInto('crmTasks').values({accountId:own,title:'Retomar',typeId:'followup',assignedUserEmail:seller.email,dueDate:addDaysTo(today,60),kind:'retake',origin:'automatic'}).returning('id').executeTakeFirstOrThrow();

 // Smoke 3 m11: a seller's task on a business she cannot open is flagged, so the list never links to a dead record.
 const stranded=await db.insertInto('crmTasks').values({accountId:handedOver,title:'Tarea en negocio ajeno',typeId:'followup',assignedUserEmail:seller.email,dueDate:addDaysTo(today,3),kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 {const flagged=new Map((await read(seller)).tasks.map(t=>[t.id,t]));
  assert.equal(flagged.get(String(stranded.id))?.canOpenAccount,true,'A live business owned by someone else opens read-only');
  assert.equal(flagged.get(String(auto.id))?.canOpenAccount,true,'Her own business can be opened');
  await db.deleteFrom('crmTasks').where('id','=',stranded.id).execute();}
 {const archived=await makeAccount({assignedUserEmail:admin.email});await db.updateTable('crmAccounts').set({archivedAt:new Date()}).where('id','=',archived).execute();
  const dead=await db.insertInto('crmTasks').values({accountId:archived,title:'Tarea en negocio ajeno archivado',typeId:'followup',assignedUserEmail:seller.email,dueDate:addDaysTo(today,3),kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
  assert.ok(!(await read(seller)).tasks.some(t=>t.id===String(dead.id)),'A task on an archived business of someone else never reaches the seller, so it never links to a record she cannot open');
  await db.deleteFrom('crmTasks').where('id','=',dead.id).execute();}
 // List: groups, counts, labels, privacy.
 const mine=await read(seller);
 const byId=new Map(mine.tasks.map(t=>[t.id,t]));
 assert.equal(byId.get(String(auto.id))?.bucket,'overdue');assert.equal(byId.get(String(auto.id))?.context,'no atendió 2 veces');assert.equal(byId.get(String(auto.id))?.automatic,true);
 assert.equal(byId.get(ownTask.id)?.bucket,'today');assert.equal(byId.get(ownTask.id)?.accountCode,'H'+own);assert.equal(byId.get(ownTask.id)?.city,'Colón');
 assert.equal(byId.get(String(later.id))?.bucket,'later');assert.match(byId.get(String(later.id))?.context??'',/^no le interesaba en /);
 const adminTask=mine.tasks.find(t=>t.id===String(multiRows.find(r=>r.assignedUserEmail===seller.email)!.id))!;
 assert.equal(adminTask.fromAdmin,true);assert(!('createdByEmail' in adminTask),'The creator is not exposed');
 assert.equal(byId.get(general.id)?.accountId,null);
 assert(!mine.tasks.some(t=>t.assignedUserEmail!==seller.email),'A seller sees only her tasks');
 assert.equal(mine.counts.pending,mine.total);assert(mine.counts.overdue>=1);assert.equal(mine.counts.general+mine.counts.withBusiness,mine.counts.pending);
 assert.equal(mine.counts.overdue+mine.counts.today+mine.counts.thisWeek+mine.counts.later,mine.counts.pending);
 assert.deepEqual(mine.assignableUsers,[],'Sellers do not get the user list');
 assert((await read(seller,{filter:'general'})).tasks.every(t=>t.accountId===null));
 assert((await read(seller,{filter:'with_business'})).tasks.every(t=>t.accountId!==null));
 await read(seller,{responsible:'all'},403);await read(seller,{responsible:other.email},403);
 // Owner decision 2026-12-19: the tasks of a foreign live business are readable (read only) and never name another assignee.
 { const foreignTasks=await read(seller,{accountId:foreign});assert.ok(foreignTasks.tasks.every(t=>t.assignedUserEmail===null||t.mine),'no other assignee email for a seller'); }
 const team=await read(admin,{responsible:'all'});
 assert(team.assignableUsers.some(u=>u.email===seller.email));assert(!team.assignableUsers.some(u=>u.email===inactive.email));
 const ficha=await read(seller,{accountId:own});
 // The business tab lists every pending task of the business, but a seller never reads other people's email or name.
 const othersTask=ficha.tasks.find(t=>t.title==='Tarea vieja de otra vendedora');
 assert.ok(othersTask,'The business tab lists every pending task of the business');
 assert.deepEqual([othersTask.assignedUserEmail,othersTask.assigneeName,othersTask.mine,othersTask.assigneeKind],[null,null,false,'seller']);
 const adminsTask=ficha.tasks.find(t=>t.id===adminOnBusiness.id);
 assert.ok(adminsTask);assert.deepEqual([adminsTask.assignedUserEmail,adminsTask.assigneeName,adminsTask.assigneeKind],[null,null,'admin']);
 assert(!JSON.stringify(ficha.tasks).includes(other.email)&&!JSON.stringify(ficha.tasks).includes(admin.email)&&!JSON.stringify(ficha.tasks).includes('Leandro Admin'),'No other email or name reaches the seller');
 const ownInFicha=ficha.tasks.find(t=>t.id===forOwner.id)!;assert.deepEqual([ownInFicha.assignedUserEmail,ownInFicha.mine,ownInFicha.assigneeKind],[seller.email,true,'mine']);
 // An admin reads every assignee.
 const adminFicha=await read(admin,{accountId:own});
 assert.equal(adminFicha.tasks.find(t=>t.id===othersTask.id)?.assignedUserEmail,other.email);
 assert.deepEqual([adminFicha.tasks.find(t=>t.id===adminOnBusiness.id)?.assigneeName,adminFicha.tasks.find(t=>t.id===adminOnBusiness.id)?.assigneeKind],['Leandro Admin','mine']);
 await read(seller,{bogus:'1'},400);

 // Calendar: Monday–Sunday grid of the month.
 const calendar=await read(seller,{view:'calendar',month:today.slice(0,7)});
 assert.equal(calendar.view,'calendar');assert(calendar.from!<=`${today.slice(0,7)}-01`&&calendar.to!>=`${today.slice(0,7)}-28`);
 assert(calendar.tasks.some(t=>t.id===ownTask.id));assert(calendar.tasks.every(t=>t.dueDate>=calendar.from!&&t.dueDate<=calendar.to!));

 // Edit with version; conflict; admin reassignment.
 await write(seller,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today},400);
 const v1=await version(ownTask.id);
 await write(seller,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today,expectedUpdatedAt:v1});
 await write(seller,{action:'task_save',id:ownTask.id,title:'Otro título',dueDate:today,expectedUpdatedAt:v1},409);
 await write(seller,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today,expectedUpdatedAt:v1},200);
 await write(other,{action:'task_save',id:ownTask.id,title:'Ajena',dueDate:today,expectedUpdatedAt:await version(ownTask.id)},403);
 await write(seller,{action:'task_save',id:ownTask.id,title:'Para otra',dueDate:today,assignees:[other.email],expectedUpdatedAt:await version(ownTask.id)},403);
 // N14: reassigning a business task to a seller who is not its responsible is refused; to the admin herself it is allowed.
 assert.equal((await write(admin,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today,assignees:[other.email],expectedUpdatedAt:await version(ownTask.id)},400)).error,BUSINESS_TASK_ASSIGNEE_MESSAGE);
 await write(admin,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today,assignees:[admin.email],expectedUpdatedAt:await version(ownTask.id)});
 assert.deepEqual(await db.selectFrom('crmTasks').select(['assignedUserEmail','origin']).where('id','=',ownTask.id).executeTakeFirstOrThrow(),{assignedUserEmail:admin.email,origin:'self'});
 await write(admin,{action:'task_save',id:ownTask.id,title:'Mandar fotos y precios',dueDate:today,assignees:[seller.email],expectedUpdatedAt:await version(ownTask.id)});

 // Posponer: reason required (text with «Otro», 3–300), later date, history, postponements table.
 const pv=await version(String(auto.id));
 await write(seller,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:pv,reasonCode:'other',date:tomorrow},400);
 await write(seller,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:pv,reasonCode:'no_answer',reasonText:'ok',date:tomorrow},400);
 await write(seller,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:pv,reasonCode:'no_answer',date:addDaysTo(today,-1)},400);
 await write(other,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:pv,reasonCode:'no_answer',date:tomorrow},403);
 await write(seller,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:'2000-01-01T00:00:00.000Z',reasonCode:'no_answer',date:tomorrow},409);
 const postponed=await write(seller,{action:'task_postpone',taskId:String(auto.id),expectedUpdatedAt:pv,reasonCode:'asked_other_day',reasonText:'Vuelve el lunes',date:tomorrow});
 assert.equal(postponed.dueDate,tomorrow);
 const postponement=await db.selectFrom('crmTaskPostponements').selectAll().where('taskId','=',String(auto.id)).executeTakeFirstOrThrow();
 assert.deepEqual([String(postponement.accountId),postponement.reasonCode,postponement.reasonText,postponement.actorEmail],[own,'asked_other_day','Vuelve el lunes',seller.email]);
 assert.equal((await read(seller)).tasks.find(t=>t.id===String(auto.id))?.postponedCount,1);
 const history=expectStatus(await call<{items:{kind:string;reasonCode?:string}[]}>(timeline,{user:seller,query:{accountId:own,filter:'all'}}),200,'timeline');
 assert(history.items.some(item=>item.kind==='task_postponed'&&item.reasonCode==='asked_other_day'),'A postponement appears in the business history');
 const generalPostponed=await write(seller,{action:'task_postpone',taskId:general.id,expectedUpdatedAt:await version(general.id),reasonCode:'not_reached',date:addDaysTo(today,31)});
 assert.equal(generalPostponed.dueDate,addDaysTo(today,31),'General tasks are postponed too');

 // «Hecha», cancel, already done, delete rules.
 await write(other,{action:'task_status',id:ownTask.id,status:'completed'},403);
 await write(seller,{action:'task_status',id:ownTask.id,status:'completed',expectedUpdatedAt:'2000-01-01T00:00:00.000Z'},409);
 await write(seller,{action:'task_status',id:ownTask.id,status:'completed'});
 await write(seller,{action:'task_status',id:ownTask.id,status:'completed'},409);
 const done=await read(seller,{filter:'done'});
 assert(done.tasks.some(t=>t.id===ownTask.id&&t.status==='completed'&&t.completedAt&&t.bucket===null));
 await write(seller,{action:'task_delete',id:String(later.id)},403);
 await write(seller,{action:'task_delete',id:adminTask.id},403);
 await write(seller,{action:'task_status',id:String(later.id),status:'cancelled'});
 await write(seller,{action:'task_delete',id:general.id});
 assert((await db.selectFrom('crmTasks').select('deletedAt').where('id','=',general.id).executeTakeFirstOrThrow()).deletedAt);
 await write(seller,{action:'task_delete',id:general.id},404);

 // No contactar after the fact: the seller's tasks of that business are read-only, the admin still acts.
 const dncTask=await db.insertInto('crmTasks').values({accountId:dnc,title:'Pendiente',typeId:'followup',assignedUserEmail:seller.email,dueDate:today}).returning('id').executeTakeFirstOrThrow();
 const dncResult=await write(seller,{action:'task_status',id:String(dncTask.id),status:'completed'},403);
 assert.equal(dncResult.code,'DO_NOT_CONTACT_READ_ONLY');
 await write(admin,{action:'task_status',id:String(dncTask.id),status:'cancelled'});

 // «Nota (opcional)»: a business task saves one real note in the same transaction; a replay never repeats it; a general task keeps it as description.
 // A fresh business keeps the counts above untouched.
 const noted=await makeAccount({assignedUserEmail:seller.email});
 const notesOf=async(accountId:string)=>db.selectFrom('crmAccountNotes').select(['authorEmail','body']).where('accountId','=',accountId).where('deletedAt','is',null).orderBy('id').execute();
 await write(seller,{action:'task_save',title:'Nota larga',accountId:noted,dueDate:today,note:'x'.repeat(4001),requestKey:key()},400);
 await write(seller,{action:'task_save',title:'Nota en general',general:true,dueDate:today,note:'no',requestKey:key()},400);
 await write(seller,{action:'task_save',title:'Nota en ajena',accountId:foreign,dueDate:today,note:'no',requestKey:key()},403);
 assert.deepEqual(await notesOf(noted),[],'Rejected notes leave nothing behind');
 const noteKey=key();
 const withNote=await write(seller,{action:'task_save',title:'Con nota',accountId:noted,dueDate:today,note:'  Pidió precios  ',requestKey:noteKey});
 assert.deepEqual(await notesOf(noted),[{authorEmail:seller.email,body:'Pidió precios'}]);
 assert.deepEqual(await write(seller,{action:'task_save',title:'Con nota',accountId:noted,dueDate:today,note:'  Pidió precios  ',requestKey:noteKey}),{id:withNote.id,ids:[withNote.id],batchId:null});
 assert.equal((await notesOf(noted)).length,1,'A replayed requestKey does not repeat the note');
 await write(seller,{action:'task_save',title:'Nota vacía',accountId:noted,dueDate:today,note:'   ',requestKey:key()});
 assert.equal((await notesOf(noted)).length,1,'An empty note creates nothing');
 const generalWithText=await write(seller,{action:'task_save',title:'General con detalle',general:true,dueDate:today,description:'Detalle',requestKey:key()});
 assert.equal((await db.selectFrom('crmTasks').select('description').where('id','=',generalWithText.id).executeTakeFirstOrThrow()).description,'Detalle');

 // Removed actions answer 400; types are admin-only and «Seguimiento» stays active.
 for(const action of ['activity_save','activity_delete','task_reschedule','followup_settings'])await write(seller,{action,id:ownTask.id},400);
 await write(seller,{action:'type_save',id:'demo',name:'Demo',agenda:false,active:true},403);
 await write(admin,{action:'type_save',id:'followup',name:'Seguimiento',agenda:false,active:false},400);
 console.log('Work: general tasks, admin multi-assignment with batches and private «Del admin» notices, list groups, counts, calendar, edit conflicts, postpone with reason and history, Hecha, delete rules, No contactar and live versions passed');
}finally{await finish();}
