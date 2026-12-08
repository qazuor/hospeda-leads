import assert from 'node:assert/strict';
import {get as readNotices,post as mutateNotices} from '../src/endpoints/notices';
import type {MutationOutput,OutputType} from '../src/endpoints/notices.schema';
import {createNotice,dailyNoticeText} from '../src/helpers/notices';
import {localDay} from '../src/helpers/workDates';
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

 // Preferences: a switched-off kind is not created.
 const prefs=expectStatus(await save(seller,{action:'preferences',preferences:{business_replied:false}}),200,'prefs').preferences;
 assert.equal(prefs?.business_replied,false);assert.equal(prefs?.sale_decided,true);
 assert.equal(await createNotice(db,{userEmail:seller.email,kind:'business_replied',accountId:account,title:'x'}),null);
 assert.equal(expectStatus(await load(seller),200,'prefs read').preferences.business_replied,false);
 expectStatus(await save(seller,{action:'preferences',preferences:{unknown_kind:true}}),400,'unknown kind');
 expectStatus(await save(seller,{action:'read',ids:[]}),400,'empty ids');
 console.log('notices tests passed');
}finally{await finish();}
