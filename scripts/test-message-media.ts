// Spec 114 phase 1 integration coverage: /register writes crm_message_media. Run only against a disposable, migrated database.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {db} from '../src/helpers/db';
import {sql} from 'kysely';
import {setServerSession} from '../src/helpers/getSetServerSession';
import {assertBusinessAccess,CrmForbidden} from '../src/helpers/crmPermissions';
import {tokenCreate,prepare,materialAdd,dispatch,register,voidRegistration} from '../src/endpoints/userscript';
import {transcribe} from '../src/endpoints/userscriptTranscribe';
import {mediaUpload} from '../src/endpoints/userscriptMediaUpload';
import {handle as viewMedia} from '../src/endpoints/messageMediaView';
import {sweepMessageMediaUploads} from '../src/helpers/messageMediaUpload';
import {createR2Storage,r2Config,R2Unavailable} from '../src/helpers/r2';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import superjson from 'superjson';
import {post as qualityPost} from '../src/endpoints/dataQuality';
import {handle as changeMaterial} from '../src/endpoints/messageMediaMaterial';
import {dhashPending,dhash as saveDhash} from '../src/endpoints/salesMaterials';
import {businessTimeline} from '../src/helpers/businessHistoryServer';
import {businessFields} from '../src/helpers/dataNormalization';
import type {MergePreview} from '../src/endpoints/dataQuality.schema';

