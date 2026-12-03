import assert from 'node:assert/strict';
import superjson from 'superjson';
import {db} from '../src/helpers/db';
import {post as quality} from '../src/endpoints/dataQuality';
import {post as commercial,get as detail} from '../src/endpoints/commercial';
import {handle as listing} from '../src/endpoints/leads_GET';
import {setServerSession} from '../src/helpers/getSetServerSession';
import type {ImportReview,ImportResult} from '../src/endpoints/dataQuality.schema';
import type {CommercialDetail} from '../src/endpoints/commercial.schema';
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use disposable DB');
const stamp=Date.now();
async function identity(role:'admin'|'user'){
 const u=await db.insertInto('users').values({email:`business-${role}-${stamp}@example.com`,displayName:'Import '+role,role}).returningAll().executeTakeFirstOrThrow();
 await db.insertInto('userPasswords').values({userId:u.id,passwordHash:'test-only'}).execute();// B-7: an active responsible accepted the invitation (has a password).
 const session={id:u.email,createdAt:Date.now(),lastAccessed:Date.now()};
 await db.insertInto('sessions').values({id:session.id,userId:u.id,expiresAt:new Date(Date.now()+3600000)}).execute();
 const response=new Response();await setServerSession(response,session);
 return {u,cookie:response.headers.get('set-cookie')!.split(';')[0]};
}
const admin=await identity('admin'),user=await identity('user');
async function call<T>(endpoint:typeof quality,body:unknown,status=200,cookie=admin.cookie){
 const response=await endpoint(new Request('http://localhost/_api/test',{method:'POST',headers:{cookie},body:superjson.stringify(body)}));
 const data=superjson.parse<T&{error?:string}>(await response.text());assert.equal(response.status,status,data.error);return data;
}
async function counts(){return Promise.all((['crmAccountSales','crmContacts','crmTasks','crmActivities'] as const).map(t=>db.selectFrom(t).select(eb=>eb.fn.countAll().as('n')).executeTakeFirstOrThrow().then(r=>Number(r.n))));}
try{
 await db.insertInto('crmVerticals').values({name:'Gastronomía test '+stamp,active:true}).execute();
 const tipo='Gastronomía test '+stamp,subtipo='Restaurante test '+stamp;
 const tipoC='Alojamiento test '+stamp;await db.insertInto('crmVerticals').values({name:tipoC,active:true}).execute();
 await db.insertInto('crmSubtypes').values({name:subtipo,typeName:tipo,active:true}).execute();
 const before=await counts();
 const rows=[{nombre:'Negocio gastronómico '+stamp,ciudad:'Colón',tipo,subtipo,provincia:'Entre Ríos',direccion:'Calle pública '+stamp,whatsapp:'+54344'+String(stamp).slice(-7),discoverySource:'Sitio oficial',verificationUrls:'https://example.com/menu\nhttps://example.com/local',verifiedOn:'2026-01-01',businessNotes:'Dirección verificada; no se identificó persona.'}];
 const preview=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows,source:'Relevamiento comercial'});
 assert.equal(preview.mode,'business');assert.deepEqual(preview.rows[0].errors,[]);assert.deepEqual(await counts(),before);
 const body={action:'import_confirm',batchId:preview.batchId,decisions:[{index:0,action:'create'}],confirm:true};
 const result=await call<ImportResult>(quality,body);assert.equal(result.imported,1);assert.equal(result.details[0].entity,'business');
 const accountId=result.details[0].accountId!;
 assert.deepEqual(await counts(),before,'No sales, persons, tasks or activities may be created');
 const response=await detail(new Request('http://localhost/_api/commercial?accountId='+accountId,{headers:{cookie:admin.cookie}}));
 const saved=superjson.parse<CommercialDetail>(await response.text());
 for(const field of ['tipo','subtipo','direccion','whatsapp','discoverySource','verificationUrls','verifiedOn','businessNotes'] as const)assert.equal(saved.account[field],rows[0][field]);
 assert.equal(saved.account.status,'new');assert.equal(saved.account.assignedUserEmail,null);assert.equal(saved.contacts.length,0);
 const evidenceRows=await db.selectFrom('crmDataEvidence').select('field').where('accountId','=',accountId).where('batchId','=',preview.batchId).execute();assert(evidenceRows.some(row=>row.field==='tipo'&&tipo)&&evidenceRows.some(row=>row.field==='subtipo'&&subtipo));assert(!evidenceRows.some(row=>row.field==='verticales'));
 assert.deepEqual(await call<ImportResult>(quality,body),result);assert.deepEqual(await counts(),before);
 const retry=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows,source:'Otra fuente'});assert.equal(retry.batchId,preview.batchId);assert.equal(retry.status,'completed');
 const listResponse=await listing(new Request('http://localhost/_api/leads?entity=business&tipo='+encodeURIComponent(tipo),{headers:{cookie:admin.cookie}}));
 const list=superjson.parse<{rows:Array<{accountId:string;tipo:string;subtipo:string}>}>(await listResponse.text());
 assert(list.rows.some(r=>r.accountId===accountId&&r.tipo===tipo&&r.subtipo===subtipo));
 const duplicate=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{...rows[0],businessNotes:'Otra nota'}],source:'Duplicado'});assert(duplicate.rows[0].matches.some(m=>m.id===accountId));
 const verticalText=`${tipo}/${subtipo}; ${tipoC}`,listPreview=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{nombre:'Verticales archivo '+stamp,ciudad:'Colón',verticales:verticalText}],source:'CSV verticales'});assert.deepEqual(listPreview.rows[0].errors,[]);assert.equal(listPreview.rows[0].values.verticales,verticalText,JSON.stringify(listPreview.rows[0].values));
 const listResult=await call<ImportResult>(quality,{action:'import_confirm',batchId:listPreview.batchId,decisions:[{index:0,action:'create'}],confirm:true});assert.equal(listResult.imported,1,JSON.stringify(listResult));const listId=listResult.details[0]!.accountId!;assert(listId,JSON.stringify(listResult));
 const importedClasses=await db.selectFrom('crmAccountClassifications').select(['accountId','tipo','subtipo']).where('accountId','=',listId).orderBy('id').execute();assert.deepEqual(importedClasses.map(({tipo,subtipo})=>({tipo,subtipo})),[{tipo,subtipo},{tipo:tipoC,subtipo:null}],`account ${listId}: ${JSON.stringify(importedClasses)}`);
 const append=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{nombre:'Verticales archivo '+stamp,ciudad:'Colón',verticales:tipoC}],source:'CSV append'}),target=append.rows[0]!.matches.find(match=>match.id===listId)!;
 await call<ImportResult>(quality,{action:'import_confirm',batchId:append.batchId,decisions:[{index:0,action:'update',targetId:listId,revision:target.revision,acknowledge:true}],confirm:true});
 assert.equal(await db.selectFrom('crmAccountClassifications').select('id').where('accountId','=',listId).execute().then(saved=>saved.length),2,'Import update appends without removing current pairs');
 const extraTypes=Array.from({length:4},(_,i)=>`Append existing ${i} ${stamp}`);await db.insertInto('crmVerticals').values(extraTypes.map(name=>({name,active:true}))).execute();
 await db.insertInto('crmAccountClassifications').values(extraTypes.map(tipo=>({accountId:listId,tipo,subtipo:null,createdBy:admin.u.email}))).execute();
 const sixTypes=[tipo,tipoC,...extraTypes],repeatSix=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{nombre:'Verticales archivo '+stamp,ciudad:'Colón',verticales:sixTypes.join(';')}],source:'CSV existing six'}),sixMatch=repeatSix.rows[0]!.matches.find(match=>match.id===listId)!;
 await call<ImportResult>(quality,{action:'import_confirm',batchId:repeatSix.batchId,decisions:[{index:0,action:'update',targetId:listId,revision:sixMatch.revision,acknowledge:true}],confirm:true});assert.equal(await db.selectFrom('crmAccountClassifications').select('id').where('accountId','=',listId).execute().then(saved=>saved.length),6,'Importing existing pairs on a six-pair business stays within the normalized limit');
 const invalidPair=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{nombre:'Vertical inválida '+stamp,verticales:`${tipo}/No existe`}],source:'CSV invalid vertical'});assert(invalidPair.rows[0]!.errors.some(error=>error.includes('Subtipo no disponible')));
 const invalid=await call<ImportReview>(quality,{action:'import_preview',mode:'business',rows:[{nombre:'No válido '+stamp,tipo,subtipo:'inventado'},{nombre:'Sin ventas '+stamp,estado:'Cargado',notas:'Nota de venta'}],source:'Validación'});
 assert(invalid.rows.every(r=>r.errors.length),JSON.stringify(invalid.rows));
 const beforeInvalidConfirm=await db.selectFrom('crmAccounts').select(eb=>eb.fn.countAll().as('n')).executeTakeFirstOrThrow();
 await call(quality,{action:'import_confirm',batchId:invalid.batchId,decisions:[{index:0,action:'create'},{index:1,action:'skip'}],confirm:true},400);
 assert.equal((await db.selectFrom('crmAccounts').select(eb=>eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n,beforeInvalidConfirm.n,'Rejected import leaves account rows unchanged');
 await call(quality,{action:'import_preview',mode:'business',rows:[{nombre:'Responsable',asignadoA:admin.u.email}],source:'Permiso'},403,user.cookie);
 // Spec 111: no managements; editing an imported business keeps its classification (opportunity classifications no longer exist).
 await call<{id:string}>(commercial,{action:'account_save',id:accountId,nombre:saved.account.nombre,ciudad:'Colón',businessNotes:'Actualizada'});
 assert.deepEqual(await db.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',accountId).execute(),[{tipo,subtipo}],'An unrelated edit keeps the imported classification');
 const manual=await call<{id:string}>(commercial,{action:'account_save',nombre:'Manual '+stamp,ciudad:'Colón',classifications:[{tipo,subtipo}],assignedUserEmail:null});
 assert(await db.selectFrom('crmAccounts').select('id').where('id','=',manual.id).executeTakeFirst());
 await call(commercial,{action:'account_save',nombre:'Subtipo inventado',classifications:[{tipo,subtipo:'inventado'}]},400);
 console.log('Business import: persisted classification/provenance, no phantom entities, replay, duplicate preview, filters and validation passed');
}finally{await db.destroy();}
