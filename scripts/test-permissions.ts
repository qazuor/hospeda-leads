import assert from 'node:assert/strict';
import {get as commercialGet,post as commercialPost} from '../src/endpoints/commercial';
import {handle as list} from '../src/endpoints/leads_GET';
import {handle as similar} from '../src/endpoints/business_duplicate_check';
import {handle as communicate} from '../src/endpoints/business_communication_POST';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import {handle as decide} from '../src/endpoints/business_sale_POST';
import {handle as verification} from '../src/endpoints/business_verification_POST';
import {handle as notes} from '../src/endpoints/business_notes_POST';
import {handle as timeline} from '../src/endpoints/business_timeline_GET';
import {handle as myBusinesses} from '../src/endpoints/my_businesses_GET';
import {handle as home} from '../src/endpoints/home_GET';
import {get as requestsGet,post as requestsPost} from '../src/endpoints/business_requests';
import {get as reviewGet,post as reviewPost} from '../src/endpoints/admin_review';
import {get as noticesGet,post as noticesPost} from '../src/endpoints/notices';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type TestUser} from './spec111TestKit';

/**
 * Spec 111 permission matrix (§Permisos) over the Phase 2a API: no session → 401; a seller only reads and writes her own businesses;
 * No contactar and archived businesses are read-only for sellers; admin-only actions answer 403 to sellers.
 */