assert.equal(process.env.CRM_TEST_DATABASE,'1');
// Prepared WhatsApp drafts never call R2 for this flow; a dead endpoint makes any unexpected call fail loudly.
Object.assign(process.env,{R2_ACCOUNT_ID:'test-account',R2_ACCESS_KEY_ID:'test-key',R2_SECRET_ACCESS_KEY:'test-secret',R2_BUCKET:'crm-material',R2_ENDPOINT:'http://127.0.0.1:9',PUBLIC_APP_URL:'https://crm.example.test'});
const stamp=randomUUID();
async function identity(role:'admin'|'user'){const user=await db.insertInto('users').values({email:`media-${role}-${randomUUID()}@example.test`,displayName:role,role}).returningAll().executeTakeFirstOrThrow(),session={id:user.email,createdAt:Date.now(),lastAccessed:Date.now()};await db.insertInto('sessions').values({id:session.id,userId:user.id,expiresAt:new Date(Date.now()+3600000)}).execute();const response=new Response();await setServerSession(response,session);return {user,cookie:response.headers.get('set-cookie')!.split(';')[0]!};}
const scripted=(token:string)=>({Authorization:`Bearer ${token}`,'X-Hospeda-Userscript-Version':'2.0.0','Content-Type':'application/json'});
const req=(path:string,token:string,body:unknown)=>new Request(`http://localhost/_api/userscript/${path}`,{method:'POST',body:JSON.stringify(body),headers:scripted(token)});
type Media={materialId:string|null;title:string|null;matchSource:string|null}|null;
type Result={externalId:string;status:string;id?:string;reason?:string;media:Media};
type Row={kind:string;fileName:string|null;durationSeconds:number|null;transcribed:boolean;dhash:string|null;materialId:string|null;materialVersion:number|null;matchSource:string|null;matchedByEmail:string|null;matchedAt:Date|null;copyObjectKey:string|null;copyMime:string|null;copyBytes:number|null};
/** Flips the 3 lowest bits of the first hex digit: a near-identical image. */
const near=(hash:string)=>(Number.parseInt(hash[0]!,16)^0x7).toString(16)+hash.slice(1);
try{
 const seller=await identity('user'),other=await identity('user');
 const issue=async(cookie:string,label:string)=>(await tokenCreate(new Request('http://localhost/_api/userscript/tokens',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({label})})).then(r=>r.json()) as {token:string}).token;
 const token=await issue(seller.cookie,'Media'),otherToken=await issue(other.cookie,'Media other');
 const phone=`+5493442${String(100000+Math.floor(Math.random()*900000))}`;
 const account=await db.insertInto('crmAccounts').values({nombre:`Media ${stamp}`,ciudad:'Colón',assignedUserEmail:seller.user.email,telefono:phone,status:'contacted'}).returningAll().executeTakeFirstOrThrow();
 const accountId=String(account.id),chat={title:`H${account.id}`,phone};
 const material=async(m:{title:string;kind?:string;fileName:string;mime:string;dhash?:string|null;status?:'active'|'archived'})=>{
  const id=randomUUID();
  await sql`INSERT INTO crm_sales_materials(id,title,kind,source,created_by_email) VALUES(${id}::uuid,${m.title},${m.kind??'deliverable'},'file',${seller.user.email})`.execute(db);
  await sql`INSERT INTO crm_sales_material_versions(id,material_id,version,object_key,file_name,mime_type,byte_size,actor_email,dhash) VALUES(${randomUUID()}::uuid,${id}::uuid,1,${`materials/${id}/v1`},${m.fileName},${m.mime},1000,${seller.user.email},${m.dhash??null})`.execute(db);
  await sql`UPDATE crm_sales_materials SET current_version=1 WHERE id=${id}::uuid`.execute(db);
  if(m.status==='archived')await sql`UPDATE crm_sales_materials SET status='archived',archived_at=now(),archived_by_email=${seller.user.email} WHERE id=${id}::uuid`.execute(db);
  return id;
 };
 const imageHash=randomBytes(8).toString('hex');
 const doc=await material({title:`Folleto ${stamp}`,fileName:`folleto-${stamp}.pdf`,mime:'application/pdf'});
 const img=await material({title:`Flyer ${stamp}`,fileName:`flyer-${stamp}.jpg`,mime:'image/jpeg',dhash:imageHash});
 const internal=await material({title:`Interno ${stamp}`,kind:'internal',fileName:`interno-${stamp}.pdf`,mime:'application/pdf'});
 const archived=await material({title:`Archivado ${stamp}`,fileName:`archivado-${stamp}.pdf`,mime:'application/pdf',status:'archived'});
 const reg=async(messages:Record<string,unknown>[],auth=token,target:{accountId:string;chat:{title:string;phone:string|null}}={accountId,chat}):Promise<Result[]>=>{const r=await register(req('register',auth,{...target,messages:messages.map(m=>({direction:'in',sentAt:new Date().toISOString(),author:null,...m}))}));assert.equal(r.status,200,await r.clone().text());return (await r.json() as {results:Result[]}).results;};
 const rows=async(externalId:string)=>(await sql<Row>`SELECT mm.kind,mm.file_name AS "fileName",mm.duration_seconds AS "durationSeconds",mm.transcribed,mm.dhash,mm.material_id::text AS "materialId",mm.material_version AS "materialVersion",mm.match_source AS "matchSource",mm.matched_by_email AS "matchedByEmail",mm.matched_at AS "matchedAt",mm.copy_object_key AS "copyObjectKey",mm.copy_mime AS "copyMime",mm.copy_bytes AS "copyBytes" FROM crm_message_media mm LEFT JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id LEFT JOIN crm_messages m ON m.id=mm.message_id WHERE i.external_id=${externalId} OR m.external_id=${externalId}`.execute(db)).rows;
 const one=async(externalId:string)=>{const found=await rows(externalId);assert.equal(found.length,1,`one media row for ${externalId}`);return found[0]!;};

 // A message without media gets no row and media:null; a 2.0.0 batch (media, no mediaInfo) still gets its row, without material.
 {
  const plain=`plain_${randomUUID()}`,legacy=`legacy_${randomUUID()}`;
  const [a,b]=await reg([{externalId:plain,text:'Hola'},{externalId:legacy,text:'[video]',media:'video'}]);
  assert.equal(a!.status,'created');assert.equal(a!.media,null);assert.equal((await rows(plain)).length,0);
  assert.equal(b!.status,'created');assert.deepEqual(b!.media,{materialId:null,title:null,matchSource:null});
  const row=await one(legacy);assert.equal(row.kind,'video');assert.equal(row.materialId,null);assert.equal(row.matchedAt,null);assert.equal(row.transcribed,false);
 }
 // dHash: a near-identical inbound image is associated with the image material; the hash is stored.
 const imageId=`image_${randomUUID()}`;
 {
  const [r]=await reg([{externalId:imageId,text:'[imagen]',media:'image',mediaInfo:{dhash:near(imageHash)}}]);
  assert.equal(r!.status,'created');assert.deepEqual(r!.media,{materialId:img,title:`Flyer ${stamp}`,matchSource:'dhash'});
  const row=await one(imageId);assert.deepEqual({kind:row.kind,dhash:row.dhash,materialId:row.materialId,materialVersion:row.materialVersion,matchSource:row.matchSource,matchedByEmail:row.matchedByEmail},{kind:'image',dhash:near(imageHash),materialId:img,materialVersion:1,matchSource:'dhash',matchedByEmail:null});
  assert.ok(row.matchedAt,'an automatic match records when');
 }
 // Idempotency: a retry is a duplicate, never a second row, and never overwrites a manual association.
 {
  const [again]=await reg([{externalId:imageId,text:'[imagen]',media:'image',mediaInfo:{dhash:near(imageHash)}}]);
  assert.equal(again!.status,'duplicate');assert.equal((await rows(imageId)).length,1);
  await sql`UPDATE crm_message_media mm SET material_id=${doc}::uuid,material_version=1,match_source='manual',matched_by_email=${seller.user.email},matched_at=now() FROM crm_inbound_messages i WHERE i.id=mm.inbound_message_id AND i.external_id=${imageId}`.execute(db);
  const [retry]=await reg([{externalId:imageId,text:'[imagen]',media:'image',mediaInfo:{dhash:imageHash,materialId:img}}]);
  assert.equal(retry!.status,'duplicate');assert.deepEqual(retry!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'manual'},'the duplicate reports the kept association');
  const row=await one(imageId);assert.equal(row.materialId,doc);assert.equal(row.matchSource,'manual');
  const [colleague]=await reg([{externalId:imageId,text:'[imagen]',media:'image',mediaInfo:{materialId:img}}],otherToken);
  assert.equal(colleague!.status,'duplicate');assert.equal((await one(imageId)).materialId,doc,'another seller registering the same message changes nothing');
 }
 // File name: exact against the current version's file name (sent document), then the name without extension against the title.
 {
  const exact=`docname_${randomUUID()}`,byTitle=`doctitle_${randomUUID()}`;
  const [a]=await reg([{externalId:exact,direction:'out',text:`[documento: Folleto-${stamp}.PDF]`,media:'document',mediaInfo:{fileName:`  Folleto-${stamp}.PDF `}}]);
  assert.equal(a!.status,'created',a!.reason);assert.deepEqual(a!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'});
  const row=await one(exact);assert.equal(row.fileName,`Folleto-${stamp}.PDF`,'the trimmed file name is stored');assert.equal(row.materialVersion,1);
  const [b]=await reg([{externalId:byTitle,text:`[documento: FOLLETO   ${stamp}.docx]`,media:'document',mediaInfo:{fileName:`FOLLETO   ${stamp}.docx`}}]);
  assert.deepEqual(b!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'});
 }
 // Manual choice in the preview wins; internal and archived materials are never associated, manually or by name.
 {
  const manual=`manual_${randomUUID()}`,internalChoice=`internal_${randomUUID()}`,internalName=`internalname_${randomUUID()}`,archivedName=`archived_${randomUUID()}`;
  const [m]=await reg([{externalId:manual,text:'[video]',media:'video',mediaInfo:{materialId:doc}}]);
  assert.deepEqual(m!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'manual'});const row=await one(manual);assert.equal(row.matchedByEmail,seller.user.email);assert.equal(row.materialVersion,1);
  const [i]=await reg([{externalId:internalChoice,text:'[documento]',media:'document',mediaInfo:{materialId:internal,fileName:`folleto-${stamp}.pdf`}}]);
  assert.deepEqual(i!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'},'an internal manual choice is ignored and the automatic rules run');
  const [n]=await reg([{externalId:internalName,text:'[documento]',media:'document',mediaInfo:{fileName:`interno-${stamp}.pdf`}}]);
  assert.deepEqual(n!.media,{materialId:null,title:null,matchSource:null},'an internal material is never matched by name');
  const [ar]=await reg([{externalId:archivedName,text:'[documento]',media:'document',mediaInfo:{fileName:`archivado-${stamp}.pdf`,materialId:archived}}]);
  assert.deepEqual(ar!.media,{materialId:null,title:null,matchSource:null},'an archived material is never associated');
 }
 // Share: the material sent from the panel with this message wins (attached file of a dispatched draft).
 {
  const prepared=await prepare(req('prepare',token,{id:randomUUID(),accountId,contactId:null,templateId:null,purpose:'resume'}));assert.equal(prepared.status,200,await prepared.clone().text());
  const p=await prepared.json() as {messageId:string;revision:number;body:string};
  const added=await materialAdd(req('material_add',token,{messageId:p.messageId,revision:p.revision,materialId:doc}));assert.equal(added.status,200,await added.clone().text());
  const draft={...p,...await added.json() as {revision:number;body:string}};
  const sent=await dispatch(req('dispatch',token,{id:draft.messageId,revision:draft.revision}));assert.equal(sent.status,200,await sent.clone().text());
  const shared=`shared_${randomUUID()}`;
  // The file name points at another material on purpose: the send recorded for the message comes first.
  const [s]=await reg([{externalId:shared,direction:'out',text:draft.body,media:'document',mediaInfo:{fileName:`flyer-${stamp}.jpg`}}]);
  assert.equal(s!.id,draft.messageId,'the register completed the dispatched draft');assert.deepEqual(s!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'share'});
  const row=await one(shared);assert.equal(row.materialVersion,1);
 }
 // Transcriptions: accepted only with a proof for this user, business and WhatsApp id from the last 24 hours.
 {
  const proof=async(m:{externalId:string;email?:string;age?:string;account?:string})=>{const id=randomUUID();await sql`INSERT INTO crm_message_transcriptions(id,user_email,account_id,external_id,duration_seconds,status,created_at) VALUES(${id}::uuid,${m.email??seller.user.email},${m.account??accountId}::bigint,${m.externalId},12,'succeeded',now()-${m.age??'1 minute'}::interval)`.execute(db);return id;};
  const ok=`audio_${randomUUID()}`;
  const [a]=await reg([{externalId:ok,text:'Hola, sí me interesa',media:'audio',mediaInfo:{transcribed:true,transcriptionId:await proof({externalId:ok}),durationSeconds:12}}]);
  assert.equal(a!.status,'created');const row=await one(ok);assert.equal(row.transcribed,true);assert.equal(row.durationSeconds,12);assert.equal(row.kind,'audio');
  const otherAccount=await db.insertInto('crmAccounts').values({nombre:`Media other ${stamp}`,ciudad:'Colón',assignedUserEmail:seller.user.email,status:'contacted'}).returning('id').executeTakeFirstOrThrow();
  const cases:[string,(x:string)=>Promise<string|null>][]=[
   ['another user',x=>proof({externalId:x,email:other.user.email})],
   ['another WhatsApp id',()=>proof({externalId:`elsewhere_${randomUUID()}`})],
   ['expired (older than 24 h)',x=>proof({externalId:x,age:'25 hours'})],
   ['another business',x=>proof({externalId:x,account:String(otherAccount.id)})],
   ['an unknown id',async()=>randomUUID()],
   ['no id',async()=>null],
  ];
  for(const [label,make] of cases){
   const x=`audio_bad_${randomUUID()}`;const [r]=await reg([{externalId:x,text:'[audio 0:12]',media:'audio',mediaInfo:{transcribed:true,transcriptionId:await make(x),durationSeconds:12}}]);
   assert.equal(r!.status,'created',label);assert.equal((await one(x)).transcribed,false,`transcriptionId of ${label} → transcribed=false`);
  }
  const x=`audio_notaudio_${randomUUID()}`;const [r]=await reg([{externalId:x,text:'[imagen]',media:'image',mediaInfo:{transcribed:true,transcriptionId:await proof({externalId:x})}}]);
  assert.equal(r!.status,'created');assert.equal((await one(x)).transcribed,false,'only audio can be a transcription');
 }
 // Spec 114 phase 3: /transcribe against a mocked OpenAI (OPENAI_BASE_URL is a test-only override), proof row, limits, permissions.
 {
  const calls:{auth:string|undefined;length:number}[]=[];let mode:'ok'|'empty'|'rate'|'boom'='ok',delayMs=0;
  const openai=createServer((request,response)=>{const chunks:Buffer[]=[];request.on('data',c=>chunks.push(c as Buffer));request.on('end',()=>setTimeout(()=>{calls.push({auth:request.headers.authorization,length:Buffer.concat(chunks).length});response.setHeader('Content-Type','application/json');
   if(mode==='rate'){response.statusCode=429;response.end('{"error":"slow down"}');}else if(mode==='boom'){response.statusCode=500;response.end('{"error":"boom"}');}else response.end(JSON.stringify({text:mode==='empty'?'  ':'  Hola, ¿tienen lugar? \n'}));},delayMs));});
  await new Promise<void>(resolve=>openai.listen(0,'127.0.0.1',resolve));
  const keep={key:process.env.OPENAI_API_KEY,base:process.env.OPENAI_BASE_URL};
  Object.assign(process.env,{OPENAI_API_KEY:'sk-test-integration',OPENAI_BASE_URL:`http://127.0.0.1:${(openai.address() as AddressInfo).port}/v1`});
  const send=async(m:{auth?:string;account?:string;externalId?:string;type?:string;bytes?:number;duration?:string|null;omitFile?:boolean;automatic?:boolean}={})=>{
   const form=new FormData();form.set('accountId',m.account??accountId);form.set('externalId',m.externalId??`tr_${randomUUID()}`);if(m.duration!==null)form.set('durationSeconds',m.duration??'12');
   if(m.automatic)form.set('automatic','1');
   if(!m.omitFile)form.set('file',new Blob([new Uint8Array(m.bytes??2048)],{type:m.type??'audio/ogg; codecs=opus'}),'voice.ogg');
   const res=await transcribe(new Request('http://localhost/_api/userscript/transcribe',{method:'POST',body:form,headers:{Authorization:`Bearer ${m.auth??token}`,'X-Hospeda-Userscript-Version':'2.0.0'}}));
   return {status:res.status,body:await res.json() as {ok?:boolean;text?:string;transcriptionId?:string;reason?:string;error?:string}};
  };
  const count=async(email=seller.user.email)=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${email}`.execute(db)).rows[0]!.n);
  try{
   // The suite shares one database across runs: start this user's attempt history empty so counts and the hourly window are exact.
   await sql`DELETE FROM crm_message_transcriptions WHERE user_email=${seller.user.email}`.execute(db);
   // Success: trimmed text, a proof row without text, and /register accepts it for that WhatsApp id only.
   const externalId=`tr_ok_${randomUUID()}`,ok=await send({externalId});
   assert.equal(ok.status,200);assert.equal(ok.body.ok,true);assert.equal(ok.body.text,'Hola, ¿tienen lugar?');assert.ok(ok.body.transcriptionId);
   assert.equal(calls.length,1);assert.equal(calls[0]!.auth,'Bearer sk-test-integration');
   const stored=(await sql<Record<string,unknown>>`SELECT * FROM crm_message_transcriptions WHERE id=${ok.body.transcriptionId!}::uuid`.execute(db)).rows[0]!;
   assert.equal(stored.userEmail,seller.user.email);assert.equal(String(stored.accountId),accountId);assert.equal(stored.externalId,externalId);assert.equal(stored.durationSeconds,12);assert.ok(!JSON.stringify(stored).includes('Hola'),'no text stored');
   const [reg1]=await reg([{externalId,text:ok.body.text!,media:'audio',mediaInfo:{transcribed:true,transcriptionId:ok.body.transcriptionId,durationSeconds:12}}]);assert.equal(reg1!.status,'created');assert.equal((await one(externalId)).transcribed,true);
   // A note the automatic registration saved before anybody played it: transcribing it completes the registered message, once.
   {
    // Another suite may have left the automatic registration off in the shared database.
    await sql`INSERT INTO app_settings(key,value) VALUES('crm_userscript_auto_register',${JSON.stringify({enabled:true})}) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`.execute(db);
    const noteText=async(x:string)=>(await sql<{text:string|null;body:string|null;revision:number|null}>`SELECT text_body AS text,NULL::text AS body,NULL::int AS revision FROM crm_inbound_messages WHERE external_id=${x} UNION ALL SELECT text_body,body,revision FROM crm_messages WHERE external_id=${x}`.execute(db)).rows[0]!;
    const auto=async(messages:Record<string,unknown>[])=>{const r=await register(req('register',token,{accountId,chat,automatic:true,messages:messages.map(m=>({direction:'in',sentAt:new Date().toISOString(),author:null,...m}))}));assert.equal(r.status,200,await r.clone().text());return (await r.json() as {results:Result[]}).results;};
    const journal=async(x:string)=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_communication_journal WHERE action='audio_transcribed' AND after_value->>'externalId'=${x}`.execute(db)).rows[0]!.n);
    const media={media:'audio',mediaInfo:{durationSeconds:12}},TEXT='Hola, ¿tienen lugar?';
    for(const direction of ['in','out'] as const){
     const x=`late_${direction}_${randomUUID()}`,[created]=await auto([{externalId:x,direction,text:'[audio 0:12]',...media}]);assert.equal(created!.status,'created',created!.reason);
     const before=await noteText(x);assert.equal((await one(x)).transcribed,false);
     const done=await send({externalId:x}) as {body:{applied?:boolean}};assert.equal(done.body.applied,true,direction);
     const after=await noteText(x);assert.equal(after.text,TEXT);if(direction==='out'){assert.equal(after.body,TEXT);assert.equal(after.revision,before.revision,'voiding compares the revision');}
     assert.equal((await one(x)).transcribed,true);assert.equal(await journal(x),1);
     assert.equal((await send({externalId:x}) as {body:{applied?:boolean}}).body.applied,false,'a second transcript changes nothing');assert.equal(await journal(x),1);
     // A note played again after a reload is not paid for again.
     const attempts=await count();assert.equal((await send({externalId:x,automatic:true})).body.reason,'not_needed');assert.equal(await count(),attempts);
     // The automatic registration can still be voided, which releases the WhatsApp id.
     const registration=(await sql<{id:string}>`SELECT id::text AS id FROM crm_auto_registrations WHERE external_id=${x}`.execute(db)).rows[0]!;
     const voided=await voidRegistration(req('void',token,{id:registration.id,reason:'Prueba de anulación'}));assert.equal(voided.status,200,await voided.clone().text());assert.deepEqual((await voided.json() as {skipped:string[]}).skipped,[],direction);
     assert.equal((await send({externalId:x,automatic:true})).body.reason,'not_needed','voided');
    }
    // Another seller can see the business but did not register the note: their transcript never touches it.
    const foreign=`late_foreign_${randomUUID()}`;await auto([{externalId:foreign,text:'[audio 0:12]',...media}]);
    assert.equal((await send({auth:otherToken,externalId:foreign,automatic:true})).body.reason,'not_needed');
    const theirs=await send({auth:otherToken,externalId:foreign}) as {body:{ok?:boolean;applied?:boolean;transcriptionId?:string}};assert.equal(theirs.body.ok,true);assert.equal(theirs.body.applied,false,'only who registered it or can modify the business');
    await reg([{externalId:foreign,text:'Texto ajeno',media:'audio',mediaInfo:{durationSeconds:12,transcribed:true,transcriptionId:theirs.body.transcriptionId}}],otherToken);assert.equal((await noteText(foreign)).text,'[audio 0:12]');
    // Registered while it was being transcribed: the same message sent again completes it, only with a valid proof.
    const race=`late_race_${randomUUID()}`,proofBody=(await send({externalId:race}) as {body:{applied?:boolean;transcriptionId?:string}}).body;assert.equal(proofBody.applied,false,'nothing registered yet');
    await auto([{externalId:race,text:'[audio 0:12]',...media}]);
    const again=(transcriptionId:string,text=TEXT)=>auto([{externalId:race,text,media:'audio',mediaInfo:{durationSeconds:12,transcribed:true,transcriptionId}}]);
    assert.equal((await again(randomUUID()))[0]!.status,'duplicate');assert.equal((await noteText(race)).text,'[audio 0:12]','no proof, no change');
    const completed=(await again(proofBody.transcriptionId!))[0]! as Result&{applied?:boolean};assert.equal(completed.status,'duplicate');assert.equal(completed.applied,true);assert.equal((await noteText(race)).text,TEXT);
    await again(proofBody.transcriptionId!,'Otro texto');assert.equal((await noteText(race)).text,TEXT,'a text is never overwritten');
    // Only the fixed text is replaced.
    const written=`late_text_${randomUUID()}`;await auto([{externalId:written,text:'Escrito a mano',...media}]);
    assert.equal((await send({externalId:written}) as {body:{applied?:boolean}}).body.applied,false);assert.equal((await noteText(written)).text,'Escrito a mano');
   }
   await sql`DELETE FROM crm_message_transcriptions WHERE user_email=${seller.user.email}`.execute(db);
   // Failures are typed.
   const before=await count();
   mode='empty';assert.deepEqual((await send()).body,{ok:false,reason:'empty'});
   mode='rate';assert.equal((await send()).body.reason,'provider_busy','a provider 429 is not our hourly limit');
   mode='boom';assert.equal((await send()).body.reason,'provider_error');mode='ok';
   // Every attempt is reserved before the provider is called: failed ones count toward the limit but are never proof for /register.
   assert.equal(await count(),before+3,'failed attempts are recorded and counted');
   const failedRows=(await sql<{id:string;status:string}>`SELECT id::text AS id,status FROM crm_message_transcriptions WHERE user_email=${seller.user.email} AND status<>'succeeded'`.execute(db)).rows;
   assert.equal(failedRows.length,3);assert.ok(failedRows.every(r=>r.status==='failed'),'settled as failed, none left pending');
   const failedProof=`tr_failed_${randomUUID()}`;await sql`UPDATE crm_message_transcriptions SET external_id=${failedProof} WHERE id=${failedRows[0]!.id}::uuid`.execute(db);
   const [regFailed]=await reg([{externalId:failedProof,text:'[audio 0:12]',media:'audio',mediaInfo:{transcribed:true,transcriptionId:failedRows[0]!.id,durationSeconds:12}}]);assert.equal(regFailed!.status,'created');assert.equal((await one(failedProof)).transcribed,false,'a failed attempt is not proof');
   // Concurrency: at most 2 run at once per user (the rest answer rate_limited without calling the provider); slots are reserved under a lock.
   delayMs=400;const concurrentBefore=calls.length,burst=await Promise.all([send(),send(),send(),send()]);delayMs=0;
   assert.equal(burst.filter(r=>r.body.ok===true).length,2,'two in flight');assert.equal(burst.filter(r=>r.body.reason==='rate_limited').length,2);assert.equal(calls.length-concurrentBefore,2,'limited requests never reach the provider');
   assert.equal((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${seller.user.email} AND status='pending'`.execute(db)).rows[0]!.n,'0','nothing left pending');
   // Input validation: type, size, empty file, missing fields; nothing reaches OpenAI.
   const sent=calls.length;
   const badType=await send({type:'image/png'});assert.equal(badType.status,415);assert.equal(badType.body.reason,'unsupported');
   const noType=await send({type:''});assert.equal(noType.status,415);
   const big=await send({bytes:25*1024*1024+1});assert.equal(big.status,413);assert.equal(big.body.reason,'too_large');
   assert.equal((await send({bytes:0})).status,415);
   assert.equal((await send({omitFile:true})).status,400);assert.equal((await send({duration:'601'})).status,400);assert.equal((await send({account:'abc'})).status,400);
   assert.equal(calls.length,sent,'invalid input never reaches the provider');
   // Permissions: no token, unknown business.
   assert.equal((await send({auth:'hcu_invalid'})).status,401);
   // Another seller reads this business (the seed lets sellers read each other's businesses) but cannot write it: transcribing needs read access only.
   await assert.rejects(()=>assertBusinessAccess(db,accountId,other.user,true,false),CrmForbidden);
   const readOnly=await send({auth:otherToken});assert.equal(readOnly.status,200);assert.equal(readOnly.body.ok,true,'read access is enough (transcribing is not contacting)');
   assert.equal((await send({account:'999999999999'})).status,404);
   // A stale pending row (crashed request, older than 2 minutes) frees its in-flight slot; a fresh one holds it. Both count toward the hour.
   {
    const hold=async(age:string)=>{const id=randomUUID();await sql`INSERT INTO crm_message_transcriptions(id,user_email,account_id,external_id,status,created_at) VALUES(${id}::uuid,${seller.user.email},${accountId}::bigint,${'pending_'+id},'pending',now()-${age}::interval)`.execute(db);return id;};
    const fresh=[await hold('10 seconds'),await hold('20 seconds')];
    const blocked=await send();assert.equal(blocked.status,429);assert.equal(blocked.body.reason,'rate_limited','two fresh pending rows hold both slots');
    await sql`UPDATE crm_message_transcriptions SET created_at=now()-interval '3 minutes' WHERE id=ANY(${fresh}::uuid[])`.execute(db);
    assert.equal((await send()).body.ok,true,'stale pending rows free their slots');
    await sql`DELETE FROM crm_message_transcriptions WHERE id=ANY(${fresh}::uuid[])`.execute(db);
   }
   // An exception while transcribing settles the row as failed (never left pending) and answers 500; a settle that fails once is retried.
   {
    const request=()=>{const form=new FormData();form.set('accountId',accountId);form.set('externalId',`tr_deps_${randomUUID()}`);form.set('file',new Blob([new Uint8Array(64)],{type:'audio/ogg'}),'voice.ogg');return new Request('http://localhost/_api/userscript/transcribe',{method:'POST',body:form,headers:{Authorization:`Bearer ${token}`,'X-Hospeda-Userscript-Version':'2.0.0'}});};
    const quiet=console.error;console.error=()=>{};
    try{
     const pendingBefore=async()=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${seller.user.email} AND status='pending'`.execute(db)).rows[0]!.n);
     const failedBefore=Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${seller.user.email} AND status='failed'`.execute(db)).rows[0]!.n);
     const boom=await transcribe(request(),{transcribeImpl:async()=>{throw new Error('provider exploded');}});assert.equal(boom.status,500);
     assert.equal(await pendingBefore(),0,'an exception never leaves a pending row');
     assert.equal(Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${seller.user.email} AND status='failed'`.execute(db)).rows[0]!.n),failedBefore+1,'settled as failed');
     let calls=0;const retried=await transcribe(request(),{transcribeImpl:async()=>({ok:true,text:'Hola'}),updateStatus:async(id,status)=>{calls++;if(calls===1)throw new Error('connection reset');return sql`UPDATE crm_message_transcriptions SET status=${status} WHERE id=${id}::uuid`.execute(db);}});
     const body=await retried.json() as {ok?:boolean;transcriptionId?:string};assert.equal(calls,2,'the settle was retried once');assert.equal(body.ok,true);
     assert.equal((await sql<{status:string}>`SELECT status FROM crm_message_transcriptions WHERE id=${body.transcriptionId!}::uuid`.execute(db)).rows[0]!.status,'succeeded');
     const lost=await transcribe(request(),{transcribeImpl:async()=>({ok:true,text:'Hola'}),updateStatus:async()=>{throw new Error('db down');}});
     assert.equal((await lost.json() as {ok?:boolean}).ok,false,'a success whose proof could not be settled is not reported as one');
     await sql`UPDATE crm_message_transcriptions SET status='failed' WHERE user_email=${seller.user.email} AND status='pending'`.execute(db);
    }finally{console.error=quiet;}
   }
   // Hourly limit per user, from the table (60); old rows leave the window.
   const already=await count();
   await sql`INSERT INTO crm_message_transcriptions(id,user_email,account_id,external_id,status,created_at) SELECT gen_random_uuid(),${seller.user.email},${accountId}::bigint,'bulk_'||g,'succeeded',now() FROM generate_series(1,${60-already}) g`.execute(db);
   const limited=await send();assert.equal(limited.status,429);assert.equal(limited.body.reason,'rate_limited');
   await sql`UPDATE crm_message_transcriptions SET created_at=now()-interval '2 hours' WHERE user_email=${seller.user.email} AND external_id LIKE 'bulk_%'`.execute(db);
   assert.equal((await send()).body.ok,true,'old transcriptions leave the window');
   // Without a key: 200 disabled, nothing recorded.
   delete process.env.OPENAI_API_KEY;const off=await send();assert.equal(off.status,200);assert.deepEqual(off.body,{ok:false,reason:'disabled'});
  }finally{
   for(const [name,value] of [['OPENAI_API_KEY',keep.key],['OPENAI_BASE_URL',keep.base]] as const){if(value===undefined)delete process.env[name];else process.env[name]=value;}
   await new Promise(resolve=>openai.close(resolve));
  }
 }
 // Image copies: only this user's pending, unexpired upload for the same business and WhatsApp id is attached and completed.
 {
  const upload=async(m:{externalId:string;email?:string;expires?:string})=>{const id=randomUUID(),key=`message-media/${accountId}/${randomUUID()}.jpg`;await sql`INSERT INTO crm_message_media_uploads(id,object_key,account_id,external_id,actor_email,mime,bytes,expires_at) VALUES(${id}::uuid,${key},${accountId}::bigint,${m.externalId},${m.email??seller.user.email},'image/jpeg',5000,now()+${m.expires??'1 hour'}::interval)`.execute(db);return {id,key};};
  const status=async(id:string)=>(await sql<{status:string}>`SELECT status FROM crm_message_media_uploads WHERE id=${id}::uuid`.execute(db)).rows[0]!.status;
  const good=`copy_${randomUUID()}`,u=await upload({externalId:good});
  const [a]=await reg([{externalId:good,text:'[imagen]',media:'image',mediaInfo:{uploadId:u.id}}]);
  assert.equal(a!.status,'created');const row=await one(good);assert.deepEqual({key:row.copyObjectKey,mime:row.copyMime,bytes:row.copyBytes},{key:u.key,mime:'image/jpeg',bytes:5000});assert.equal(await status(u.id),'completed');
  for(const [label,make] of [['another user',(x:string)=>upload({externalId:x,email:other.user.email})],['expired',(x:string)=>upload({externalId:x,expires:'-1 minute'})],['another WhatsApp id',()=>upload({externalId:`elsewhere_${randomUUID()}`})]] as const){
   const x=`copy_bad_${randomUUID()}`,bad=await make(x);const [r]=await reg([{externalId:x,text:'[imagen]',media:'image',mediaInfo:{uploadId:bad.id}}]);
   assert.equal(r!.status,'created',label);assert.equal((await one(x)).copyObjectKey,null,`uploadId of ${label} is ignored`);assert.equal(await status(bad.id),'pending',`the ${label} upload stays pending`);
  }
  const reuse=`copy_reuse_${randomUUID()}`;const [r]=await reg([{externalId:reuse,text:'[imagen]',media:'image',mediaInfo:{uploadId:u.id}}]);
  assert.equal(r!.status,'created');assert.equal((await one(reuse)).copyObjectKey,null,'a completed upload is never attached twice');
 }
 // «No contactar»: a sent message with media is rejected and writes no row; a received one is recorded with its row.
 {
  await db.updateTable('crmAccounts').set({doNotContact:true}).where('id','=',account.id).execute();
  try{
   const out=`dnc_out_${randomUUID()}`,inb=`dnc_in_${randomUUID()}`;
   const [o]=await reg([{externalId:out,direction:'out',text:'[imagen]',media:'image',mediaInfo:{dhash:imageHash}}]);assert.equal(o!.status,'rejected');assert.equal(o!.media,null);assert.equal((await rows(out)).length,0);
   const [i]=await reg([{externalId:inb,text:'[imagen]',media:'image',mediaInfo:{dhash:imageHash}}]);assert.equal(i!.status,'created');assert.equal((await one(inb)).materialId,img);
  }finally{await db.updateTable('crmAccounts').set({doNotContact:false}).where('id','=',account.id).execute();}
 }
 // A manual choice needs write access: a colleague with read access only gets the automatic match.
 {
  const x=`colleague_manual_${randomUUID()}`;const [r]=await reg([{externalId:x,text:'[documento]',media:'document',mediaInfo:{materialId:img,fileName:`folleto-${stamp}.pdf`}}],otherToken);
  assert.equal(r!.status,'created');assert.deepEqual(r!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'});assert.equal((await one(x)).matchedByEmail,null);
 }
 const lineAccount=async(label:string)=>{const p=`+5493442${String(100000+Math.floor(Math.random()*900000))}`,a=await db.insertInto('crmAccounts').values({nombre:`Media ${label} ${stamp}`,ciudad:'Colón',assignedUserEmail:seller.user.email,telefono:p,status:'contacted'}).returningAll().executeTakeFirstOrThrow();return {id:String(a.id),target:{accountId:String(a.id),chat:{title:`H${a.id}`,phone:p}},phone:p};};
 const attempt=async(a:{id:string;phone:string},status:'whatsapp_opened'|'manual_sent',body:string)=>{const id=randomUUID();await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,body) VALUES(${id}::uuid,${a.id}::bigint,${a.id}::bigint,'whatsapp',${a.phone},${seller.user.email},${status},${body})`.execute(db);return id;};
 // A send confirmed by hand without a WhatsApp id is linked (status duplicate) and still gets its media row.
 {
  const a=await lineAccount('linked'),text=`Te paso el folleto ${randomUUID()}`,messageId=await attempt(a,'manual_sent',text),x=`linked_${randomUUID()}`;
  const [r]=await reg([{externalId:x,direction:'out',text,media:'document',mediaInfo:{fileName:`folleto-${stamp}.pdf`}}],token,a.target);
  assert.equal(r!.status,'duplicate');assert.equal(r!.id,messageId);assert.deepEqual(r!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'});assert.equal((await one(x)).kind,'document');
 }
 // Regression: voiding an automatic registration removes its media row and discards its claimed copy, so completing the same CRM
 // message again later writes a fresh row instead of inheriting the voided one.
 {
  await db.insertInto('appSettings').values({key:'crm_userscript_auto_register',value:JSON.stringify({enabled:true})}).onConflict(oc=>oc.column('key').doUpdateSet({value:JSON.stringify({enabled:true}),updatedAt:new Date()})).execute();
  await db.updateTable('users').set({userscriptAutoRegister:true,userscriptAutoRegisterSince:new Date(Date.now()-60_000)}).where('id','=',seller.user.id).execute();
  const a=await lineAccount('void'),text=`Mirá el flyer ${randomUUID()}`,messageId=await attempt(a,'whatsapp_opened',text),first=`void_${randomUUID()}`;
  const uploadId=randomUUID();await sql`INSERT INTO crm_message_media_uploads(id,object_key,account_id,external_id,actor_email,mime,bytes,expires_at) VALUES(${uploadId}::uuid,${`message-media/${a.id}/${randomUUID()}.jpg`},${a.id}::bigint,${first},${seller.user.email},'image/jpeg',5000,now()+interval '1 hour')`.execute(db);
  const auto=await register(req('register',token,{...a.target,automatic:true,messages:[{externalId:first,direction:'out',text,sentAt:new Date().toISOString(),author:null,media:'image',mediaInfo:{dhash:imageHash,uploadId}}]}));assert.equal(auto.status,200,await auto.clone().text());
  const [r]=(await auto.json() as {results:Result[]}).results;assert.equal(r!.status,'created',r!.reason);assert.equal(r!.id,messageId);assert.ok((await one(first)).copyObjectKey);
  const registration=(await sql<{id:string;effects:{media?:{id:string;uploadId:string|null}}}>`SELECT id::text AS id,effects FROM crm_auto_registrations WHERE message_id=${messageId}::uuid`.execute(db)).rows[0]!;
  assert.equal(registration.effects.media?.uploadId,uploadId,'the effects record the media row and its copy');
  const voided=await voidRegistration(req('void',token,{id:registration.id,reason:'Era otro mensaje'}));assert.equal(voided.status,200,await voided.clone().text());
  assert.equal((await sql`SELECT 1 FROM crm_message_media WHERE message_id=${messageId}::uuid`.execute(db)).rows.length,0,'the void removes the media row');
  assert.equal((await sql<{status:string}>`SELECT status FROM crm_message_media_uploads WHERE id=${uploadId}::uuid`.execute(db)).rows[0]!.status,'discarded');
  const second=`void_again_${randomUUID()}`;const [again]=await reg([{externalId:second,direction:'out',text,media:'document',mediaInfo:{fileName:`folleto-${stamp}.pdf`}}],token,a.target);
  assert.equal(again!.id,messageId,'the same CRM message is completed again');assert.deepEqual(again!.media,{materialId:doc,title:`Folleto ${stamp}`,matchSource:'file_name'});
  const row=await one(second);assert.equal(row.kind,'document');assert.equal(row.copyObjectKey,null);assert.equal(row.dhash,null);
 }
 // Phase 2 (spec 114 T-006..T-009): «Cambiar material» (§7.5), the admin-only dHash backfill (§6.3) and `media` in the history (§7.6).
 {
  const admin=await identity('admin');
  const call=async<T>(handler:(r:Request)=>Promise<Response>,who:{cookie:string},body:unknown):Promise<{status:number;data:T&{error?:string}}>=>{const res=await handler(new Request('http://localhost/_api/x',{method:'POST',headers:{Cookie:who.cookie,'Content-Type':'application/json'},body:superjson.stringify(body)}));return {status:res.status,data:superjson.parse(await res.text())};};
  const x=`p2_${randomUUID()}`;const [created]=await reg([{externalId:x,text:'[documento: sin-match.pdf]',media:'document',mediaInfo:{fileName:`sin-match-${stamp}.pdf`}}]);assert.equal(created!.status,'created');assert.deepEqual(created!.media,{materialId:null,title:null,matchSource:null},'no automatic match');
  const current=async()=>(await sql<{id:string;revision:string}>`SELECT mm.id::text AS id,mm.updated_at::text AS revision FROM crm_message_media mm JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id WHERE i.external_id=${x}`.execute(db)).rows[0]!;
  let media=await current();
  // Permission: a seller who does not own the business cannot change it; no row is touched.
  assert.equal((await call(changeMaterial,other,{mediaId:media.id,materialId:doc,revision:media.revision})).status,403);
  assert.equal((await one(x)).materialId,null);
  // «No contactar» and archived businesses: a seller (even the owner) is refused, an admin may still change it. No row is touched by the refusals.
  for(const [label,on,off] of [['No contactar',{doNotContact:true},{doNotContact:false}],['archived',{archivedAt:new Date()},{archivedAt:null}]] as const){
   await db.updateTable('crmAccounts').set(on).where('id','=',account.id).execute();
   try{
    media=await current();
    assert.equal((await call(changeMaterial,seller,{mediaId:media.id,materialId:doc,revision:media.revision})).status,403,`${label}: seller`);assert.equal((await one(x)).materialId,null);
    const added=await call(changeMaterial,admin,{mediaId:media.id,materialId:doc,revision:media.revision});assert.equal(added.status,200,`${label}: admin ${added.data.error}`);assert.equal((await one(x)).materialId,doc);
    const fresh=await current();assert.equal((await call(changeMaterial,admin,{mediaId:fresh.id,materialId:null,revision:fresh.revision})).status,200);assert.equal((await one(x)).materialId,null);
   }finally{await db.updateTable('crmAccounts').set(off).where('id','=',account.id).execute();}
  }
  media=await current();
  // Audio never carries a material (its text is the transcript).
  const audio=(await sql<{id:string;revision:string}>`SELECT id::text AS id,updated_at::text AS revision FROM crm_message_media WHERE account_id=${accountId}::bigint AND kind='audio' LIMIT 1`.execute(db)).rows[0];
  if(audio)assert.equal((await call(changeMaterial,seller,{mediaId:audio.id,materialId:doc,revision:audio.revision})).status,400);
  // Ineligible materials are refused: internal, archived, unknown.
  for(const bad of [internal,archived,randomUUID()]){const r=await call(changeMaterial,seller,{mediaId:media.id,materialId:bad,revision:media.revision});assert.equal(r.status,400,`material ${bad}`);}
  assert.equal((await one(x)).materialId,null);
  // The owner chooses a material: manual, who, when, the current version; the audit line is written; no share is created.
  const shares=async()=>(await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_sales_material_shares WHERE material_id IN (${doc}::uuid,${img}::uuid)`.execute(db)).rows[0]!.n,sharesBefore=await shares();
  const chosen=await call<{revision:string;material:{id:string;title:string}|null}>(changeMaterial,seller,{mediaId:media.id,materialId:doc,revision:media.revision});assert.equal(chosen.status,200,chosen.data.error);
  assert.deepEqual(chosen.data.material,{id:doc,title:`Folleto ${stamp}`});
  const row=await one(x);assert.deepEqual({materialId:row.materialId,materialVersion:row.materialVersion,matchSource:row.matchSource,matchedByEmail:row.matchedByEmail},{materialId:doc,materialVersion:1,matchSource:'manual',matchedByEmail:seller.user.email});assert.ok(row.matchedAt);
  assert.equal(await shares(),sharesBefore,'associating afterwards is not a send');
  assert.match((await sql<{summary:string}>`SELECT metadata->>'summary' AS summary FROM crm_commercial_journal WHERE account_id=${accountId}::bigint AND action='message_media_material' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0]!.summary,/Material asociado al mensaje: Folleto/);
  // A stale revision is a conflict; the fresh one changes it again, and null removes the association.
  assert.equal((await call(changeMaterial,seller,{mediaId:media.id,materialId:img,revision:media.revision})).status,409);
  media=await current();
  assert.equal((await call(changeMaterial,seller,{mediaId:media.id,materialId:img,revision:media.revision})).status,200);assert.equal((await one(x)).materialId,img);
  media=await current();
  assert.equal((await call(changeMaterial,seller,{mediaId:media.id,materialId:null,revision:media.revision})).status,200);
  const removed=await one(x);assert.deepEqual({materialId:removed.materialId,matchSource:removed.matchSource,matchedByEmail:removed.matchedByEmail},{materialId:null,matchSource:null,matchedByEmail:null});
  // The history reads `media` with the material in one query (timeline), for both states.
  media=await current();await call(changeMaterial,seller,{mediaId:media.id,materialId:doc,revision:media.revision});
  const timeline=await businessTimeline(db,{family:[accountId],viewer:{email:seller.user.email,role:'user'}});
  const item=timeline.items.find(i=>i.kind==='inbound'&&i.media?.id===media.id);assert.ok(item&&item.kind==='inbound','the media message is in the timeline');
  assert.equal(item.media?.material?.title,`Folleto ${stamp}`);assert.equal(item.media?.matchSource,'manual');assert.equal(item.media?.hasCopy,false);
  // dHash backfill: admin only, invalid hash rejected, only fills a missing hash, never overwrites.
  const pendingImage=await material({title:`Sin huella ${stamp}`,fileName:`sin-huella-${stamp}.jpg`,mime:'image/jpeg',dhash:null});
  const versionOf=async(materialId:string)=>(await sql<{id:string;dhash:string|null}>`SELECT id::text,dhash FROM crm_sales_material_versions WHERE material_id=${materialId}::uuid AND version=1`.execute(db)).rows[0]!;
  const pendingVersion=await versionOf(pendingImage),hashedVersion=await versionOf(img),pdfVersion=await versionOf(doc);
  const listAs=async(who:{cookie:string})=>{const res=await dhashPending(new Request('http://localhost/_api/sales_materials/dhash_pending',{headers:{Cookie:who.cookie}}));return {status:res.status,data:superjson.parse<{items:{versionId:string;viewUrl:string}[];remaining:number;error?:string}>(await res.text())};};
  assert.equal((await listAs(seller)).status,403);
  const listed=await listAs(admin);assert.equal(listed.status,200);
  assert.ok(listed.data.items.some(i=>i.versionId===pendingVersion.id&&i.viewUrl.startsWith('http')),'a current image without a hash is listed with a signed URL');
  assert.ok(!listed.data.items.some(i=>i.versionId===hashedVersion.id||i.versionId===pdfVersion.id),'hashed images and non-images are not listed');
  assert.equal((await call(saveDhash,seller,{versionId:pendingVersion.id,dhash:'0123456789abcdef'})).status,403);
  for(const invalid of ['0123456789ABCDEF','0123','zzzzzzzzzzzzzzzz'])assert.equal((await call(saveDhash,admin,{versionId:pendingVersion.id,dhash:invalid})).status,400,invalid);
  assert.equal((await versionOf(pendingImage)).dhash,null);
  assert.deepEqual((await call(saveDhash,admin,{versionId:pendingVersion.id,dhash:'0123456789abcdef'})).data,{saved:true});assert.equal((await versionOf(pendingImage)).dhash,'0123456789abcdef');
  assert.deepEqual((await call(saveDhash,admin,{versionId:pendingVersion.id,dhash:'fedcba9876543210'})).data,{saved:false});assert.equal((await versionOf(pendingImage)).dhash,'0123456789abcdef','never overwritten');
  assert.deepEqual((await call(saveDhash,admin,{versionId:pdfVersion.id,dhash:'0123456789abcdef'})).data,{saved:false});assert.equal((await versionOf(doc)).dhash,null,'a non-image keeps no hash');
  assert.equal((await call(saveDhash,admin,{versionId:randomUUID(),dhash:'0123456789abcdef'})).status,404);
 }
 // A business merge moves the media rows with their messages (the rows' account_id drives later permission checks).
 {
  const admin=await identity('admin');for(const u of [admin.user,seller.user])await db.insertInto('userPasswords').values({userId:u.id,passwordHash:'test-only'}).onConflict(oc=>oc.doNothing()).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:`Media merge source ${stamp}`,ciudad:'Colón',assignedUserEmail:seller.user.email,status:'contacted'}).returningAll().executeTakeFirstOrThrow(),destination=await db.insertInto('crmAccounts').values({nombre:`Media merge destination ${stamp}`,ciudad:'Colón',assignedUserEmail:seller.user.email,status:'contacted'}).returningAll().executeTakeFirstOrThrow();
  const x=`merge_${randomUUID()}`;const [r]=await reg([{externalId:x,text:'[video]',media:'video'}],token,{accountId:String(source.id),chat:{title:`H${source.id}`,phone:null}});assert.equal(r!.status,'created');
  const quality=async<T>(body:unknown)=>{const res=await qualityPost(new Request('http://localhost/_api/data_quality',{method:'POST',headers:{cookie:admin.cookie},body:superjson.stringify(body)}));const data=superjson.parse<T&{error?:string}>(await res.text());assert.equal(res.status,200,data.error);return data;};
  const preview=await quality<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});
  await quality({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true});
  assert.equal((await sql<{accountId:string}>`SELECT mm.account_id::text AS "accountId" FROM crm_message_media mm JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id WHERE i.external_id=${x}`.execute(db)).rows[0]?.accountId,String(destination.id));
 }
 // Phase 4 (spec 114 T-016..T-018): image copies through the CRM (§7.3), the sweep and the signed view (§7.4). R2 is a local mock that R2_ENDPOINT points to.
 {
  const objects=new Map<string,{body:Buffer;type:string}>(),keepEndpoint=process.env.R2_ENDPOINT;
  const r2=createServer((request,response)=>{
   const url=new URL(request.url!,'http://r2.test'),[,bucket,...rest]=url.pathname.split('/'),key=rest.map(decodeURIComponent).join('/');
   const signed=url.searchParams.has('X-Amz-Signature')||String(request.headers.authorization??'').startsWith('AWS4-HMAC-SHA256');
   if(bucket!=='crm-material'||!signed){response.writeHead(403).end();return;}
   if(request.method==='PUT'){const chunks:Buffer[]=[];request.on('data',c=>chunks.push(c as Buffer));request.on('end',()=>{objects.set(key,{body:Buffer.concat(chunks),type:String(request.headers['content-type']??'')});response.writeHead(200).end();});return;}
   if(request.method==='DELETE'){objects.delete(key);response.writeHead(204).end();return;}
   const found=objects.get(key);if(!found){response.writeHead(404).end();return;}
   response.writeHead(200,{'Content-Type':found.type,'Content-Length':found.body.length}).end(found.body);
  });
  await new Promise<void>(resolve=>r2.listen(0,'127.0.0.1',resolve));
  const r2Origin=`http://127.0.0.1:${(r2.address() as AddressInfo).port}`;process.env.R2_ENDPOINT=r2Origin;
  try{
   const jpeg=(size=2048)=>{const bytes=Buffer.alloc(size,7);bytes.set([0xff,0xd8,0xff,0xe0]);return bytes;};
   const headers=(auth:string)=>({Authorization:`Bearer ${auth}`,'X-Hospeda-Userscript-Version':'2.0.0'});
   const up=async(auth:string,m:{accountId?:string;externalId?:string|null;file?:Buffer|null;type?:string}={})=>{
    const form=new FormData();form.set('accountId',m.accountId??accountId);if(m.externalId!==null)form.set('externalId',m.externalId??`up_${randomUUID()}`);
    if(m.file!==null)form.set('file',new Blob([new Uint8Array(m.file??jpeg())],{type:m.type??'image/jpeg'}),'image.jpg');
    const res=await mediaUpload(new Request('http://localhost/_api/userscript/media_upload',{method:'POST',headers:headers(auth),body:form}));
    return {status:res.status,body:await res.json() as {uploadId?:string;reason?:string;error?:string}};
   };
   const uploadRow=async(id:string)=>(await sql<{status:string;objectKey:string;bytes:number;mime:string;accountId:string;externalId:string;actorEmail:string;ttl:number}>`SELECT status,object_key AS "objectKey",bytes,mime,account_id::text AS "accountId",external_id AS "externalId",actor_email AS "actorEmail",extract(epoch FROM expires_at-created_at)::int AS ttl FROM crm_message_media_uploads WHERE id=${id}::uuid`.execute(db)).rows[0];
   const view=(who:{cookie:string}|null,id:string)=>viewMedia(new Request(`http://localhost/_api/message_media/view?id=${id}`,{headers:who?{Cookie:who.cookie}:{}}));
   const countFor=async(email:string)=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_media_uploads WHERE actor_email=${email}`.execute(db)).rows[0]!.n);
   // Upload OK: the CRM stores the JPEG in R2 under message-media/<accountId>/<uuid>.jpg and records a pending, 1-hour upload.
   const externalId=`up_ok_${randomUUID()}`,ok=await up(token,{externalId});
   assert.equal(ok.status,200,JSON.stringify(ok.body));assert.ok(ok.body.uploadId);
   const row=(await uploadRow(ok.body.uploadId!))!;
   assert.deepEqual({status:row.status,bytes:row.bytes,mime:row.mime,accountId:row.accountId,externalId:row.externalId,actor:row.actorEmail,ttl:row.ttl},{status:'pending',bytes:2048,mime:'image/jpeg',accountId,externalId,actor:seller.user.email,ttl:3600});
   assert.match(row.objectKey,new RegExp(`^message-media/${accountId}/[0-9a-f-]{36}\\.jpg$`));
   assert.equal(objects.get(row.objectKey)?.body.length,2048);assert.equal(objects.get(row.objectKey)?.type,'image/jpeg');
   // Register consumes it: the media row keeps the copy and the upload is completed.
   const [done]=await reg([{externalId,text:'[imagen]',media:'image',mediaInfo:{uploadId:ok.body.uploadId}}]);assert.equal(done!.status,'created');
   assert.deepEqual({key:(await one(externalId)).copyObjectKey,bytes:(await one(externalId)).copyBytes},{key:row.objectKey,bytes:2048});assert.equal((await uploadRow(ok.body.uploadId!))!.status,'completed');
   // Ownership: another user's upload (for their own business), an expired upload and another WhatsApp id are ignored and stay pending.
   const otherAccount=await db.insertInto('crmAccounts').values({nombre:`Media other ${stamp}`,ciudad:'Colón',assignedUserEmail:other.user.email,status:'contacted'}).returningAll().executeTakeFirstOrThrow();
   const theirs=await up(otherToken,{accountId:String(otherAccount.id),externalId:`mine_${randomUUID()}`});assert.equal(theirs.status,200);
   const wrongId=await up(token,{externalId:`wb_${randomUUID()}`}),expired=await up(token,{externalId:`ex_${randomUUID()}`});
   await sql`UPDATE crm_message_media_uploads SET expires_at=now()-interval '1 minute' WHERE id=${expired.body.uploadId!}::uuid`.execute(db);
   const ownId=`own_${randomUUID()}`;
   // `theirs` was uploaded for another business, so the seller registering the same WhatsApp id on his own business must not claim it either.
   for(const [label,id,externalForRegister] of [['another user',theirs.body.uploadId!,(await uploadRow(theirs.body.uploadId!))!.externalId],['expired',expired.body.uploadId!,(await uploadRow(expired.body.uploadId!))!.externalId],['another WhatsApp id',wrongId.body.uploadId!,ownId]] as const){
    const [r]=await reg([{externalId:externalForRegister,text:'[imagen]',media:'image',mediaInfo:{uploadId:id}}]);assert.equal(r!.status,'created',label);
    assert.equal((await one(externalForRegister)).copyObjectKey,null,`${label} upload is ignored`);assert.equal((await uploadRow(id))!.status,'pending',`${label} upload stays pending`);
   }
   const lineB=await lineAccount('upload-business'),bId=`b_${randomUUID()}`,bUp=await up(token,{accountId:accountId,externalId:bId});assert.equal(bUp.status,200);
   const [wb]=await reg([{externalId:bId,text:'[imagen]',media:'image',mediaInfo:{uploadId:bUp.body.uploadId}}],token,lineB.target);assert.equal(wb!.status,'created');assert.equal((await one(bId)).copyObjectKey,null,'an upload of another business is ignored');
   // Permission and input limits.
   // Sellers read every live business; an archived one is readable only by its owner and admins (assertAccountViewable).
   assert.equal((await up(otherToken)).status,200,'another seller can read a live business');
   await db.updateTable('crmAccounts').set({archivedAt:new Date()}).where('id','=',account.id).execute();
   try{assert.equal((await up(otherToken)).status,403,'no read access to an archived business');assert.equal((await up(token)).status,200,'the owner keeps read access');}finally{await db.updateTable('crmAccounts').set({archivedAt:null}).where('id','=',account.id).execute();}
   assert.equal((await up('hcu_not-a-token')).status,401);
   assert.equal((await up(token,{accountId:'999999999'})).status,404);
   assert.equal((await up(token,{type:'image/png'})).status,415);assert.equal((await up(token,{file:Buffer.from('<html>not an image</html>')})).status,415,'magic bytes are checked, not the declared type');
   const big=await up(token,{file:jpeg(2*1024*1024+10)});assert.deepEqual([big.status,big.body.reason],[413,'too_large']);
   assert.equal((await up(token,{file:jpeg(2*1024*1024)})).status,200,'exactly 2 MB fits');
   assert.equal((await up(token,{file:Buffer.alloc(0)})).status,400);assert.equal((await up(token,{file:null})).status,400);assert.equal((await up(token,{externalId:null})).status,400);assert.equal((await up(token,{accountId:'abc'})).status,400);
   const notMultipart=await mediaUpload(new Request('http://localhost/_api/userscript/media_upload',{method:'POST',headers:{...headers(token),'Content-Type':'application/json'},body:'{}'}));assert.equal(notMultipart.status,400);
   // R2 down: 503 and no row left behind.
   const before=await countFor(seller.user.email);
   process.env.R2_ENDPOINT='http://127.0.0.1:9';try{assert.equal((await up(token)).status,503);}finally{process.env.R2_ENDPOINT=r2Origin;}
   assert.equal(await countFor(seller.user.email),before,'a failed PUT leaves no upload row');
   // Rate limit: 120 uploads per user per hour (every status counts); the 121st is refused and records nothing; the window slides.
   {
    const limited=await identity('user'),limitedToken=await issue(limited.cookie,'Media limit'),mine=await db.insertInto('crmAccounts').values({nombre:`Media limit ${stamp}`,ciudad:'Colón',assignedUserEmail:limited.user.email,status:'contacted'}).returningAll().executeTakeFirstOrThrow();
    await sql`INSERT INTO crm_message_media_uploads(id,object_key,account_id,external_id,actor_email,mime,bytes,expires_at) SELECT gen_random_uuid(),'message-media/limit/'||gen_random_uuid()||'.jpg',${mine.id}::bigint,'limit_'||n,${limited.user.email},'image/jpeg',100,now()+interval '1 hour' FROM generate_series(1,120) n`.execute(db);
    try{
     const refused=await up(limitedToken,{accountId:String(mine.id)});assert.deepEqual([refused.status,refused.body.reason],[429,'rate_limited']);
     assert.equal(await countFor(limited.user.email),120);
     await sql`UPDATE crm_message_media_uploads SET created_at=now()-interval '2 hours' WHERE actor_email=${limited.user.email} AND external_id='limit_1'`.execute(db);
     assert.equal((await up(limitedToken,{accountId:String(mine.id)})).status,200,'the window slides');
    }finally{await sql`DELETE FROM crm_message_media_uploads WHERE actor_email=${limited.user.email}`.execute(db);}
   }
   // Sweep: expired pending and old discarded uploads are deleted from R2 and removed; fresh discarded, live pending and completed ones stay. An R2 error keeps the row.
   {
    const real=createR2Storage({config:r2Config()!});
    const seed=async(m:{status:string;expires:string;age?:string;stored?:boolean})=>{const id=randomUUID(),key=`message-media/${accountId}/sweep-${randomUUID()}.jpg`;if(m.stored!==false)objects.set(key,{body:jpeg(10),type:'image/jpeg'});await sql`INSERT INTO crm_message_media_uploads(id,object_key,account_id,external_id,actor_email,mime,bytes,status,created_at,expires_at) VALUES(${id}::uuid,${key},${accountId}::bigint,${`sweep_${id}`},${seller.user.email},'image/jpeg',10,${m.status},now()-${m.age??'0 minutes'}::interval,now()+${m.expires}::interval)`.execute(db);return {id,key};};
    const expiredPending=await seed({status:'pending',expires:'-20 minutes',age:'2 hours'}),withinGrace=await seed({status:'pending',expires:'-5 minutes',age:'2 hours'}),discardedOld=await seed({status:'discarded',expires:'-30 minutes',age:'90 minutes'}),discardedFresh=await seed({status:'discarded',expires:'30 minutes',age:'10 minutes'}),live=await seed({status:'pending',expires:'30 minutes'}),completed=await seed({status:'completed',expires:'-30 minutes',age:'2 hours'}),gone=await seed({status:'pending',expires:'-20 minutes',age:'2 hours',stored:false}),blocked=await seed({status:'pending',expires:'-20 minutes',age:'2 hours'});
    const failing={...real,remove:async(input:{key:string})=>{if(input.key===blocked.key)throw new R2Unavailable('R2 down');return real.remove(input);}};
    const first=await sweepMessageMediaUploads(db,{storage:failing,limit:5000});assert.equal(first.failed,1);assert.ok(first.removed>=3);
    for(const removed of [expiredPending,discardedOld,gone]){assert.equal(objects.has(removed.key),false);assert.equal(await uploadRow(removed.id),undefined,'the row is removed once the object is deleted');}
    for(const kept of [discardedFresh,live,completed,withinGrace]){assert.ok(objects.has(kept.key),'object kept (live, fresh discarded, completed, or inside the 15-minute grace)');assert.ok(await uploadRow(kept.id),'row kept');}
    assert.ok(objects.has(blocked.key)&&await uploadRow(blocked.id),'an R2 failure keeps the object and the row for the next sweep');
    const second=await sweepMessageMediaUploads(db,{storage:real,limit:5000});assert.ok(second.removed>=1);assert.equal(objects.has(blocked.key),false);assert.equal(await uploadRow(blocked.id),undefined);
    // A void discards the claimed copy (and deletes its media row); the sweep then deletes its object once the upload is old enough.
    const voidedKey=(await one(externalId)).copyObjectKey!;
    await sql`UPDATE crm_message_media_uploads SET status='discarded',created_at=now()-interval '2 hours' WHERE id=${ok.body.uploadId!}::uuid`.execute(db);
    // NOT EXISTS guard: a discarded upload whose key a media row still references survives the sweep, object included.
    await sweepMessageMediaUploads(db,{storage:real,limit:5000});assert.ok(objects.has(voidedKey),'a referenced copy is never deleted');assert.ok(await uploadRow(ok.body.uploadId!),'its upload row stays');
    await sql`DELETE FROM crm_message_media WHERE copy_object_key=${voidedKey}`.execute(db);
    await sweepMessageMediaUploads(db,{storage:real,limit:5000});assert.equal(objects.has(voidedKey),false,'the object of a voided copy is deleted');assert.equal(await uploadRow(ok.body.uploadId!),undefined);
   }
   // View (§7.4): a seller with read access gets a 302 to a short signed GET; no access is 403, a missing id 404, no session 401. The body never carries the key.
   {
    const viewId=`view_${randomUUID()}`,viewUp=await up(token,{externalId:viewId});const [vr]=await reg([{externalId:viewId,text:'[imagen]',media:'image',mediaInfo:{uploadId:viewUp.body.uploadId}}]);assert.equal(vr!.status,'created');
    const mediaIdOf=async(external:string)=>(await sql<{id:string}>`SELECT mm.id::text AS id FROM crm_message_media mm JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id WHERE i.external_id=${external}`.execute(db)).rows[0]!.id;
    const mediaId=await mediaIdOf(viewId),key=(await one(viewId)).copyObjectKey!;
    const admin=await identity('admin'),found=await view(seller,mediaId);
    assert.equal(found.status,302);const location=new URL(found.headers.get('Location')!);
    assert.equal(location.origin,r2Origin);assert.ok(location.searchParams.get('X-Amz-Signature'));assert.equal(location.searchParams.get('X-Amz-Expires'),'300');assert.equal(found.headers.get('Cache-Control'),'no-store');
    assert.equal(await found.text(),'','the response body is empty');
    assert.equal((await fetch(location)).status,200,'the signed URL serves the copy');
    assert.equal((await view(admin,mediaId)).status,302);
    assert.equal((await view(other,mediaId)).status,302,'any seller reads a live business');
    await db.updateTable('crmAccounts').set({archivedAt:new Date()}).where('id','=',account.id).execute();
    try{const denied=await view(other,mediaId);assert.equal(denied.status,403);assert.ok(!(await denied.text()).includes(key));assert.equal(denied.headers.get('Location'),null);assert.equal((await view(seller,mediaId)).status,302,'the owner keeps read access');}finally{await db.updateTable('crmAccounts').set({archivedAt:null}).where('id','=',account.id).execute();}
    assert.equal((await view(null,mediaId)).status,401);
    assert.equal((await view(seller,randomUUID())).status,404);assert.equal((await view(seller,'not-a-uuid')).status,400);
    const noCopy=`view_none_${randomUUID()}`;await reg([{externalId:noCopy,text:'[imagen]',media:'image'}]);
    assert.equal((await view(seller,await mediaIdOf(noCopy))).status,404,'a message without a copy is 404');
    await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',account.id).execute();
    try{assert.equal((await view(seller,mediaId)).status,404,'a deleted business is 404');assert.equal((await view(admin,mediaId)).status,404);}finally{await db.updateTable('crmAccounts').set({deletedAt:null}).where('id','=',account.id).execute();}
    assert.equal((await view(seller,mediaId)).status,302);
   }
  }finally{process.env.R2_ENDPOINT=keepEndpoint;await new Promise(resolve=>r2.close(resolve));}
 }
 console.log('PASS message media integration (spec 114 phases 1-4, image copies: upload through the CRM, sweep, signed view): rows, idempotency, share / file name / dHash / manual matches, internal and archived excluded, transcription proof, /transcribe (mock OpenAI, limit, permissions), image upload ownership, merge, manual change (permissions, eligibility, conflict, audit), media in the timeline, admin dHash backfill.');
}finally{await db.destroy();}
