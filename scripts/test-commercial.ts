import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {get as detail,post as commercial} from '../src/endpoints/commercial';
import type {CommercialDetail,CommercialResult} from '../src/endpoints/commercial.schema';
import {handle as myBusinesses} from '../src/endpoints/my_businesses_GET';
import type {OutputType as MyBusinessesOutput} from '../src/endpoints/my_businesses_GET.schema';
import {handle as home} from '../src/endpoints/home_GET';
import type {OutputType as HomeOutput} from '../src/endpoints/home_GET.schema';
import {handle as list} from '../src/endpoints/leads_GET';
import type {OutputType as ListOutput} from '../src/endpoints/leads_GET.schema';
import {handle as communicate} from '../src/endpoints/business_communication_POST';
import {localDay} from '../src/helpers/workDates';
import {ARCHIVED_TASK_RESULT} from '../src/endpoints/commercial';
import {TRASHED_TASK_RESULT} from '../src/helpers/businessWorkflow';
import {get as review} from '../src/endpoints/admin_review';
import {handle as duplicates} from '../src/endpoints/leads_duplicates_GET';
import {EDIT_DNC_DUPLICATE_MESSAGE} from '../src/helpers/businessDuplicateMatch';
import type {OutputType as ReviewOutput} from '../src/endpoints/admin_review.schema';
import {handle as decideSaleEndpoint} from '../src/endpoints/business_sale_POST';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-204/T-205/T-206: «Agregar negocio», ficha detail, Datos, derivation, No contactar, admin actions and both lists. */
const save=(user:TestUser,body:Record<string,unknown>)=>call<CommercialResult&ApiError>(commercial,{user,path:'/_api/commercial',body});
const open=(user:TestUser,accountId:string)=>call<CommercialDetail&ApiError>(detail,{user,path:'/_api/commercial',query:{accountId}});
const mine=(user:TestUser,query:Record<string,string>={})=>call<MyBusinessesOutput&ApiError>(myBusinesses,{user,path:'/_api/my_businesses',query});
const advanced=(user:TestUser,query:Record<string,string>={})=>call<ListOutput&ApiError>(list,{user,path:'/_api/leads',query});
const word=`Qx${stamp.replace(/[0-9]/g,d=>'klmnopqrst'[Number(d)]!)}`;
const today=localDay();
try{
 const seller=await makeUser({role:'user',tag:'cm-seller',displayName:'Vendedora Comercial'}),other=await makeUser({role:'user',tag:'cm-other'}),admin=await makeUser({role:'admin',tag:'cm-admin'});
 // Smoke M3: the referral goes to the admin role (oldest active admin), never to a user looked up by name; a «Leandro» seller changes nothing.
 await makeUser({role:'user',tag:'leandro',displayName:'Leandro'});
 // M-C: an admin who never accepted the invitation (no password) is skipped even with the lowest id.
 const minId=(await db.selectFrom('users').select(db.fn.min('id').as('min')).executeTakeFirstOrThrow()).min as number;
 const ghostAdmin=await db.insertInto('users').values({id:minId-1,email:`ghost-admin-${randomUUID()}@example.com`,displayName:'Ghost',role:'admin'}).returning('email').executeTakeFirstOrThrow();

 // --- «Agregar negocio» ---
 expectStatus(await save(seller,{action:'account_save',nombre:`Posada ${word}`,ciudad:'Colón'}),400,'rubro required');
 const key=randomUUID();
 const created=expectStatus(await save(seller,{action:'account_save',requestKey:key,nombre:`Posada ${word} del Monte`,rubro:'Alojamiento',ciudad:'Colón',telefono:'3447 400 100',personName:'Rosa',personRole:'Dueña'}),200,'create');
 assert.equal(created.created,true);
 assert.deepEqual(expectStatus(await save(seller,{action:'account_save',requestKey:key,nombre:`Posada ${word} del Monte`,rubro:'Alojamiento',ciudad:'Colón'}),200,'retry'),{id:created.id,created:false},'a retry returns the same business');
 const row=await db.selectFrom('crmAccounts').selectAll().where('id','=',created.id).executeTakeFirstOrThrow();
 assert.equal(row.assignedUserEmail,seller.email);assert.ok(row.verifiedAt,'a created business is verified');assert.equal(row.status,'new');
 const person=await db.selectFrom('crmContacts').select(['name','position','isPrimary']).where('accountId','=',created.id).executeTakeFirstOrThrow();
 assert.deepEqual([person.name,person.position,person.isPrimary],['Rosa','Dueña',true]);
 assert.deepEqual((await db.selectFrom('crmAccountClassifications').select('tipo').where('accountId','=',created.id).execute()).map(r=>r.tipo),['Alojamiento']);
 expectStatus(await save(seller,{action:'account_save',nombre:`Posada ${word} 2`,rubro:'Alojamiento',assignedUserEmail:other.email}),403,'seller cannot pick another responsible');
 // Smoke B1: Mercado Libre and several «Otros links» (verification_urls, one per line) round-trip; a link that is not a URL is a 400.
 expectStatus(await save(seller,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,perfilMercadoLibre:'https://listado.mercadolibre.com.ar/posada',verificationUrls:'https://a.example/1\nhttps://b.example/2'}),200,'save links');
 const withLinks=expectStatus(await open(seller,created.id),200,'links detail').account;
 assert.deepEqual([withLinks.perfilMercadoLibre,withLinks.verificationUrls],['https://listado.mercadolibre.com.ar/posada','https://a.example/1\nhttps://b.example/2']);
 expectStatus(await save(seller,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,verificationUrls:'no es un link'}),400,'invalid other link');

 // Similar business: almost the same name in the same city, or the same phone → 409 DUPLICATE_BLOCKED; only an admin confirms.
 const dup=expectStatus(await save(other,{action:'account_save',nombre:`Posada ${word} del Monte`,rubro:'Alojamiento',ciudad:'Colon'}),409,'duplicate name');
 assert.equal(dup.code,'DUPLICATE_BLOCKED');assert.ok(Array.isArray(dup.candidates)&&dup.candidates.length>0);assert.equal(dup.requestable,true);
 assert.equal(expectStatus(await save(other,{action:'account_save',nombre:`Otro nombre ${word}`,rubro:'Gastronomía',telefono:'+54 3447 40-0100'}),409,'duplicate phone').code,'DUPLICATE_BLOCKED');
 expectStatus(await save(other,{action:'account_save',nombre:`Posada ${word} del Monte`,rubro:'Alojamiento',ciudad:'Colón',confirmDuplicate:true}),409,'seller cannot confirm');
 expectStatus(await save(admin,{action:'account_save',nombre:`Posada ${word} del Monte`,rubro:'Alojamiento',ciudad:'Colón',confirmDuplicate:true}),200,'admin confirms');
 // Owner decision 2026-12-02: a «casi igual» name (word by word: typos, abbreviations, order) blocks in the same city whatever its trigram
 // score, with a message that says which business and what matched; an email shared with another business blocks in any city.
 const rio=expectStatus(await save(seller,{action:'account_save',nombre:`Cabañas del Río ${word}`,rubro:'Alojamiento',ciudad:'Colón',email:`rio.${word.toLowerCase()}@example.com`}),200,'rio').id;
 for(const nombre of [`cabanios del rio ${word}`,`Cab. del Río ${word}`,`Rio Cabañas ${word}`]){
  const blocked=expectStatus(await save(other,{action:'account_save',nombre,rubro:'Alojamiento',ciudad:'colon'}),409,nombre);
  assert.equal(blocked.code,'DUPLICATE_BLOCKED');assert.equal(blocked.error,`No podés crearlo: “Cabañas del Río ${word}” (H${rio}, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.`);
  assert.ok(!JSON.stringify(blocked).includes('Vendedora Comercial'),'the other seller is never named');
 }
 expectStatus(await save(other,{action:'account_save',nombre:`Cabañas del Sol ${word}`,rubro:'Alojamiento',ciudad:'Colón'}),200,'del Sol only warns');
 expectStatus(await save(other,{action:'account_save',nombre:`cabanios del rio ${word}`,rubro:'Alojamiento',ciudad:'Federación'}),200,'another city only warns');
 // Review fix (cut-offs): 11 identical names in other cities and one low-trigram same-city «casi igual» name; the same-city one must block.
 const drow=[...word].reverse().join('');
 for(const city of ['Federación','Concordia','Paraná','Gualeguaychú','Victoria','Diamante','La Paz','Chajarí','Villaguay','Nogoyá','Rosario del Tala'])
  await makeAccount({nombre:`Cabañas del Río ${drow}`,ciudad:city});
 const localCab=await makeAccount({nombre:`Cab. del Río ${drow}`,assignedUserEmail:seller.email,ciudad:'Colón'});
 const cut=expectStatus(await save(other,{action:'account_save',nombre:`Cabañas del Río ${drow}`,rubro:'Alojamiento',ciudad:'Colón'}),409,'same-city blocker beyond 10 similar');
 assert.equal(cut.code,'DUPLICATE_BLOCKED');assert.equal(cut.error,`No podés crearlo: “Cab. del Río ${drow}” (H${localCab}, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.`);
 assert.ok(Array.isArray(cut.candidates)&&(cut.candidates as {id:string}[]).length===10&&(cut.candidates as {id:string}[]).some(c=>c.id===localCab),'the blocker is in the returned list');
 const byEmail=expectStatus(await save(other,{action:'account_save',nombre:`Kiosco ${word}`,rubro:'Gastronomía',ciudad:'Paraná',email:`RIO.${word.toLowerCase()}@example.com`}),409,'same email');
 assert.equal(byEmail.code,'DUPLICATE_BLOCKED');assert.match(byEmail.error,/tiene el mismo email/);

 // --- Ficha detail ---
 const ficha=expectStatus(await open(seller,created.id),200,'detail');
 assert.equal(ficha.account.code,`H${created.id}`);assert.equal(ficha.account.verified,true);assert.equal(ficha.account.responsibleName,'Vendedora Comercial');
 assert.equal(ficha.canModify,true);assert.deepEqual(ficha.users,[],'sellers do not get the user list');
 assert.equal(ficha.pendingSale,null);assert.equal(ficha.contacts.length,1);
 assert.ok(!('opportunities' in ficha)&&!('stages' in ficha),'no management payload');
 {const foreign=expectStatus(await open(other,created.id),200,'another seller reads it');assert.equal(foreign.canModify,false,'read-only for another seller');assert.equal(foreign.access?.readOnly,true);assert.equal(foreign.access?.requestKind,'transfer');}
 assert.ok(expectStatus(await open(admin,created.id),200,'admin detail').users.length>0);

 // --- Datos: owner edits, only the admin changes the responsible (tasks follow, business_assigned notice) ---
 expectStatus(await save(seller,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,whatsapp:'3447 400 101',classifications:[{tipo:'Alojamiento',subtipo:null},{tipo:'Experiencias',subtipo:null}]}),200,'owner edits');
 assert.equal((await db.selectFrom('crmAccounts').select('whatsapp').where('id','=',created.id).executeTakeFirstOrThrow()).whatsapp,'3447 400 101');
 expectStatus(await save(seller,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,assignedUserEmail:other.email}),403,'seller cannot reassign');
 expectStatus(await save(other,{action:'account_save',id:created.id,nombre:'Robado'}),403,'other seller cannot edit');
 const reg=expectStatus(await call<{createdTask:{id:string}}>(communicate,{user:seller,body:{accountId:created.id,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}}),200,'communication');
 const manual=await db.insertInto('crmTasks').values({accountId:created.id,title:'Manual de la vendedora',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 const adminOwn=await db.insertInto('crmTasks').values({accountId:created.id,title:'Tarea propia del admin',typeId:'followup',assignedUserEmail:admin.email,dueDate:today,kind:'manual',origin:'admin'}).returning('id').executeTakeFirstOrThrow();
 // B-7: a pending invitation cannot be the responsible.
 const invitedSeller=await makeUser({role:'user',tag:'cm-invited',invited:true});
 assert.match(JSON.stringify(expectStatus(await save(admin,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,assignedUserEmail:invitedSeller.email}),400,'invited responsible')),/no aceptó la invitación/);
 expectStatus(await save(admin,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,assignedUserEmail:other.email}),200,'admin reassigns');
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',reg.createdTask.id).executeTakeFirstOrThrow()).assignedUserEmail,other.email,'automatic task follows');
 // Owner decision 2026-12-02: every pending task of the previous responsible moves, manual ones too; an admin's own task stays.
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(manual.id)).executeTakeFirstOrThrow()).assignedUserEmail,other.email,'manual task follows');
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(adminOwn.id)).executeTakeFirstOrThrow()).assignedUserEmail,admin.email,"the admin's own task stays");
 assert.equal((await db.selectFrom('crmNotices').select('kind').where('userEmail','=',other.email).where('kind','=','business_assigned').execute()).length,1);
 expectStatus(await save(admin,{action:'account_save',id:created.id,nombre:`Posada ${word} del Monte`,assignedUserEmail:seller.email}),200,'admin gives it back');

 // --- Personas ---
 const contact=expectStatus(await save(seller,{action:'contact_save',accountId:created.id,name:'Juan',phone:'3447 400 200',isPrimary:true}),200,'contact');
 assert.equal((await db.selectFrom('crmContacts').select('isPrimary').where('accountId','=',created.id).where('name','=','Rosa').executeTakeFirstOrThrow()).isPrimary,false,'only one primary');
 expectStatus(await save(other,{action:'contact_save',accountId:created.id,name:'X'}),403,'other cannot add people');
 expectStatus(await save(seller,{action:'contact_delete',accountId:created.id,id:contact.id}),200,'contact delete');

 // --- Derivar al admin (owner decision 2026-12-02): «Pedir ayuda» / «Pasárselo al admin», switch, close and give back ---
 const taskOf=async(id:string|number)=>(await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(id)).executeTakeFirstOrThrow()).assignedUserEmail;
 const state=async()=>{const r=await db.selectFrom('crmAccounts').select(['referredToLeandro','referralMode','referredOriginalOwnerEmail','assignedUserEmail']).where('id','=',created.id).executeTakeFirstOrThrow();return [r.referredToLeandro,r.referralMode,r.referredOriginalOwnerEmail,r.assignedUserEmail];};
 const notices=async(title:RegExp)=>(await db.selectFrom('crmNotices').select(['title','body','link']).where('userEmail','=',seller.email).where('kind','=','referral_changed').execute()).filter(n=>title.test(n.title));
 const listed=async()=>expectStatus(await mine(seller,{q:`H${created.id}`}),200,'mine').rows.some(r=>r.id===created.id);
 const roleAdmin=(await db.selectFrom('users').select('email').where('role','=','admin').where('deactivatedAt','is',null).where(({exists,selectFrom})=>exists(selectFrom('userPasswords').select('userPasswords.id').whereRef('userPasswords.userId','=','users.id'))).orderBy('id').limit(1).executeTakeFirstOrThrow()).email;
 // «Pedir ayuda»: everything stays with the seller.
 expectStatus(await save(seller,{action:'refer',accountId:created.id,referred:true,mode:'help',note:'Pide hablar con alguien de Hospeda'}),200,'refer help');
 assert.deepEqual(await state(),[true,'help',seller.email,seller.email]);
 assert.equal(await taskOf(reg.createdTask.id),seller.email,'help keeps the tasks with the seller');
 const sellerView=expectStatus(await open(seller,created.id),200,'the seller keeps working a business in help');
 { const text=JSON.stringify(sellerView);for(const email of [roleAdmin,admin.email,other.email])assert.ok(!text.includes(email),`no ${email} in the seller's detail`); }
 assert.deepEqual([sellerView.account.referredToLeandro,sellerView.account.referralMode,sellerView.account.assignedUserEmail,sellerView.account.responsibleName,sellerView.canModify],[true,'help',seller.email,'Vendedora Comercial',true]);
 assert.equal(await listed(),true,'help stays in Mis negocios');
 let queue=expectStatus(await call<ReviewOutput&ApiError>(review,{user:admin,path:'/_api/admin/review'}),200,'admin queue');
 assert.ok(queue.items.some(item=>item.kind==='referral'&&item.account.id===created.id&&item.mode==='help'&&item.note==='Pide hablar con alguien de Hospeda'),'the help reaches «Para revisar»');
 assert.equal(expectStatus(await save(seller,{action:'refer',accountId:created.id,referred:true,mode:'handover'}),409,'already').code,'ALREADY_REFERRED');
 expectStatus(await save(seller,{action:'refer',accountId:created.id,referred:false}),403,'seller cannot close the help');
 expectStatus(await save(seller,{action:'referral_mode',accountId:created.id,mode:'handover'}),403,'seller cannot switch the mode');
 // Admin: help → handover. The acting admin becomes responsible with the seller's tasks; the seller loses the business and is told (no link, no name).
 expectStatus(await save(admin,{action:'referral_mode',accountId:created.id,mode:'handover'}),200,'help → handover');
 assert.deepEqual(await state(),[true,'handover',seller.email,admin.email]);
 assert.deepEqual([await taskOf(reg.createdTask.id),await taskOf(manual.id)],[admin.email,admin.email],'the seller\'s pending tasks move to the admin');
 // Owner decision 2026-12-02: a reminder the admin creates for herself stays with her when the business goes back.
 const adminSelf=await db.insertInto('crmTasks').values({accountId:created.id,title:'Recordatorio del admin',typeId:'followup',assignedUserEmail:admin.email,createdByEmail:admin.email,dueDate:today,kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 {// Owner decision 2026-12-19: a handed-over business is read only for the seller (no longer a 403); `access` knows she handed it over to the admin.
  const readOnly=expectStatus(await open(seller,created.id),200,'a handed-over business is readable by the seller');
  assert.deepEqual([readOnly.canModify,readOnly.canEditContactData,readOnly.canAddNote,readOnly.access?.readOnly],[false,false,false,true]);
  assert.deepEqual([readOnly.access?.handedOverByMe,readOnly.access?.responsibleIsAdmin,readOnly.access?.requestPending,readOnly.access?.requestKind],[true,true,false,'transfer']);
  // Option A (2026-12-19): the responsible of any business is visible to a seller; task assignees stay masked (N14).
  assert.equal(readOnly.account.assignedUserEmail,admin.email,'the acting admin is the visible responsible');
  assert.ok(readOnly.nextTasks.every(t=>t.assigneeName===null||t.mine),'no other task assignee name');
  expectStatus(await save(seller,{action:'account_save',id:created.id,nombre:'Nombre cambiado',ciudad:'Rosario'}),403,'the seller cannot write the handed-over business');}
 assert.equal(await listed(),false,'a handed-over business leaves Mis negocios');
 { const [n]=await notices(/se quedó con/);assert.ok(n&&n.link===null&&!JSON.stringify(n).includes(admin.email)&&!JSON.stringify(n).includes('cm-admin'),'switch notice, without link or admin name'); }
 assert.ok(queue=expectStatus(await call<ReviewOutput&ApiError>(review,{user:admin,path:'/_api/admin/review'}),200,'queue'));
 assert.ok(queue.items.some(item=>item.kind==='referral'&&item.account.id===created.id&&item.mode==='handover'&&item.note==='Pide hablar con alguien de Hospeda'),'the card keeps the original note after a switch');
 // Admin: handover → help. Back to the seller with the tasks.
 expectStatus(await save(admin,{action:'referral_mode',accountId:created.id,mode:'help'}),200,'handover → help');
 assert.deepEqual(await state(),[true,'help',seller.email,seller.email]);
 // While handed over, the admin was the responsible: the pending tasks she held go to the seller, except the ones she created for herself.
 assert.deepEqual([await taskOf(reg.createdTask.id),await taskOf(manual.id),await taskOf(adminOwn.id),await taskOf(adminSelf.id)],[seller.email,seller.email,seller.email,admin.email]);
 assert.equal((await notices(/volvió a tu lista/)).length,1);
 // Admin closes the help: nothing moves, the seller is told.
 expectStatus(await save(admin,{action:'refer',accountId:created.id,referred:false}),200,'close help');
 assert.deepEqual(await state(),[false,null,null,seller.email]);
 assert.equal((await notices(/cerró la ayuda/)).length,1);
 // «Pasárselo al admin» by the seller: the oldest active admin (never a pending invitation) gets it with the pending tasks.
 const otherAdminTask=await db.insertInto('crmTasks').values({accountId:created.id,title:'Tarea de otro admin',typeId:'followup',assignedUserEmail:admin.email,dueDate:today,kind:'manual',origin:'admin'}).returning('id').executeTakeFirstOrThrow();
 expectStatus(await save(seller,{action:'refer',accountId:created.id,referred:true,mode:'handover'}),200,'refer handover');
 assert.notEqual((await state())[3],ghostAdmin.email,'a pending-invitation admin is never the referral owner');
 assert.deepEqual(await state(),[true,'handover',seller.email,roleAdmin]);
 assert.deepEqual([await taskOf(reg.createdTask.id),await taskOf(manual.id),await taskOf(otherAdminTask.id)],[roleAdmin,roleAdmin,admin.email],'another person\'s task stays');
 assert.equal(expectStatus(await open(seller,created.id),200,'handed over, read only').access?.readOnly,true);
 const roleAdminSelf=await db.insertInto('crmTasks').values({accountId:created.id,title:'Recordatorio propio',typeId:'followup',assignedUserEmail:roleAdmin,createdByEmail:roleAdmin,dueDate:today,kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 // Admin gives it back: the seller is responsible again with the tasks the admin held, except the admin's own reminders.
 expectStatus(await save(admin,{action:'refer',accountId:created.id,referred:false}),200,'give back');
 assert.deepEqual(await state(),[false,null,null,seller.email]);
 assert.deepEqual([await taskOf(reg.createdTask.id),await taskOf(manual.id),await taskOf(otherAdminTask.id),await taskOf(roleAdminSelf.id)],[seller.email,seller.email,admin.email,roleAdmin]);
 // An admin who hands a business over keeps it herself (a seller's handover goes to the oldest admin), and the responsible change is journaled.
 expectStatus(await save(admin,{action:'refer',accountId:created.id,referred:true,mode:'handover'}),200,'admin hands it over');
 assert.deepEqual(await state(),[true,'handover',seller.email,admin.email]);
 assert.ok((await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${created.id} AND action='account_updated' AND metadata->'after'->>'assignedUserEmail'=${admin.email}`.execute(db)).rows[0]!.n>=1,'the handover journals the responsible change');
 expectStatus(await save(admin,{action:'refer',accountId:created.id,referred:false}),200,'give back again');
 assert.equal((await notices(/te devolvió/)).length,2);
 assert.ok((await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${created.id} AND action='leandro_referral_changed'`.execute(db)).rows[0]!.n>=6,'every referral change is journaled');
 // Sale attribution: in «Pedir ayuda» the sale is the seller's even when the admin registers it; a handed-over business sells for its admin.
 const sellWith=async(user:TestUser,accountId:string)=>{expectStatus(await call(communicate,{user,body:{accountId,requestKey:randomUUID(),how:'in_person',outcome:'sold',next:{kind:'none'}}}),200,'sold');
  return (await db.selectFrom('crmAccountSales').select('sellerEmail').where('accountId','=',accountId).where('status','=','pending').executeTakeFirstOrThrow()).sellerEmail;};
 // Owner decision 2026-12-02: on a normal (not referred) business the sale is the responsible seller's even when the admin registers
 // «Vendido»; the admin's decision is told to that seller. A responsible who is no longer active does not get it: the actor does.
 const plainSale=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 assert.equal(await sellWith(admin,plainSale),seller.email,'an admin-registered sale on a seller business is the seller\'s');
 { const pending=await db.selectFrom('crmAccountSales').select('id').where('accountId','=',plainSale).where('status','=','pending').executeTakeFirstOrThrow();
   expectStatus(await call(decideSaleEndpoint,{user:admin,body:{action:'confirm',saleId:String(pending.id)}}),200,'confirm plain sale');
   assert.ok((await db.selectFrom('crmNotices').select('title').where('userEmail','=',seller.email).where('kind','=','sale_decided').where('accountId','=',plainSale).execute()).length===1,'the seller of the sale is told'); }
 const leftSale=await makeAccount({assignedUserEmail:other.email,status:'interested'});
 await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',other.email).execute();
 assert.equal(await sellWith(admin,leftSale),admin.email,'an inactive responsible falls back to the actor');
 await db.updateTable('users').set({deactivatedAt:null}).where('email','=',other.email).execute();
 const helpSale=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 expectStatus(await save(seller,{action:'refer',accountId:helpSale,referred:true,mode:'help'}),200,'help for sale');
 assert.equal(await sellWith(admin,helpSale),seller.email,'the admin closes it, the sale is the seller\'s');
 const handoverSale=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 expectStatus(await save(seller,{action:'refer',accountId:handoverSale,referred:true,mode:'handover'}),200,'handover for sale');
 assert.equal(await sellWith(admin,handoverSale),roleAdmin,'a handed-over business sells for its admin');

 // --- No contactar (HU-05) ---
 const dncAccount=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 await db.insertInto('crmTasks').values({accountId:dncAccount,title:'Volver a contactar',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'next_contact',origin:'automatic'}).execute();
 expectStatus(await save(other,{action:'dnc_record',accountId:dncAccount,reason:'Pidió que no lo llamen'}),403,'other seller cannot record');
 expectStatus(await save(seller,{action:'dnc_record',accountId:dncAccount,reason:'Pidió que no lo llamen'}),200,'record dnc');
 const dncRow=await db.selectFrom('crmAccounts').select(['doNotContact','status']).where('id','=',dncAccount).executeTakeFirstOrThrow();
 assert.deepEqual([dncRow.doNotContact,dncRow.status],[true,'contacted'],'No contactar does not change the status');
 assert.ok((await db.selectFrom('crmTasks').select('status').where('accountId','=',dncAccount).execute()).every(t=>t.status==='cancelled'),'pending tasks cancelled');
 assert.equal(expectStatus(await save(seller,{action:'contact_save',accountId:dncAccount,name:'X'}),403,'dnc read-only').code,'DO_NOT_CONTACT_READ_ONLY');
 expectStatus(await save(seller,{action:'dnc_record',accountId:dncAccount,reason:'Otra vez'}),200,'idempotent');
 // Smoke M1: only an admin removes No contactar, with a reason that reaches the history.
 expectStatus(await save(seller,{action:'dnc_clear',accountId:dncAccount,reason:'Volvió a escribir'}),403,'seller cannot clear dnc');
 expectStatus(await save(admin,{action:'dnc_clear',accountId:dncAccount,reason:'x'}),400,'reason required');
 expectStatus(await save(admin,{action:'dnc_clear',accountId:dncAccount,reason:'Volvió a escribir'}),200,'admin clears dnc');
 assert.equal((await db.selectFrom('crmAccounts').select('doNotContact').where('id','=',dncAccount).executeTakeFirstOrThrow()).doNotContact,false);
 const cleared=(await sql<{cause:string|null}>`SELECT metadata->>'cause' AS cause FROM crm_commercial_journal WHERE account_id=${dncAccount} AND action='contact_policy' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0];
 assert.equal(cleared?.cause,'Volvió a escribir','the reason is journaled');
 expectStatus(await save(admin,{action:'dnc_clear',accountId:dncAccount,reason:'Volvió a escribir'}),200,'idempotent clear');

 // Owner decision 2026-12-19 (was smoke 2): a seller reads an unowned business and another seller's one, read only; `access` tells which
 // request «Reclamar este negocio» sends (`assign` / `transfer`) and no write is allowed.
 const unowned=await makeAccount({assignedUserEmail:null});
 const unownedRead=expectStatus(await open(seller,unowned),200,'unowned business is readable');
 assert.deepEqual([unownedRead.canModify,unownedRead.access?.readOnly,unownedRead.access?.unassigned,unownedRead.access?.requestKind],[false,true,true,'assign']);
 const foreignAccount=await makeAccount({assignedUserEmail:other.email});
 const foreignRead=expectStatus(await open(seller,foreignAccount),200,'other seller business is readable');
 assert.deepEqual([foreignRead.canModify,foreignRead.access?.unassigned,foreignRead.access?.requestKind,foreignRead.account.assignedUserEmail,foreignRead.account.responsibleName],[false,false,'transfer',other.email,other.displayName],'option A: the responsible is named for a seller');
 for(const target of [unowned,foreignAccount]){
  expectStatus(await save(seller,{action:'account_save',id:target,nombre:'Nombre cambiado',ciudad:'Rosario'}),403,'seller cannot edit a business that is not hers');
  expectStatus(await save(seller,{action:'contact_save',accountId:target,name:'Persona'}),403,'seller cannot add a person to a business that is not hers');
 }
 assert.equal(expectStatus(await open(admin,foreignAccount),200,'admin reads it').access,null,'admins have no read-only access block');

 // --- Admin-only: archive and trash ---
 const archivable=await makeAccount({assignedUserEmail:seller.email});
 const retake=await db.insertInto('crmTasks').values({accountId:archivable,title:'Retomar',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'retake',origin:'automatic'}).returning('id').executeTakeFirstOrThrow();
 expectStatus(await save(seller,{action:'account_archive',accountId:archivable,archived:true,reason:'Cerró'}),403,'seller cannot archive');
 expectStatus(await save(admin,{action:'account_archive',accountId:archivable,archived:true,reason:'Cerró'}),200,'archive');
 assert.equal((await db.selectFrom('crmTasks').select('result').where('id','=',String(retake.id)).executeTakeFirstOrThrow()).result,ARCHIVED_TASK_RESULT);
 assert.equal(expectStatus(await open(seller,archivable),200,'owner reads archived').canModify,false);
 expectStatus(await save(seller,{action:'account_trash',accountIds:[archivable],deleted:true,reason:'Duplicado'}),403,'seller cannot trash');
 expectStatus(await save(admin,{action:'account_trash',accountIds:[archivable],deleted:true,reason:'Duplicado'}),200,'trash');
 // Smoke 2: trashing from the record cancels the business's pending tasks (manual too) and resolves its «no existe» reports.
 const trashable=await makeAccount({assignedUserEmail:seller.email});
 const manualTask=await db.insertInto('crmTasks').values({accountId:trashable,title:'Llamar al dueño',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 // A task of somebody who is no longer active when the business comes back goes to the current responsible.
 const gone=await makeUser({role:'user',tag:'cm-gone'});
 const goneTask=await db.insertInto('crmTasks').values({accountId:trashable,title:'Tarea de alguien que se fue',typeId:'followup',assignedUserEmail:gone.email,dueDate:today,kind:'manual',origin:'admin'}).returning('id').executeTakeFirstOrThrow();
 const report=await db.insertInto('crmAccountReports').values({accountId:trashable,reporterEmail:seller.email,note:'Cerró'}).returning('id').executeTakeFirstOrThrow();
 assert.ok(expectStatus(await call<ReviewOutput&ApiError>(review,{user:admin,path:'/_api/admin/review'}),200,'review').items.some(item=>item.kind==='not_exists'&&item.reportId===String(report.id)));
 expectStatus(await save(admin,{action:'account_trash',accountIds:[trashable],deleted:true,reason:'No existe'}),200,'trash with tasks and report');
 assert.deepEqual(await db.selectFrom('crmTasks').select(['status','result']).where('id','=',String(manualTask.id)).executeTakeFirstOrThrow(),{status:'cancelled',result:TRASHED_TASK_RESULT});
 assert.equal((await db.selectFrom('crmAccountReports').select('status').where('id','=',String(report.id)).executeTakeFirstOrThrow()).status,'trashed');
 // Review of ac1001ca: restoring reopens the tasks the trash cancelled; another cancelled task and the resolved report stay.
 const otherCancelled=await db.insertInto('crmTasks').values({accountId:trashable,title:'Cancelada antes',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'manual',origin:'self',status:'cancelled',result:'Ya no hace falta'}).returning('id').executeTakeFirstOrThrow();
 await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',gone.email).execute();
 expectStatus(await save(admin,{action:'account_trash',accountIds:[trashable],deleted:false,reason:'Era válido'}),200,'restore');
 assert.deepEqual(await db.selectFrom('crmTasks').select(['status','result']).where('id','=',String(manualTask.id)).executeTakeFirstOrThrow(),{status:'pending',result:null},'the trashed task is pending again');
 assert.equal((await db.selectFrom('crmTasks').select('status').where('id','=',String(otherCancelled.id)).executeTakeFirstOrThrow()).status,'cancelled');
 assert.deepEqual(await db.selectFrom('crmTasks').select(['status','assignedUserEmail']).where('id','=',String(goneTask.id)).executeTakeFirstOrThrow(),{status:'pending',assignedUserEmail:seller.email},'an inactive assignee\'s task goes to the responsible');
 assert.equal((await db.selectFrom('crmAccountReports').select('status').where('id','=',String(report.id)).executeTakeFirstOrThrow()).status,'trashed','the report stays resolved');
 assert.ok(!expectStatus(await call<ReviewOutput&ApiError>(review,{user:admin,path:'/_api/admin/review'}),200,'review after trash').items.some(item=>item.kind==='not_exists'&&item.reportId===String(report.id)),'the «no existe» card leaves Para revisar');

 // --- «Mis negocios» basic list (D10) ---
 const replied=await makeAccount({nombre:`Respondió ${word}`,assignedUserEmail:seller.email,status:'contacted'});
 await sql`INSERT INTO crm_inbound_messages(id,channel,match_method,from_address,text_body,status,source,external_id,account_id,received_at) VALUES(gen_random_uuid(),'whatsapp','phone','5493447000000','Hola','registered','userscript',${'cm-'+randomUUID()},${replied},now())`.execute(db);
 await makeAccount({nombre:`Ajeno ${word}`,assignedUserEmail:other.email});
 const basic=expectStatus(await mine(seller,{q:word}),200,'my businesses');
 assert.ok(basic.rows.every(r=>!r.name.startsWith('Ajeno')),'without «Responsable» a seller starts on her own businesses');
 assert.ok(basic.rows.every(r=>r.canModify),'her own rows are modifiable');
 assert.equal(basic.rows[0]?.id,replied,'«Lo urgente primero»: replied first');assert.equal(basic.rows[0]?.unreadCount,1);
 assert.equal(basic.counts.replied,1);assert.ok(basic.counts.all>=2);
 assert.deepEqual(expectStatus(await mine(seller,{q:word,chip:'replied'}),200,'chip').rows.map(r=>r.id),[replied]);
 assert.deepEqual(expectStatus(await mine(seller,{q:`H${created.id}`}),200,'by code').rows.map(r=>r.id),[created.id]);
 assert.ok(expectStatus(await mine(seller,{q:'3447 400 100'}),200,'by phone').rows.some(r=>r.id===created.id));
 // Owner decision 2026-12-19: a seller may pick «Todos», «Sin responsable» or another responsible; other people's rows are read only and carry no «Te respondió».
 const forOther=expectStatus(await mine(seller,{q:word,responsible:other.email}),200,'a seller may filter by another responsible');
 assert.ok(forOther.rows.some(r=>r.name.startsWith('Ajeno'))&&forOther.rows.every(r=>!r.canModify&&r.unreadCount===0)&&!forOther.rows.some(r=>r.id===replied));
 const allForSeller=expectStatus(await mine(seller,{q:word,responsible:'all'}),200,'a seller may list all');
 assert.ok(allForSeller.rows.some(r=>r.name.startsWith('Ajeno')&&!r.canModify)&&allForSeller.rows.some(r=>r.id===replied&&r.canModify));
 const noOwner=await makeAccount({nombre:`Libre ${word}`,assignedUserEmail:null});
 assert.deepEqual(expectStatus(await mine(seller,{q:word,responsible:'none'}),200,'unassigned for a seller').rows.map(r=>[r.id,r.canModify]),[[noOwner,false]]);
 assert.ok(expectStatus(await mine(admin,{q:word,responsible:other.email}),200,'admin by responsible').rows.some(r=>r.name.startsWith('Ajeno')));
 assert.ok(basic.cities.includes('Colón'));

 // --- Advanced list (/_api/leads): every live business for a seller (read only when not hers), export admin only, legacy filters dropped ---
 const sellerList=expectStatus(await advanced(seller,{q:word,pageSize:'50'}),200,'advanced seller');
 assert.ok(sellerList.rows.some(r=>r.assignedUserEmail===seller.email&&r.canModify)&&sellerList.rows.some(r=>r.assignedUserEmail===other.email&&!r.canModify),'own rows modifiable, other sellers\' rows read only');
 assert.ok(sellerList.rows.some(r=>r.id===noOwner&&r.assignedUserEmail===null&&!r.canModify),'unassigned rows are listed and read only');
 assert.equal(sellerList.rows.find(r=>r.id===replied)?.lastContactText.line.startsWith('Te respondió'),true);
 expectStatus(await advanced(seller,{exportAll:'true'}),403,'seller export');
 assert.ok(expectStatus(await advanced(admin,{exportAll:'true',q:word}),200,'admin export').rows.some(r=>r.assignedUserEmail===other.email));
 assert.equal(expectStatus(await advanced(seller,{estados:JSON.stringify(['Nuevo'])}),200,'legacy').removedLegacyFilters,true);

 // --- Owner decision «opción 4»: an edit that copies another business's contact data warns and saves after confirming; only a
 // No contactar match refuses a seller. A seller creates over her own active business only after confirming. ---
 {const tail=String(Date.now()).slice(-5),line=(k:number)=>`+5493447${k}${tail}`;
  const sellerSafe=(body:unknown)=>{const text=JSON.stringify(body);assert.doesNotMatch(text,/cm-other|cm-admin|@example\.com/,'no other people in a seller response');
   for(const c of ((body as {candidates?:Array<Record<string,unknown>>}).candidates??[]))assert.equal(c.ownerName??null,null,'no ownerName for a seller');};
  const phone=line(0);
  const theirsId=await makeAccount({nombre:`Duplicado ${word} uno`,assignedUserEmail:other.email,telefono:phone,ciudad:'Colón'});
  const mineId=await makeAccount({nombre:`Duplicado ${word} dos`,assignedUserEmail:seller.email,ciudad:'Colón'});
  const edit={action:'account_save',id:mineId,nombre:`Duplicado ${word} dos`,telefono:phone};
  const warned=expectStatus(await save(seller,edit),409,'edit duplicate seller') as ApiError&{code?:string;confirmable?:boolean;candidates?:Array<{id:string}>};
  assert.equal(warned.code,'DUPLICATE_BLOCKED');assert.equal(warned.confirmable,true,'a seller may confirm');
  assert.ok((warned.candidates??[]).some(c=>c.id===theirsId));sellerSafe(warned);
  assert.equal(warned.error,`“Duplicado ${word} uno” (H${theirsId}, Colón) tiene el mismo teléfono. Si son negocios distintos, podés guardarlo igual: un admin lo va a revisar en Duplicados.`);
  assert.equal((await db.selectFrom('crmAccounts').select('telefono').where('id','=',mineId).executeTakeFirstOrThrow()).telefono,null,'nothing saved before confirming');
  expectStatus(await save(seller,{...edit,confirmDuplicate:true}),200,'seller saves anyway');
  assert.equal((await db.selectFrom('crmAccounts').select('telefono').where('id','=',mineId).executeTakeFirstOrThrow()).telefono,phone);
  // The saved collision shows in the admin «Duplicados».
  const pairs=expectStatus(await call<{groups:Array<{key:string;reason:string;leads:Array<{id:string}>}>}&ApiError>(duplicates,{user:admin,path:'/_api/leads/duplicates'}),200,'admin duplicates').groups;
  const pair=pairs.find(g=>g.leads.some(l=>l.id===theirsId)&&g.leads.some(l=>l.id===mineId));
  assert.ok(pair,'the pair is listed in Duplicados');assert.match(pair.reason,/Teléfono compartido/);
  // Review of bc0f83ee: the same number written another way is not a change, so it is not re-checked.
  expectStatus(await save(seller,{...edit,telefono:phone.replace('+54','+54 ')}),200,'reformatted phone');
  // Saving again without touching the phone never re-checks it.
  expectStatus(await save(seller,{...edit,nombre:`Duplicado ${word} dos editado`}),200,'unchanged phone');
  // No contactar: a seller is refused and cannot confirm; an admin may.
  const dncLine=line(1);
  const dncId=await makeAccount({nombre:`Duplicado ${word} nc`,telefono:dncLine,ciudad:'Colón',doNotContact:true});
  const mine3=await makeAccount({nombre:`Duplicado ${word} tres`,assignedUserEmail:seller.email,ciudad:'Colón'});
  const dncEdit={action:'account_save',id:mine3,nombre:`Duplicado ${word} tres`,telefono:dncLine};
  const refused=expectStatus(await save(seller,dncEdit),409,'edit dnc seller') as ApiError&{confirmable?:boolean;candidates?:Array<{id:string;doNotContact:boolean}>};
  assert.equal(refused.code,'DUPLICATE_BLOCKED');assert.equal(refused.confirmable,false);assert.equal(refused.error,EDIT_DNC_DUPLICATE_MESSAGE);sellerSafe(refused);
  assert.equal(refused.candidates?.find(c=>c.id===dncId)?.doNotContact,true);
  const forced=expectStatus(await save(seller,{...dncEdit,confirmDuplicate:true}),409,'a seller cannot confirm a No contactar match');
  assert.equal(forced.code,'DUPLICATE_BLOCKED');sellerSafe(forced);
  assert.equal((await db.selectFrom('crmAccounts').select('telefono').where('id','=',mine3).executeTakeFirstOrThrow()).telefono,null,'nothing saved');
  const adminDnc=expectStatus(await save(admin,dncEdit),409,'edit dnc admin') as ApiError&{confirmable?:boolean};
  assert.equal(adminDnc.confirmable,true);assert.match(adminDnc.error,/pidió no ser contactado/);
  expectStatus(await save(admin,{...dncEdit,confirmDuplicate:true}),200,'admin saves a No contactar collision anyway');
  // Creation over the seller's own active business: blocked without the confirmation, created with it.
  const ownLine=line(2);
  const ownId=await makeAccount({nombre:`Propio ${word}`,assignedUserEmail:seller.email,telefono:ownLine,ciudad:'Colón'});
  const ownCreate={action:'account_save',nombre:`Otro propio ${word}`,rubro:'Alojamiento',ciudad:'Paraná',whatsapp:ownLine};
  const own=expectStatus(await save(seller,ownCreate),409,'own duplicate create') as ApiError&{confirmable?:boolean};
  assert.equal(own.code,'DUPLICATE_BLOCKED');assert.equal(own.confirmable,true);sellerSafe(own);
  assert.equal(own.error,`Este dato ya está en tu negocio H${ownId} · Propio ${word}. ¿Es otro negocio tuyo?`);
  const ownCreated=expectStatus(await save(seller,{...ownCreate,confirmDuplicate:true}),200,'own duplicate confirmed');
  assert.equal(ownCreated.created,true);
  // Another seller's business keeps blocking even with the flag; so does the seller's own archived business.
  const theirLine=line(3);
  await makeAccount({nombre:`Ajeno ${word}`,assignedUserEmail:other.email,telefono:theirLine,ciudad:'Colón'});
  const theirCreate={action:'account_save',nombre:`Mio nuevo ${word}`,rubro:'Alojamiento',ciudad:'Paraná',whatsapp:theirLine};
  const theirBlock=expectStatus(await save(seller,theirCreate),409,'other seller create') as ApiError&{confirmable?:boolean};
  assert.equal(theirBlock.confirmable,false);assert.equal(theirBlock.requestable,true);sellerSafe(theirBlock);
  sellerSafe(expectStatus(await save(seller,{...theirCreate,confirmDuplicate:true}),409,'other seller create with the flag'));
  const archivedLine=line(4);
  await makeAccount({nombre:`Archivado ${word}`,assignedUserEmail:seller.email,telefono:archivedLine,ciudad:'Colón',archived:true});
  expectStatus(await save(seller,{action:'account_save',nombre:`Desde archivado ${word}`,rubro:'Alojamiento',ciudad:'Paraná',whatsapp:archivedLine,confirmDuplicate:true}),409,'own archived create with the flag');
  // Own + another seller's: the other one keeps the block.
  expectStatus(await save(seller,{action:'account_save',nombre:`Mezcla ${word}`,rubro:'Alojamiento',ciudad:'Paraná',whatsapp:ownLine,telefono:theirLine,confirmDuplicate:true}),409,'own plus other create with the flag');
  // Review of 334c7880: the decision reads every conflicting row, not the 50-row list. 55 own matches + 1 of another seller (created last).
  const crowdLine=line(5);
  for(let i=0;i<55;i++)await makeAccount({nombre:`Multitud ${word} ${i}`,assignedUserEmail:seller.email,telefono:crowdLine,ciudad:'Colón'});
  await makeAccount({nombre:`Multitud ${word} ajena`,assignedUserEmail:other.email,telefono:crowdLine,ciudad:'Colón'});
  const crowd=expectStatus(await save(seller,{action:'account_save',nombre:`Multitud ${word} nueva`,rubro:'Alojamiento',ciudad:'Paraná',whatsapp:crowdLine,confirmDuplicate:true}),409,'55 own + 1 foreign create') as ApiError&{confirmable?:boolean};
  assert.equal(crowd.code,'DUPLICATE_BLOCKED');assert.equal(crowd.confirmable,false);sellerSafe(crowd);
  // 55 own matches + 1 No contactar (created last) on an edit: still refused.
  const crowdDncLine=line(6);
  for(let i=0;i<55;i++)await makeAccount({nombre:`Gentio ${word} ${i}`,assignedUserEmail:seller.email,telefono:crowdDncLine,ciudad:'Colón'});
  await makeAccount({nombre:`Gentio ${word} nc`,telefono:crowdDncLine,ciudad:'Colón',doNotContact:true});
  const crowdMine=await makeAccount({nombre:`Gentio ${word} editado`,assignedUserEmail:seller.email,ciudad:'Colón'});
  const crowdEdit={action:'account_save',id:crowdMine,nombre:`Gentio ${word} editado`,telefono:crowdDncLine};
  const crowdRefused=expectStatus(await save(seller,crowdEdit),409,'55 own + 1 dnc edit') as ApiError&{confirmable?:boolean};
  assert.equal(crowdRefused.confirmable,false);assert.equal(crowdRefused.error,EDIT_DNC_DUPLICATE_MESSAGE);
  assert.equal(expectStatus(await save(seller,{...crowdEdit,confirmDuplicate:true}),409,'55 own + 1 dnc edit confirmed').code,'DUPLICATE_BLOCKED');
  // A No contactar business with the same email refuses a seller's edit too.
  const dncMail=`nc.${word.toLowerCase()}@example.org`;
  const dncMailId=await makeAccount({nombre:`Correo ${word} nc`,ciudad:'Colón',doNotContact:true});
  await db.updateTable('crmAccounts').set({email:dncMail}).where('id','=',dncMailId).execute();
  const mailMine=await makeAccount({nombre:`Correo ${word} mio`,assignedUserEmail:seller.email,ciudad:'Colón'});
  const mailEdit={action:'account_save',id:mailMine,nombre:`Correo ${word} mio`,email:dncMail.toUpperCase()};
  const mailRefused=expectStatus(await save(seller,mailEdit),409,'dnc email edit') as ApiError&{confirmable?:boolean};
  assert.equal(mailRefused.code,'DUPLICATE_BLOCKED');assert.equal(mailRefused.confirmable,false);assert.equal(mailRefused.error,EDIT_DNC_DUPLICATE_MESSAGE);
  assert.equal(expectStatus(await save(seller,{...mailEdit,confirmDuplicate:true}),409,'dnc email edit confirmed').code,'DUPLICATE_BLOCKED');
  // A person phone of another business: confirmable, with copy that does not promise «Duplicados» (it never becomes a pair there).
  const personLine=line(7);
  const personBiz=await makeAccount({nombre:`Persona ${word}`,assignedUserEmail:other.email,ciudad:'Colón'});
  await db.insertInto('crmContacts').values({accountId:personBiz,name:'Rita',phone:personLine,isPrimary:true,updatedAt:new Date()}).execute();
  const personMine=await makeAccount({nombre:`Persona ${word} mia`,assignedUserEmail:seller.email,ciudad:'Colón'});
  const personEdit={action:'account_save',id:personMine,nombre:`Persona ${word} mia`,telefono:personLine};
  const personWarn=expectStatus(await save(seller,personEdit),409,'person phone edit') as ApiError&{confirmable?:boolean;candidates?:Array<{id:string;via:string}>};
  assert.equal(personWarn.confirmable,true);assert.equal(personWarn.candidates?.find(c=>c.id===personBiz)?.via,'person');sellerSafe(personWarn);
  assert.equal(personWarn.error,`“Persona ${word}” (H${personBiz}, Colón) tiene una persona con el mismo teléfono. Si son negocios distintos, podés guardarlo igual.`);
  expectStatus(await save(seller,{...personEdit,confirmDuplicate:true}),200,'person phone edit confirmed');
  // A seller's creation with the flag stays blocked against: her own No contactar business, her own business by name+city, a person
  // phone of another seller's business and another seller's business email.
  const ownDncLine=line(8);
  await makeAccount({nombre:`Propio nc ${word}`,assignedUserEmail:seller.email,telefono:ownDncLine,ciudad:'Colón',doNotContact:true});
  const foreignMail=`ajeno.${word.toLowerCase()}@example.org`;
  const foreignMailId=await makeAccount({nombre:`Mail ajeno ${word}`,assignedUserEmail:other.email,ciudad:'Colón'});
  await db.updateTable('crmAccounts').set({email:foreignMail}).where('id','=',foreignMailId).execute();
  await makeAccount({nombre:`Hostal ${word} Repetido`,assignedUserEmail:seller.email,ciudad:'Colón'});
  for(const [label,body] of [
   ['own dnc',{nombre:`Nuevo nc ${word}`,ciudad:'Paraná',whatsapp:ownDncLine}],
   ['own name+city',{nombre:`Hostal ${word} Repetido`,ciudad:'Colón'}],
   ['foreign person phone',{nombre:`Nuevo persona ${word}`,ciudad:'Paraná',whatsapp:personLine}],
   ['foreign email',{nombre:`Nuevo mail ${word}`,ciudad:'Paraná',email:foreignMail}],
  ] as const){
   const blocked=expectStatus(await save(seller,{action:'account_save',rubro:'Alojamiento',...body,confirmDuplicate:true}),409,`create with the flag: ${label}`) as ApiError&{confirmable?:boolean};
   assert.equal(blocked.code,'DUPLICATE_BLOCKED',label);assert.equal(blocked.confirmable,false,label);sellerSafe(blocked);
  }
  // An admin who confirms a contact collision and renames the business to a No contactar name in the same city is refused.
  await makeAccount({nombre:`Cerrado ${word}`,ciudad:'Colón',doNotContact:true});
  const renameLine=line(9);
  await makeAccount({nombre:`Renombre ${word} otro`,assignedUserEmail:other.email,telefono:renameLine,ciudad:'Colón'});
  const renamed=await makeAccount({nombre:`Renombre ${word}`,assignedUserEmail:seller.email,ciudad:'Colón'});
  assert.equal(expectStatus(await save(admin,{action:'account_save',id:renamed,nombre:`Cerrado ${word}`,ciudad:'Colón',telefono:renameLine,confirmDuplicate:true}),409,'admin rename to dnc').code,'DO_NOT_CONTACT');}

 // --- Inicio ---
 const start=expectStatus(await call<HomeOutput&ApiError>(home,{user:seller,path:'/_api/home'}),200,'home');
 assert.ok(start.tasks.length<=6&&start.messages.length<=5);
 assert.ok(start.messages.some(m=>m.accountId===replied&&m.unreadCount===1));
 assert.ok(start.stats.contactedThisWeek>=1);assert.equal(start.shortcuts.replied>=1,true);
 console.log('commercial tests passed');
}finally{await finish();}