type Handler=(request:Request)=>Promise<Response>;
const anonymous:TestUser={id:0,email:'',cookie:'',displayName:'',role:'user'};
const status=async(handler:Handler,user:TestUser,{query,body}:{query?:Record<string,string>;body?:unknown}={})=>(await call(handler,{user,query,body})).status;
try{
 const seller=await makeUser({role:'user',tag:'pm-seller'}),other=await makeUser({role:'user',tag:'pm-other'}),admin=await makeUser({role:'admin',tag:'pm-admin'});
 const own=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 const foreign=await makeAccount({assignedUserEmail:other.email,status:'contacted'});
 const dnc=await makeAccount({assignedUserEmail:seller.email,doNotContact:true});
 const archived=await makeAccount({assignedUserEmail:seller.email,archived:true});

 // No session: every route answers 401.
 const reads:[Handler,Record<string,string>][]=[[commercialGet,{accountId:own}],[list,{}],[similar,{q:'abc'}],[timeline,{accountId:own}],[myBusinesses,{}],[home,{}],[requestsGet,{}],[reviewGet,{}],[noticesGet,{}]];
 for(const [handler,query] of reads)assert.equal(await status(handler,anonymous,{query}),401,`anonymous ${handler.name}`);
 const writes:[Handler,unknown][]=[[commercialPost,{action:'refer',accountId:own,referred:true}],[communicate,{accountId:own,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}],
  [changeStatus,{accountId:own,status:'interested',expectedStatus:'contacted'}],[decide,{action:'confirm',saleId:'1'}],[verification,{action:'verify',accountId:own}],[notes,{accountId:own,body:'x',requestKey:randomUUID()}],
  [requestsPost,{action:'create',accountId:foreign,kind:'transfer',requestKey:randomUUID()}],[reviewPost,{action:'confirm_sale',saleId:'1'}],[noticesPost,{action:'read_all'}]];
 for(const [handler,body] of writes)assert.equal(await status(handler,anonymous,{body}),401,`anonymous write ${handler.name}`);

 // Another seller's business (owner decision 2026-12-19): a live one is readable (read only), every write is 403, and it can be requested.
 assert.equal(await status(commercialGet,seller,{query:{accountId:foreign}}),200);
 assert.equal(await status(timeline,seller,{query:{accountId:foreign}}),200);
 for(const body of [{accountId:foreign,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}])assert.equal(await status(communicate,seller,{body}),403);
 assert.equal(await status(changeStatus,seller,{body:{accountId:foreign,status:'interested',expectedStatus:'contacted'}}),403);
 assert.equal(await status(verification,seller,{body:{action:'verify',accountId:foreign}}),403);
 assert.equal(await status(notes,seller,{body:{accountId:foreign,body:'x',requestKey:randomUUID()}}),403);
 assert.equal(await status(commercialPost,seller,{body:{action:'contact_save',accountId:foreign,name:'X'}}),403);
 assert.equal(await status(commercialPost,seller,{body:{action:'dnc_record',accountId:foreign,reason:'No llamar'}}),403);
 assert.equal(await status(requestsPost,seller,{body:{action:'create',accountId:foreign,kind:'transfer',requestKey:randomUUID()}}),200);
 const sellerList=expectStatus(await call<{rows:{id:string;canModify:boolean}[]}>(list,{user:seller,query:{idExact:foreign}}),200,'list');
 assert.deepEqual(sellerList.rows.map(r=>[r.id,r.canModify]),[[foreign,false]],'the advanced list shows another seller\'s live business, read only');
 const sellerMine=expectStatus(await call<{rows:{id:string;canModify:boolean}[]}>(myBusinesses,{user:seller,query:{}}),200,'mine');
 assert.ok(!sellerMine.rows.some(r=>r.id===foreign),'«Mis negocios» without «Responsable» stays her own');
 const sellerAll=expectStatus(await call<{rows:{id:string;canModify:boolean}[]}>(myBusinesses,{user:seller,query:{responsible:'all',q:foreign}}),200,'all');
 assert.deepEqual(sellerAll.rows.map(r=>[r.id,r.canModify]),[[foreign,false]],'«Todos» lists another seller\'s business, read only');
 const sellerOther=expectStatus(await call<{rows:{id:string;canModify:boolean}[]}>(myBusinesses,{user:seller,query:{responsible:other.email,q:foreign}}),200,'other responsible');
 assert.deepEqual(sellerOther.rows.map(r=>[r.id,r.canModify]),[[foreign,false]],'filtering by another responsible lists it read only');

 // No contactar and archived: readable, every write 403 for the seller.
 for(const accountId of [dnc,archived]){
  assert.equal(await status(commercialGet,seller,{query:{accountId}}),200);
  assert.equal(await status(communicate,seller,{body:{accountId,requestKey:randomUUID(),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}}),403);
  assert.equal(await status(commercialPost,seller,{body:{action:'contact_save',accountId,name:'X'}}),403);
 }
 // Owner decision N15: a note is not a contact. The owner adds (and deletes her own) notes on No contactar; archived stays closed,
 // and every contact path of the No contactar business stays blocked (above).
 const dncNote=expectStatus(await call<{id:string;createdAt:Date}>(notes,{user:seller,path:'/_api/business/notes',body:{accountId:dnc,body:'Pidió que no lo llamen, dejo constancia',requestKey:randomUUID()}}),200,'note on No contactar');
 assert.ok(dncNote.id);
 const dncDetail=expectStatus(await call<{canModify:boolean;canAddNote:boolean}>(commercialGet,{user:seller,query:{accountId:dnc}}),200,'dnc detail');
 assert.deepEqual([dncDetail.canModify,dncDetail.canAddNote],[false,true],'the record keeps «Agregar nota» open and the rest locked');
 assert.equal(await status(notes,seller,{body:{action:'delete',noteId:dncNote.id}}),200);
 assert.equal(await status(notes,seller,{body:{accountId:archived,body:'x',requestKey:randomUUID()}}),403);
 const dncOfOther=await makeAccount({assignedUserEmail:other.email,doNotContact:true});
 assert.equal(await status(notes,seller,{body:{accountId:dncOfOther,body:'x',requestKey:randomUUID()}}),403,'No contactar does not open notes on someone else\'s business');

 // Admin-only.
 assert.equal(await status(reviewGet,seller),403);
 assert.equal(await status(reviewPost,seller,{body:{action:'report_dismiss',reportId:'1'}}),403);
 assert.equal(await status(decide,seller,{body:{action:'confirm',saleId:'1'}}),403);
 assert.equal(await status(commercialPost,seller,{body:{action:'account_archive',accountId:own,archived:true,reason:'Cerró'}}),403);
 assert.equal(await status(commercialPost,seller,{body:{action:'account_trash',accountIds:[own],deleted:true,reason:'Duplicado'}}),403);
 assert.equal(await status(commercialPost,seller,{body:{action:'account_link',accountIds:[own,dnc]}}),403);
 assert.equal(await status(list,seller,{query:{exportAll:'true'}}),403);
 assert.equal(await status(list,seller,{query:{filterGroups:JSON.stringify([{rules:[{field:'deletedAt',operator:'is_true'}]}])}}),403);
 // The admin reads and writes any business, including No contactar (read-only data stays guarded by the DNC permission rules).
 assert.equal(await status(commercialGet,admin,{query:{accountId:foreign}}),200);
 assert.equal(await status(timeline,admin,{query:{accountId:foreign}}),200);
 assert.equal(await status(notes,admin,{body:{accountId:foreign,body:'Nota de admin',requestKey:randomUUID()}}),200);
 assert.equal(await status(reviewGet,admin),200);
 console.log('spec 111 permission matrix passed');
}finally{await finish();}
