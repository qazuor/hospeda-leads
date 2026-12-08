import assert from 'node:assert/strict';
import {get as readNotices,post as mutateNotices} from '../src/endpoints/notices';
import type {MutationOutput,OutputType} from '../src/endpoints/notices.schema';
import {createNotice,dailyNoticeText,ensureDailyNotices} from '../src/helpers/notices';
import {localDay} from '../src/helpers/workDates';
import {noticeEmailDueAt} from '../src/helpers/noticeSchedule';
import {addDaysTo} from '../src/helpers/businessWorkflow';
import {call,db,expectStatus,finish,makeAccount,makeUser,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-209: GET/POST /_api/notices (D14, «Avisos» and Configuración switches). */
const load=(user:TestUser)=>call<OutputType&ApiError>(readNotices,{user,path:'/_api/notices'});
const save=(user:TestUser,body:Record<string,unknown>)=>call<MutationOutput&ApiError>(mutateNotices,{user,path:'/_api/notices',body});
const today=localDay();
try{
 const seller=await makeUser({role:'user',tag:'nt-seller'}),other=await makeUser({role:'user',tag:'nt-other'});
 const account=await makeAccount({assignedUserEmail:seller.email});
 for(const [due,title] of [[today,'Hoy'],[today,'Hoy 2'],[addDaysTo(today,-2),'Vencida']] as const)
  await db.insertInto('crmTasks').values({accountId:account,title,typeId:'followup',assignedUserEmail:seller.email,dueDate:due,kind:'manual',origin:'self'}).execute();

 // GET creates today's daily notices once (idempotent per day).
 const first=expectStatus(await load(seller),200,'first');
 assert.deepEqual(first.notices.map(n=>n.kind).sort(),['task_overdue','tasks_today']);
 assert.equal(first.notices.find(n=>n.kind==='tasks_today')?.title,dailyNoticeText.tasks_today(2).title);
 assert.equal(expectStatus(await load(seller),200,'second').notices.length,2,'no duplicates on reload');
 assert.ok(Object.values(first.preferences).every(Boolean),'every switch on by default');

 // Mark read: only own notices count.
 const replied=await createNotice(db,{userEmail:seller.email,kind:'business_replied',accountId:account,title:'Te respondió un negocio'});
 assert.ok(replied);
 assert.equal(expectStatus(await save(other,{action:'read',ids:[replied]}),200,'other').updated,0);
 assert.equal(expectStatus(await save(seller,{action:'read',ids:[replied]}),200,'read').updated,1);
 assert.ok(!expectStatus(await load(seller),200,'after read').notices.some(n=>n.id===replied));
 assert.equal(expectStatus(await save(seller,{action:'read_all'}),200,'read all').updated,2);
 assert.equal(expectStatus(await load(seller),200,'empty').notices.length,0);

 // Spec 115 T-001: delivery marks (and sweeps that match nothing) do not bump the work live version; reading does.
 const liveWork=async()=>(await db.selectFrom('appSettings').select('value').where('key','=','crm_live_version:work').executeTakeFirstOrThrow()).value;
 const beforeMarks=await liveWork();
 await db.updateTable('crmNotices').set({pushedAt:new Date(),emailClaimedAt:new Date(),emailAttempts:1}).where('id','=',replied).execute();
 await db.updateTable('crmNotices').set({pushClaimedAt:new Date()}).where('id','=','-1').execute();
 assert.equal(await liveWork(),beforeMarks,'delivery marks keep the live version');
 await db.updateTable('crmNotices').set({readAt:null}).where('id','=',replied).execute();
 assert.notEqual(await liveWork(),beforeMarks,'a visible change bumps the live version');
 await db.updateTable('crmNotices').set({readAt:new Date()}).where('id','=',replied).execute();
 const beforeInsert=await liveWork();
 const transient=await createNotice(db,{userEmail:seller.email,kind:'sale_decided',accountId:account,title:'Temporal'});
 assert.ok(transient);assert.notEqual(await liveWork(),beforeInsert,'creating a notice bumps the live version');
 const beforeDelete=await liveWork();
 await db.deleteFrom('crmNotices').where('id','=',transient).execute();
 assert.notEqual(await liveWork(),beforeDelete,'deleting a notice bumps the live version');

 // Preferences: a switched-off kind is not created.
 const prefs=expectStatus(await save(seller,{action:'preferences',preferences:{business_replied:false}}),200,'prefs').preferences;
 assert.equal(prefs?.business_replied,false);assert.equal(prefs?.sale_decided,true);
 assert.equal(await createNotice(db,{userEmail:seller.email,kind:'business_replied',accountId:account,title:'x'}),null);
 assert.equal(expectStatus(await load(seller),200,'prefs read').preferences.business_replied,false);
 expectStatus(await save(seller,{action:'preferences',preferences:{unknown_kind:true}}),400,'unknown kind');
 expectStatus(await save(seller,{action:'read',ids:[]}),400,'empty ids');

 // Spec 115 T-002/T-005: per-channel switches, every one on by default, merged per key and validated per channel.
 const channels=expectStatus(await load(other),200,'channels').channels;
 assert.ok(Object.values(channels.push).every(Boolean)&&Object.values(channels.email).every(Boolean),'every channel switch on by default');
 assert.equal(channels.email.daily_summary,true);assert.ok(!('tasks_today' in channels.email));
 assert.equal(expectStatus(await save(other,{action:'channel_preferences',channel:'push',preferences:{sale_decided:false}}),200,'push prefs').channels?.push.sale_decided,false);
 const emailSaved=expectStatus(await save(other,{action:'channel_preferences',channel:'email',preferences:{daily_summary:false}}),200,'email prefs').channels;
 assert.equal(emailSaved?.email.daily_summary,false);assert.equal(emailSaved?.push.sale_decided,false,'saving one channel keeps the other');
 const reloaded=expectStatus(await load(other),200,'channels reload');
 assert.equal(reloaded.channels.push.sale_decided,false);assert.equal(reloaded.channels.email.daily_summary,false);assert.equal(reloaded.preferences.sale_decided,true,'the CRM column is untouched');
 expectStatus(await save(other,{action:'channel_preferences',channel:'push',preferences:{daily_summary:false}}),400,'summary is email only');
 expectStatus(await save(other,{action:'channel_preferences',channel:'email',preferences:{task_overdue:false}}),400,'daily kinds have no email');

 // Spec 115 T-004: non-daily notices get email_due_at and wait for push; daily ones from GET are never pushed nor mailed; the 08:00 path pushes them.
 const delivery=async(id:string)=>db.selectFrom('crmNotices').select(['emailDueAt','pushedAt','createdAt']).where('id','=',id).executeTakeFirstOrThrow();
 const sale=await createNotice(db,{userEmail:other.email,kind:'sale_decided',accountId:account,title:'Venta confirmada'});
 assert.ok(sale);
 const saleRow=await delivery(sale);
 assert.ok(saleRow.emailDueAt&&Math.abs(saleRow.emailDueAt.getTime()-noticeEmailDueAt({createdAt:saleRow.createdAt}).getTime())<10_000,'email due two hours later, or at 08:00 at night');
 assert.equal(saleRow.pushedAt,null);
 const silent=await createNotice(db,{userEmail:other.email,kind:'task_assigned',accountId:account,title:'Tarea',push:false});
 assert.ok(silent);assert.ok((await delivery(silent)).pushedAt,'push: false stores it as pushed');
 const dailyFromGet=await db.selectFrom('crmNotices').select(['emailDueAt','pushedAt']).where('userEmail','=',seller.email).where('kind','in',['tasks_today','task_overdue']).execute();
 assert.equal(dailyFromGet.length,2);
 assert.ok(dailyFromGet.every(row=>row.emailDueAt===null&&row.pushedAt!==null),'daily notices from GET: no email, no push');
 const morning=await makeUser({role:'user',tag:'nt-morning'});
 await db.insertInto('crmTasks').values({accountId:account,title:'Mañana',typeId:'followup',assignedUserEmail:morning.email,dueDate:today,kind:'manual',origin:'self'}).execute();
 await ensureDailyNotices(db,{userEmail:morning.email,today,push:true});
 const morningRow=await db.selectFrom('crmNotices').select(['emailDueAt','pushedAt']).where('userEmail','=',morning.email).where('kind','=','tasks_today').executeTakeFirstOrThrow();
 assert.equal(morningRow.pushedAt,null,'the 08:00 path leaves daily notices pending for push');assert.equal(morningRow.emailDueAt,null);
 console.log('notices tests passed');
}finally{await finish();}
