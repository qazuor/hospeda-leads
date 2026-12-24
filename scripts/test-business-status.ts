import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import type {OutputType as StatusOutput} from '../src/endpoints/business_status_POST.schema';
import {handle as decide} from '../src/endpoints/business_sale_POST';
import {handle as verification} from '../src/endpoints/business_verification_POST';
import {handle as notes} from '../src/endpoints/business_notes_POST';
import {localDay} from '../src/helpers/workDates';
import {registerUserscriptBatch} from '../src/helpers/userscriptRegister';
import {revertInConversationOnVoid} from '../src/helpers/inboundContacted';
import {addDaysTo,dayText,SALE_REJECTED_TASK_RESULT} from '../src/helpers/businessWorkflow';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-202/T-203: manual status (HU-03), sale decision (HU-04), verification and «Avisar que no existe» (HU-06), notes. */
const today=localDay();
const status=(user:TestUser,body:Record<string,unknown>)=>call<StatusOutput&ApiError>(changeStatus,{user,path:'/_api/business/status',body});
const sale=(user:TestUser,body:Record<string,unknown>)=>call<{accountId:string;status:string}&ApiError>(decide,{user,path:'/_api/business/sale',body});
const verify=(user:TestUser,body:Record<string,unknown>)=>call<{changed?:boolean;verified?:boolean}&ApiError>(verification,{user,path:'/_api/business/verification',body});
const note=(user:TestUser,body:Record<string,unknown>)=>call<{id:string}&ApiError>(notes,{user,path:'/_api/business/notes',body});
const lastJournal=async(accountId:string)=>(await sql<{action:string;origin:string|null;cause:string|null;role:string|null}>`SELECT action,metadata->>'origin' AS origin,metadata->>'cause' AS cause,metadata->>'actor_role' AS role FROM crm_commercial_journal WHERE account_id=${accountId} AND metadata->'before' ? 'status' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0];
const noticesOf=async(email:string,kind:string)=>db.selectFrom('crmNotices').select(['title','body']).where('userEmail','=',email).where('kind','=',kind as never).orderBy('id').execute();
try{
 const seller=await makeUser({role:'user',tag:'bs-seller'}),other=await makeUser({role:'user',tag:'bs-other'}),admin=await makeUser({role:'admin',tag:'bs-admin'});

 // --- Manual status (HU-03) ---
 const account=await makeAccount({assignedUserEmail:seller.email});
 const contacted=expectStatus(await status(seller,{accountId:account,status:'contacted',expectedStatus:'new',reason:'Ya hablamos por teléfono'}),200,'to contacted');
 assert.equal(contacted.status,'contacted');assert.equal(contacted.createdTask,null);
 const journal=await lastJournal(account);assert.equal(journal?.origin,'manual');assert.equal(journal?.cause,'Ya hablamos por teléfono');assert.equal(journal?.role,'user');
 assert.equal(expectStatus(await status(seller,{accountId:account,status:'interested',expectedStatus:'new'}),409,'stale').code,'STATUS_CHANGED');
 assert.equal(expectStatus(await status(seller,{accountId:account,status:'contacted',expectedStatus:'contacted'}),400,'same').code,'SAME_STATUS');
 expectStatus(await status(seller,{accountId:account,status:'client',expectedStatus:'contacted'}),403,'seller never sets client');
 expectStatus(await status(other,{accountId:account,status:'interested',expectedStatus:'contacted'}),403,'other seller');
 expectStatus(await status(seller,{accountId:account,status:'not_interested',expectedStatus:'contacted'}),400,'retake required');
 assert.equal(expectStatus(await status(seller,{accountId:account,status:'not_interested',expectedStatus:'contacted',retake:{kind:'date',date:addDaysTo(today,-1)}}),400,'past retake').code,'PAST_DATE');
 const lost=expectStatus(await status(seller,{accountId:account,status:'not_interested',expectedStatus:'contacted',retake:{kind:'preset',choice:'in_3_months'}}),200,'not interested');
 assert.equal(lost.createdTask?.title,'Retomar');
 assert.equal((await db.selectFrom('crmTasks').select('kind').where('id','=',lost.createdTask!.id).executeTakeFirstOrThrow()).kind,'retake');
 expectStatus(await status(seller,{accountId:account,status:'interested',expectedStatus:'not_interested'}),200,'back to interested');

 // To Aceptó by hand: pending sale + follow-up; the seller is then locked out of the status chip.
 const sold=expectStatus(await status(seller,{accountId:account,status:'sold_pending',expectedStatus:'interested'}),200,'sold by hand');
 assert.ok(sold.saleId);assert.equal(sold.createdTask?.title,'Preguntarle cómo le va');
 expectStatus(await status(seller,{accountId:account,status:'interested',expectedStatus:'sold_pending'}),403,'seller locked from sold_pending');

 // --- Sale decision (HU-04) ---
 expectStatus(await sale(seller,{action:'confirm',saleId:sold.saleId}),403,'seller cannot decide');
 expectStatus(await sale(admin,{action:'reject',saleId:sold.saleId,reason:'no',retakeOn:localDay()}),400,'reason too short');
 expectStatus(await sale(admin,{action:'reject',saleId:sold.saleId,reason:'No pagó la seña'}),400,'retake day required');
 // B-5: a pending «Volver a llamar» moves to the retake day with the reason instead of a second task.
 const callTask=await db.insertInto('crmTasks').values({accountId:account,title:'Volver a llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay(),kind:'next_contact',origin:'automatic'}).returning('id').executeTakeFirstOrThrow();
 const retakeDay=addDaysTo(localDay(),3);
 const rejected=expectStatus(await sale(admin,{action:'reject',saleId:sold.saleId,reason:'No pagó la seña',retakeOn:retakeDay}),200,'reject');
 assert.equal(rejected.status,'interested');
 const rejectedJournal=await lastJournal(account);assert.equal(rejectedJournal?.origin,'sale_rejected');assert.equal(rejectedJournal?.cause,'No pagó la seña');
 const followups=await db.selectFrom('crmTasks').select(['status','result']).where('accountId','=',account).where('kind','=','sold_followup').execute();
 assert.ok(followups.every(task=>task.status==='cancelled'&&task.result===SALE_REJECTED_TASK_RESULT),'the follow-up is cancelled');
 assert.match((await noticesOf(seller.email,'sale_decided')).at(-1)?.body??'',/No pagó la seña/);
 const moved=await db.selectFrom('crmTasks').select(['dueDate','description','status']).where('id','=',callTask.id).executeTakeFirstOrThrow();
 assert.deepEqual([dayText(moved.dueDate),moved.status],[retakeDay,'pending']);assert.match(moved.description??'',/Motivo del admin: No pagó la seña\./);
 assert.equal((await db.selectFrom('crmTasks').select('id').where('accountId','=',account).where('title','=','Retomar: el admin indicó que no aceptó').execute()).length,0,'no second task');
 // Review of ac1001ca: the original day is kept as a postponement (what «Tarea creada» reads).
 const kept=await db.selectFrom('crmTaskPostponements').select(['fromDate','toDate','reasonCode','reasonText']).where('taskId','=',String(callTask.id)).executeTakeFirstOrThrow();
 assert.deepEqual([dayText(kept.fromDate),dayText(kept.toDate),kept.reasonCode],[localDay(),retakeDay,'other']);assert.match(kept.reasonText??'',/^El admin indicó que no aceptó\. Motivo del admin: No pagó la seña\./);
 await db.updateTable('crmTasks').set({status:'cancelled'}).where('id','=',callTask.id).execute();
 assert.equal(expectStatus(await sale(admin,{action:'confirm',saleId:sold.saleId}),409,'already decided').code,'SALE_ALREADY_DECIDED');
 const again=expectStatus(await status(seller,{accountId:account,status:'sold_pending',expectedStatus:'interested'}),200,'sold again');
 assert.equal(expectStatus(await status(admin,{accountId:account,status:'sold_pending',expectedStatus:'sold_pending'}),400,'same as admin').code,'SAME_STATUS');
 const confirmed=expectStatus(await sale(admin,{action:'confirm',saleId:again.saleId}),200,'confirm');
 assert.equal(confirmed.status,'client');
 const client=await db.selectFrom('crmAccounts').select(['isClient','commercialStatus','clientSince']).where('id','=',account).executeTakeFirstOrThrow();
 assert.deepEqual([client.isClient,client.commercialStatus,!!client.clientSince],[true,'client',true]);
 assert.equal((await lastJournal(account))?.origin,'sale_confirmed');
 // Admin may move a client anywhere (any transition by hand).
 expectStatus(await status(admin,{accountId:account,status:'contacted',expectedStatus:'client',reason:'Se dio de baja'}),200,'admin from client');
 assert.equal((await lastJournal(account))?.role,'admin');

 // Admin leaving sold_pending by hand closes the pending sale; a pending sale blocks a second one (409 SALE_PENDING).
 const pendingAccount=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 const pending=expectStatus(await status(seller,{accountId:pendingAccount,status:'sold_pending',expectedStatus:'interested'}),200,'pending');
 // M-B: leaving it by hand is the same rejection as «Para revisar»: reason and retake day required, «Retomar» task and notice.
 expectStatus(await status(admin,{accountId:pendingAccount,status:'contacted',expectedStatus:'sold_pending',reason:'Se cargó por error'}),400,'retake day required by hand');
 const exited=expectStatus(await status(admin,{accountId:pendingAccount,status:'contacted',expectedStatus:'sold_pending',reason:'Se cargó por error',retakeOn:localDay()}),200,'admin exits sold_pending');
 assert.equal(exited.status,'contacted');assert.equal(exited.createdTask?.title,'Retomar: el admin indicó que no aceptó');
 assert.equal((await db.selectFrom('crmAccounts').select('status').where('id','=',pendingAccount).executeTakeFirstOrThrow()).status,'contacted');
 assert.match((await noticesOf(seller.email,'sale_decided')).at(-1)?.body??'',/Se cargó por error\. Volvió a Contactado\. Te dejamos la tarea/);
 assert.equal((await db.selectFrom('crmAccountSales').select('status').where('id','=',pending.saleId!).executeTakeFirstOrThrow()).status,'rejected');
 const twice=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 await db.insertInto('crmAccountSales').values({accountId:twice,sellerEmail:seller.email,previousStatus:'interested'}).execute();
 assert.equal(expectStatus(await status(seller,{accountId:twice,status:'sold_pending',expectedStatus:'interested'}),409,'sale pending').code,'SALE_PENDING');

 // No contactar and archived are read-only for the seller.
 const dnc=await makeAccount({assignedUserEmail:seller.email,doNotContact:true});
 assert.equal(expectStatus(await status(seller,{accountId:dnc,status:'contacted',expectedStatus:'new'}),403,'dnc').code,'DO_NOT_CONTACT_READ_ONLY');

 // --- Verification and «Avisar que no existe» (HU-06) ---
 const unverified=await makeAccount({assignedUserEmail:seller.email,verified:false});
 const first=expectStatus(await verify(seller,{action:'verify',accountId:unverified}),200,'verify');assert.equal(first.changed,true);
 assert.equal(expectStatus(await verify(seller,{action:'verify',accountId:unverified}),200,'verify again').changed,false);
 assert.equal((await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${unverified} AND action='business_verified'`.execute(db)).rows[0]?.n,1);
 expectStatus(await verify(other,{action:'verify',accountId:unverified}),403,'other cannot verify');
 expectStatus(await verify(seller,{action:'report_not_exists',accountId:unverified,note:'Cerró hace un año'}),200,'report');
 assert.equal(expectStatus(await verify(seller,{action:'report_not_exists',accountId:unverified}),409,'report twice').code,'REPORT_PENDING');
 assert.equal((await db.selectFrom('crmAccountReports').select('status').where('accountId','=',unverified).executeTakeFirstOrThrow()).status,'pending');

 // --- Notes ---
 const noteAccount=await makeAccount({assignedUserEmail:seller.email});
 const key=randomUUID();
 const created=expectStatus(await note(seller,{accountId:noteAccount,body:'Prefiere que lo llamen a la tarde',requestKey:key}),200,'note');
 assert.equal(expectStatus(await note(seller,{accountId:noteAccount,body:'Prefiere que lo llamen a la tarde',requestKey:key}),200,'note retry').id,created.id,'a retry does not duplicate');
 expectStatus(await note(other,{accountId:noteAccount,body:'x',requestKey:randomUUID()}),403,'other cannot note');
 // Owner decision N15: a note is not a contact, so the owner can still add one on a No contactar business.
 expectStatus(await note(seller,{accountId:dnc,body:'Pidió que no lo llamen más',requestKey:randomUUID()}),200,'dnc note');
 expectStatus(await note(other,{action:'delete',noteId:created.id}),403,'only author or admin deletes');
 expectStatus(await note(seller,{action:'delete',noteId:created.id}),200,'author deletes');
 assert.ok((await db.selectFrom('crmAccountNotes').select('deletedAt').where('id','=',created.id).executeTakeFirstOrThrow()).deletedAt);
 // --- Owner decision 2026-12-24: a confirmed send moves Nuevo to Contactado; a real reply (2026-12-19 B) moves either to En conversación ---
 {
  const register=(accountId:string,messages:{externalId:string;direction:'in'|'out';text:string}[])=>db.transaction().execute(trx=>registerUserscriptBatch(trx,{accountId,chat:{title:'Chat de prueba',phone:null},messages:messages.map(m=>({...m,sentAt:null,author:'Contacto'}))},seller as never));
  const statusOf=async(id:string)=>(await db.selectFrom('crmAccounts').select('status').where('id','=',id).executeTakeFirstOrThrow()).status;
  const outboundOnly=await makeAccount({assignedUserEmail:seller.email});
  await register(outboundOnly,[{externalId:`true_${randomUUID()}`,direction:'out',text:'Hola, te escribo por Hospeda'}]);
  assert.equal(await statusOf(outboundOnly),'contacted','a confirmed send alone reaches Contactado');
  const sent=await lastJournal(outboundOnly);assert.equal(sent?.origin,'communication');assert.match(sent?.cause??'',/^message:/);
  await register(outboundOnly,[{externalId:`false_${randomUUID()}`,direction:'in',text:'Hola, ¿de qué se trata?'}]);
  assert.equal(await statusOf(outboundOnly),'in_conversation','a reply moves Contactado to En conversación');
  // Opening a channel is not a send; confirming it is; undoing the only send returns to Nuevo, unless another attempt remains.
  const message=async(accountId:string,messageStatus:string)=>{const id=randomUUID();await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status) VALUES(${id}::uuid,${accountId},${accountId},'whatsapp','5493442000009',${seller.email},${messageStatus})`.execute(db);return id;};
  const setMessage=(id:string,messageStatus:string)=>sql`UPDATE crm_messages SET status=${messageStatus} WHERE id=${id}::uuid`.execute(db);
  const written=await makeAccount({assignedUserEmail:seller.email}),opened=await message(written,'whatsapp_opened');
  assert.equal(await statusOf(written),'new','an opened chat keeps Nuevo');
  await setMessage(opened,'manual_sent');assert.equal(await statusOf(written),'contacted');
  const secondSend=await message(written,'accepted');await setMessage(opened,'voided');
  assert.equal(await statusOf(written),'contacted','another send keeps Contactado');
  await setMessage(secondSend,'failed');assert.equal(await statusOf(written),'new','undoing the last send returns to Nuevo');
  // A status set by hand is never undone by a message, and a later status never goes back.
  const byHand=await makeAccount({assignedUserEmail:seller.email});expectStatus(await status(seller,{accountId:byHand,status:'contacted',expectedStatus:'new'}),200,'by hand');
  const handSend=await message(byHand,'manual_sent');await setMessage(handSend,'voided');assert.equal(await statusOf(byHand),'contacted','a manual Contactado stays');
  const ahead=await makeAccount({assignedUserEmail:seller.email,status:'interested'});await message(ahead,'manual_sent');assert.equal(await statusOf(ahead),'interested','a send never moves a business back');
  // Voiding the only reply of a business we had written to returns to Contactado, not to Nuevo.
  const wrote=await makeAccount({assignedUserEmail:seller.email});await message(wrote,'manual_sent');
  const [answer]=await register(wrote,[{externalId:`false_${randomUUID()}`,direction:'in',text:'Hola'}]);assert.equal(await statusOf(wrote),'in_conversation');
  await sql`UPDATE crm_inbound_messages SET status='voided',external_id=NULL WHERE id=${answer.id}::uuid`.execute(db);
  assert.equal(await db.transaction().execute(trx=>revertInConversationOnVoid(trx,{inboundId:answer.id!,accountId:wrote})),null);assert.equal(await statusOf(wrote),'contacted');
  const replied=await makeAccount({assignedUserEmail:seller.email});
  const inboundId=`false_${randomUUID()}`;
  const [result]=await register(replied,[{externalId:inboundId,direction:'in',text:'Hola, contame más'}]);
  assert.equal(result.status,'created');assert.equal(await statusOf(replied),'in_conversation','an inbound reply moves Nuevo to En conversación');
  const moved=await lastJournal(replied);assert.equal(moved?.action,'business_status_changed');assert.equal(moved?.origin,'communication');assert.equal(moved?.cause,`inbound:${result.id}`);
  // Owner decision 2026-12-19 (revised): whoever registers the reply moves the business, also one assigned to another seller.
  const foreign=await makeAccount({assignedUserEmail:seller.email});
  await db.transaction().execute(trx=>registerUserscriptBatch(trx,{accountId:foreign,chat:{title:'Chat ajeno',phone:null},messages:[{externalId:`false_${randomUUID()}`,direction:'in',text:'Hola',sentAt:null,author:'Contacto'}]},other as never));
  assert.equal(await statusOf(foreign),'in_conversation','another seller registering a reply moves the business too');
  // Voiding one reply keeps En conversación while another live reply from the business remains.
  const twice=await makeAccount({assignedUserEmail:seller.email});
  const [first]=await register(twice,[{externalId:`false_${randomUUID()}`,direction:'in',text:'Hola'}]);
  await register(twice,[{externalId:`false_${randomUUID()}`,direction:'in',text:'Sigo interesado'}]);
  await sql`UPDATE crm_inbound_messages SET status='voided',external_id=NULL WHERE id=${first.id}::uuid`.execute(db);
  const kept=await db.transaction().execute(trx=>revertInConversationOnVoid(trx,{inboundId:first.id!,accountId:twice}));
  assert.ok(kept,'the revert explains why the status stays');assert.equal(await statusOf(twice),'in_conversation','another live reply keeps En conversación');
  // With its only reply voided, the business goes back to Nuevo.
  await sql`UPDATE crm_inbound_messages SET status='voided',external_id=NULL WHERE id=${result.id}::uuid`.execute(db);
  assert.equal(await db.transaction().execute(trx=>revertInConversationOnVoid(trx,{inboundId:result.id!,accountId:replied})),null);assert.equal(await statusOf(replied),'new','voiding the only reply undoes the automatic En conversación');
  const already=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
  await register(already,[{externalId:`false_${randomUUID()}`,direction:'in',text:'Gracias'}]);
  assert.equal(await statusOf(already),'interested','only Nuevo moves on an inbound');
 }
 console.log('business status tests passed');
}finally{await finish();}
