import assert from 'node:assert/strict';
import {post as commercial,get as commercialGet} from '../src/endpoints/commercial';
import {get as workGet,post as work} from '../src/endpoints/work';
import {handle as leadsGet} from '../src/endpoints/leads_GET';
import {handle as bulk} from '../src/endpoints/leads_bulk_POST';
import {handle as communicate} from '../src/endpoints/business_communication_POST';
import {call,db,expectStatus,finish,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';

/**
 * Guided usability over the spec 111 model (no managements, pipeline, stages or care purposes; those sections of the old
 * suite were removed with the capability): a business created by a seller is hers and visible at once, the month calendar
 * is not truncated to a list page, the bulk review never writes and a stale review rolls back, a registered communication
 * moves the contact filters, and archiving is reversible by an admin.
 */
type Data=Record<string,unknown>&ApiError;
type Handler=(r:Request)=>Promise<Response>;
const get=(handler:Handler,user:TestUser,path:string,query:Record<string,string>={})=>call<Data>(handler,{user,path,query});
const post=(handler:Handler,user:TestUser,path:string,body:unknown)=>call<Data>(handler,{user,path,body});
const total=async(user:TestUser,query:Record<string,string>)=>Number(expectStatus(await get(leadsGet,user,'/_api/leads',{entity:'business',...query}),200,'list '+JSON.stringify(query)).total);
try{
 const seller=await makeUser({role:'user',tag:'usability-seller'}),admin=await makeUser({role:'admin',tag:'usability-admin'});
 const name=`Recorrido simple ${stamp}`;

 // «Agregar negocio»: the creator is the responsible and the business is listed before any communication or sale.
 const accountId=String(expectStatus(await post(commercial,seller,'/_api/commercial',{action:'account_save',nombre:name,rubro:'Alojamiento',ciudad:'Colón'}),200,'create').id);
 const detail=expectStatus(await get(commercialGet,seller,'/_api/commercial',{accountId}),200,'detail') as unknown as {account:{assignedUserEmail:string|null}};
 assert.equal(detail.account.assignedUserEmail,seller.email,'A new business is assigned to its creator');
 assert.equal(await total(seller,{q:name}),1,'A new business is visible before its first sale');

 // The month calendar covers every task of the month, beyond a list page (100).
 await db.insertInto('crmTasks').values(Array.from({length:120},(_,i)=>({accountId,title:`Encuentro ${i}`,typeId:'meeting',dueDate:'2027-01-15',assignedUserEmail:seller.email}))).execute();
 const calendar=expectStatus(await get(workGet,seller,'/_api/work',{view:'calendar',month:'2027-01'}),200,'calendar') as unknown as {tasks:{accountId:string|null}[];truncated?:boolean};
 assert.equal(calendar.tasks.filter(task=>task.accountId===accountId).length,120,'Calendar covers the complete month');assert.equal(calendar.truncated,false);
 const list=expectStatus(await get(workGet,seller,'/_api/work',{filter:'pending'}),200,'list') as unknown as {tasks:unknown[];total:number};
 assert(list.tasks.length<=100&&list.total>=120,'The list pages while the calendar does not');
 assert.equal(expectStatus(await post(work,seller,'/_api/work',{action:'task_save',accountId,title:'Sin clave',dueDate:'2027-01-16'}),400,'missing requestKey').error,'Falta la clave del intento.','A new task without its retry key is refused');

 // Bulk change review: the preview never writes, a stale review changes nothing, a fresh one applies.
 const city=async()=>(await db.selectFrom('crmAccounts').select('ciudad').where('id','=',accountId).executeTakeFirstOrThrow()).ciudad;
 type Preview={preview:{fingerprint:string;businesses:{id:string}[]}};
 const preview=(expectStatus(await post(bulk,seller,'/_api/leads_bulk',{ids:[accountId],changes:{ciudad:'Paraná'},preview:true}),200,'preview') as unknown as Preview).preview;
 assert.deepEqual(preview.businesses.map(b=>b.id),[accountId]);assert.equal(await city(),'Colón','Preview never changes data');
 await db.updateTable('crmAccounts').set({telefono:'+5493440000000'}).where('id','=',accountId).execute();
 expectStatus(await post(bulk,seller,'/_api/leads_bulk',{ids:[accountId],changes:{ciudad:'Paraná'},expectedFingerprint:preview.fingerprint}),409,'stale review');
 assert.equal(await city(),'Colón','A stale review rolls back every change');
 const fresh=(expectStatus(await post(bulk,seller,'/_api/leads_bulk',{ids:[accountId],changes:{ciudad:'Paraná'},preview:true}),200,'fresh preview') as unknown as Preview).preview;
 expectStatus(await post(bulk,seller,'/_api/leads_bulk',{ids:[accountId],changes:{ciudad:'Paraná'},expectedFingerprint:fresh.fingerprint}),200,'apply');
 assert.equal(await city(),'Paraná');
 expectStatus(await post(bulk,seller,'/_api/leads_bulk',{ids:[accountId],changes:{assignedUserEmail:admin.email}}),403,'seller responsible change');

 // A registered communication moves the business from «never contacted» to «contacted».
 assert.equal(await total(seller,{q:name,contactPresence:'noContact'}),1);assert.equal(await total(seller,{q:name,contactPresence:'contacted'}),0);
 expectStatus(await post(communicate,seller,'/_api/business/communication',{requestKey:randomUUID(),accountId,how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),200,'register');
 assert.equal(await total(seller,{q:name,contactPresence:'noContact'}),0,'A registered communication counts in contact filters');assert.equal(await total(seller,{q:name,contactPresence:'contacted'}),1);

 // Archiving is admin-only and reversible: the business leaves the seller list and comes back when restored.
 expectStatus(await post(commercial,seller,'/_api/commercial',{action:'account_archive',accountId,archived:true,reason:'Pausar relación de prueba'}),403,'seller archive');
 expectStatus(await post(commercial,admin,'/_api/commercial',{action:'account_archive',accountId,archived:true,reason:'Pausar relación de prueba'}),200,'archive');
 assert((await db.selectFrom('crmAccounts').select('archivedAt').where('id','=',accountId).executeTakeFirstOrThrow()).archivedAt);
 assert.equal(await total(seller,{q:name}),0,'An archived business leaves the seller list');
 expectStatus(await post(commercial,admin,'/_api/commercial',{action:'account_archive',accountId,archived:false,reason:'Retomar relación de prueba'}),200,'restore');
 assert.equal(await total(seller,{q:name}),1,'A restored business is listed again');
 console.log('Usability API (spec 111): inherited owner, complete month calendar, bulk review without writes and stale rollback, contact filters after a communication, reversible archive passed');
}finally{await finish();}
