import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {handle as timeline} from '../src/endpoints/business_timeline_GET';
import type {OutputType,TimelineItem} from '../src/endpoints/business_timeline_GET.schema';
import {handle as communicate} from '../src/endpoints/business_communication_POST';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import {handle as decide} from '../src/endpoints/business_sale_POST';
import {handle as notes} from '../src/endpoints/business_notes_POST';
import {handle as verification} from '../src/endpoints/business_verification_POST';
import {post as commercial} from '../src/endpoints/commercial';
import {localDay} from '../src/helpers/workDates';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-203: GET /_api/business/timeline («Historia», D12). */
const read=(user:TestUser,accountId:string,extra:Record<string,string>={})=>call<OutputType&ApiError>(timeline,{user,path:'/_api/business/timeline',query:{accountId,...extra}});
const kinds=(items:TimelineItem[])=>items.map(item=>item.kind);
type Handler=(request:Request)=>Promise<Response>;
try{
 const seller=await makeUser({role:'user',tag:'tl-seller',displayName:'Marta Vendedora'}),admin=await makeUser({role:'admin',tag:'tl-admin',displayName:'Admin Secreto'}),other=await makeUser({role:'user',tag:'tl-other'});
 const account=await makeAccount({assignedUserEmail:seller.email,verified:false});
 const post=async<T>(user:TestUser,handler:Handler,body:Record<string,unknown>,label:string)=>expectStatus(await call<T>(handler,{user,body}),200,label);

 await post(seller,communicate,{accountId:account,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'},note:'Atendió el dueño'},'communication');
 await post(seller,notes,{accountId:account,body:'Tiene 6 cabañas',requestKey:randomUUID()},'note');
 await post(seller,changeStatus,{accountId:account,status:'interested',expectedStatus:'in_conversation',reason:'Pidió precios'},'seller manual');
 const sold=await post<{saleId:string}>(seller,changeStatus,{accountId:account,status:'sold_pending',expectedStatus:'interested'},'sold');
 await post(admin,decide,{action:'reject',saleId:sold.saleId,reason:'Falta el pago',retakeOn:localDay()},'reject');
 await post(admin,changeStatus,{accountId:account,status:'contacted',expectedStatus:'interested',reason:'Corrección del admin'},'admin manual');
 await post(admin,notes,{accountId:account,body:'Nota del admin',requestKey:randomUUID()},'admin note');
 await post(seller,verification,{action:'verify',accountId:account},'verify');
 await sql`INSERT INTO crm_inbound_messages(id,channel,match_method,from_address,from_name,text_body,status,source,external_id,account_id,received_at)
  VALUES(gen_random_uuid(),'whatsapp','phone','5493442000000','Dueño','¡Hola! Me interesa','registered','userscript',${'tl-'+randomUUID()},${account},now())`.execute(db);
 await post(admin,commercial,{action:'account_save',id:account,nombre:'Renombrado '+randomUUID().slice(0,4),assignedUserEmail:other.email},'reassign');

 const adminView=expectStatus(await read(admin,account),200,'admin timeline');
 assert.equal(adminView.nextCursor,null);
 const all=adminView.items;
 for(const kind of ['communication','note','status_change','verified','assignment','task_created','inbound'])assert.ok(kinds(all).includes(kind as TimelineItem['kind']),`timeline has ${kind}: ${kinds(all).join(',')}`);
 const changes=all.filter((item):item is Extract<TimelineItem,{kind:'status_change'}>=>item.kind==='status_change');
 const origins=changes.map(item=>item.origin);
 for(const origin of ['automatic','seller','admin','sale_rejected'])assert.ok(origins.includes(origin as never),`status origin ${origin}: ${origins.join(',')}`);
 assert.equal(changes.find(item=>item.origin==='sale_rejected')?.reason,'Falta el pago');
 assert.equal(changes.find(item=>item.origin==='seller'&&item.to==='interested')?.actorName,'Marta Vendedora');
 assert.equal(changes.find(item=>item.origin==='automatic')?.reason,null,'automatic changes carry no reason');
 assert.ok(all.every((item,index)=>index===0||new Date(all[index-1]!.at).getTime()>=new Date(item.at).getTime()),'newest first');
 const assignment=all.find((item):item is Extract<TimelineItem,{kind:'assignment'}>=>item.kind==='assignment');
 assert.equal(assignment?.fromName,'Marta Vendedora');

 // A seller never sees an admin's name. Owner decision 2026-12-19: the business is now another seller's, and the original owner may read it (read only), still without the admin's name.
 assert.ok(!JSON.stringify(expectStatus(await read(seller,account),200,'former owner reads it').items).includes('Admin Secreto'),'no admin name for the former owner');
 const sellerView=expectStatus(await read(other,account),200,'new owner timeline').items;
 const adminNote=sellerView.find((item):item is Extract<TimelineItem,{kind:'note'}>=>item.kind==='note'&&item.body==='Nota del admin');
 assert.equal(adminNote?.authorName,null);assert.equal(adminNote?.byAdmin,true);assert.equal(adminNote?.canDelete,false);
 assert.ok(!JSON.stringify(sellerView).includes('Admin Secreto'),'no admin name anywhere');

 // Filters and keyset pagination.
 assert.deepEqual([...new Set(kinds(expectStatus(await read(admin,account,{filter:'notes'}),200,'notes').items))],['note']);
 assert.deepEqual([...new Set(kinds(expectStatus(await read(admin,account,{filter:'contacts'}),200,'contacts').items))],['communication']);
 assert.deepEqual([...new Set(kinds(expectStatus(await read(admin,account,{filter:'messages'}),200,'messages').items))],['inbound']);
 const pages:TimelineItem[]=[];let cursor:string|null=null;
 do{const page:OutputType=expectStatus(await read(admin,account,{limit:'3',...(cursor?{cursor}:{})}),200,'page');pages.push(...page.items);cursor=page.nextCursor;}while(cursor);
 assert.deepEqual(pages.map(item=>item.id),all.map(item=>item.id),'pages concatenate to the full timeline without gaps or repeats');

 // Smoke N4: a business created through the CRM and its person (added, then edited) appear in Historia; the admin's name never reaches the seller.
 const created=await post<{id:string}>(admin,commercial,{action:'account_save',requestKey:randomUUID(),nombre:'Alta '+randomUUID().slice(0,6),rubro:'Alojamiento',ciudad:'Colón',assignedUserEmail:seller.email},'create');
 const person=await post<{id:string}>(seller,commercial,{action:'contact_save',accountId:created.id,name:'Carla',isPrimary:true},'person added');
 await post(seller,commercial,{action:'contact_save',accountId:created.id,id:person.id,name:'Carla Gómez',isPrimary:true},'person edited');
 const fresh=expectStatus(await read(seller,created.id),200,'fresh timeline').items;
 const persons=fresh.filter(item=>item.kind==='person');
 assert.deepEqual(persons.map(item=>item.kind==='person'&&[item.added,item.personName,item.actorName]),[[false,'Carla Gómez','Marta Vendedora'],[true,'Carla','Marta Vendedora']]);
 const born=fresh.find(item=>item.kind==='business_created');
 assert.ok(born&&born.kind==='business_created');assert.equal(born.actorName,null,'the seller does not see the admin who created it');

 // Smoke 2: an «Editar» of the data shows in Historia with the field labels; a postponed task keeps its original date in «Tarea creada».
 await post(seller,commercial,{action:'account_save',id:created.id,nombre:(await db.selectFrom('crmAccounts').select('nombre').where('id','=',created.id).executeTakeFirstOrThrow()).nombre,telefono:'03447 421100',perfilInstagram:'alta.hotel'},'edit data');
 const edited=expectStatus(await read(seller,created.id),200,'edited timeline').items.find((item):item is Extract<TimelineItem,{kind:'data_updated'}>=>item.kind==='data_updated');
 assert.deepEqual([edited?.fields,edited?.actorName],[['telefono','perfilInstagram'],'Marta Vendedora']);
 await post(seller,communicate,{accountId:created.id,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}},'follow-up task');
 const task=await db.selectFrom('crmTasks').select(['id','dueDate']).where('accountId','=',created.id).where('status','=','pending').where('origin','=','automatic').executeTakeFirstOrThrow();
 const original=String((await sql<{d:string}>`SELECT due_date::text AS d FROM crm_tasks WHERE id=${task.id}`.execute(db)).rows[0]!.d);
 await sql`INSERT INTO crm_task_postponements(task_id,account_id,from_date,to_date,reason_code,actor_email) VALUES(${task.id},${created.id},${original}::date,${original}::date+3,'no_answer',${seller.email})`.execute(db);
 await sql`UPDATE crm_tasks SET due_date=due_date+3 WHERE id=${task.id}`.execute(db);
 const createdTask=expectStatus(await read(seller,created.id),200,'postponed timeline').items.find((item):item is Extract<TimelineItem,{kind:'task_created'}>=>item.kind==='task_created'&&item.taskId===String(task.id));
 assert.equal(createdTask?.dueDate,original,'«Tarea creada» shows the original due date');

 // Review of ac1001ca: `account_updated` rows with no labelled field show nothing, but they no longer leave a page short: a page of 3 still
 // holds 3 items when 6 such rows are the newest ones, and paging still covers everything once.
 const noisy=await makeAccount({assignedUserEmail:seller.email});
 for(let i=0;i<3;i++)await db.insertInto('crmAccountNotes').values({accountId:noisy,body:`Nota ${i}`,authorEmail:seller.email,createdAt:new Date(Date.now()-60000*(10-i))}).execute();
 for(let i=0;i<6;i++)await sql`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata,created_at) VALUES(${noisy},'account_updated',${admin.email},'Admin',${JSON.stringify({before:{id:noisy,updatedAt:'a'},after:{id:noisy,updatedAt:'b'}})}::jsonb,now()+make_interval(secs=>${i}))`.execute(db);
 const firstNoisy=expectStatus(await read(admin,noisy,{limit:'3'}),200,'noisy page');
 assert.equal(firstNoisy.items.filter(item=>item.kind==='note').length,3,'the page fills past the unlabelled rows');
 const noisyAll:string[]=[];let noisyCursor:string|null=null;
 do{const page:OutputType=expectStatus(await read(admin,noisy,{limit:'2',...(noisyCursor?{cursor:noisyCursor}:{})}),200,'noisy paging');noisyAll.push(...page.items.map(item=>item.id));noisyCursor=page.nextCursor;}while(noisyCursor);
 assert.deepEqual(noisyAll,expectStatus(await read(admin,noisy,{limit:'100'}),200,'noisy all').items.map(item=>item.id));

 // Smoke 3 m5/C6/C11: archive lines, cancelled tasks and channel attempts reach Historia; a referral's responsible change is told once.
 {const extra=await makeAccount({assignedUserEmail:seller.email});
  await sql`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata,created_at) VALUES(${extra},'account_archived',${admin.email},'Admin Secreto',${JSON.stringify({reason:'Cerró por temporada'})}::text::jsonb,now()-interval '3 minutes')`.execute(db);
  await db.insertInto('crmTasks').values({accountId:extra,title:'Volver a contactar',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay() as never,status:'cancelled',result:'El negocio se archivó'} as never).execute();
  await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,created_at,updated_at,last_actor_email) VALUES(gen_random_uuid(),${extra},${extra},'whatsapp','+5493447000000',${seller.email},'whatsapp_opened',now()-interval '2 minutes',now()-interval '2 minutes',${seller.email})`.execute(db);
  await sql`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata,created_at) VALUES(${extra},'leandro_referral_changed',${seller.email},'Marta Vendedora',${JSON.stringify({before:{referredToLeandro:false},after:{referredToLeandro:true,referralMode:'handover'}})}::text::jsonb,now()-interval '1 minute'),(${extra},'account_updated',${seller.email},'Marta Vendedora',${JSON.stringify({before:{assignedUserEmail:seller.email},after:{assignedUserEmail:admin.email}})}::text::jsonb,now()-interval '1 minute')`.execute(db);
  const items=expectStatus(await read(seller,extra,{limit:'100'}),200,'smoke 3 history').items;
  const archived=items.find(item=>item.kind==='archived');
  assert.ok(archived&&archived.kind==='archived'&&archived.archived&&archived.reason==='Cerró por temporada'&&archived.byAdmin,'archive line with its reason, by «el admin»');
  assert.ok(items.some(item=>item.kind==='task_cancelled'&&item.title==='Volver a contactar'&&item.reason==='El negocio se archivó'),'cancelled task line');
  // Review of bc0f83ee: another person's cancelled manual task (and its result) never reaches the seller; the admin reads it.
  await db.insertInto('crmTasks').values({accountId:extra,title:'Tarea privada de otro',typeId:'followup',assignedUserEmail:other.email,dueDate:localDay() as never,status:'cancelled',result:'Motivo privado',kind:'manual',origin:'admin'} as never).execute();
  assert.equal(expectStatus(await read(seller,extra,{limit:'100'}),200,'seller hidden task').items.some(item=>item.kind==='task_cancelled'&&item.title==='Tarea privada de otro'),false,'someone else\'s cancelled task is hidden from the seller');
  assert.ok(expectStatus(await read(admin,extra,{limit:'100'}),200,'admin sees task').items.some(item=>item.kind==='task_cancelled'&&item.title==='Tarea privada de otro'),'the admin reads every cancelled task');
  assert.ok(items.some(item=>item.kind==='channel_opened'&&item.channel==='whatsapp'),'WhatsApp attempt line');
  assert.equal(items.filter(item=>item.kind==='communication').length,0,'an opened channel is never a contact');
  assert.equal(items.filter(item=>item.kind==='referral').length,1,'the referral line is there');
  assert.equal(items.filter(item=>item.kind==='assignment').length,0,'its responsible change is not repeated');
  assert.ok(items.some(item=>item.kind==='channel_opened')&&expectStatus(await read(seller,extra,{limit:'100',filter:'messages'}),200,'messages filter').items.some(item=>item.kind==='channel_opened'),'attempts show under Mensajes');}

 // Spec 112 D: a journal row written through the assistant carries via:'mcp' and shows as viaAssistant.
 {const viaAccount=await makeAccount({assignedUserEmail:seller.email,verified:false});
  await sql`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata,created_at) VALUES(${viaAccount},'account_updated',${seller.email},'Marta Vendedora',${JSON.stringify({via:'mcp',before:{id:viaAccount,telefono:'1'},after:{id:viaAccount,telefono:'2'}})}::text::jsonb,now()),(${viaAccount},'account_updated',${seller.email},'Marta Vendedora',${JSON.stringify({before:{id:viaAccount,telefono:'2'},after:{id:viaAccount,telefono:'3'}})}::text::jsonb,now()-interval '1 minute')`.execute(db);
  const updates=expectStatus(await read(seller,viaAccount),200,'via timeline').items.filter((item):item is Extract<TimelineItem,{kind:'data_updated'}>=>item.kind==='data_updated');
  assert.deepEqual(updates.map(item=>item.viaAssistant),[true,false],'only the via:mcp row is marked');}

 // Unknown business 404; schema errors 400.
 expectStatus(await read(admin,'999999999'),404,'missing');
 expectStatus(await read(admin,account,{limit:'500'}),400,'limit');
 console.log('business timeline tests passed');
}finally{await finish();}
