import assert from 'node:assert/strict';
import {handle as similar} from '../src/endpoints/business_duplicate_check';
import {DNC_DUPLICATE_MESSAGE,type OutputType} from '../src/endpoints/business_duplicate_check.schema';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-207: GET /_api/business/similar (§Algoritmo de parecido para duplicados). */
const search=(user:TestUser,q:string,city?:string)=>call<OutputType&ApiError>(similar,{user,path:'/_api/business/similar',query:{q,...(city?{city}:{})}});
try{
 const seller=await makeUser({role:'user',tag:'sim-seller'}),other=await makeUser({role:'user',tag:'sim-other',displayName:'Otra Vendedora'}),admin=await makeUser({role:'admin',tag:'sim-admin'});
 const word=`Zq${stamp.replace(/[0-9]/g,d=>'abcdefghij'[Number(d)]!)}`;
 const mine=await makeAccount({nombre:`Hostería ${word} del Río`,assignedUserEmail:seller.email,ciudad:'Colón',telefono:'03447-421180'});
 const theirs=await makeAccount({nombre:`Hostería ${word} del Sol`,assignedUserEmail:other.email,ciudad:'Colón'});
 const orphan=await makeAccount({nombre:`Cabañas ${word} Ñandú`,ciudad:'Concordia'});
 const archived=await makeAccount({nombre:`Camping ${word} Viejo`,assignedUserEmail:other.email,archived:true});
 const trashed=await makeAccount({nombre:`Hostería ${word} del Río`});
 await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',trashed).execute();
 await db.updateTable('crmAccounts').set({perfilInstagram:`https://www.instagram.com/${word.toLowerCase()}.cabanas/`}).where('id','=',orphan).execute();

 // Name: accents and case do not matter; the trash never appears; relation per viewer; ≥85 + same city blocks.
 const byName=expectStatus(await search(seller,`Hosteria ${word} del Rio`,'colón'),200,'name');
 const ids=byName.candidates.map(c=>c.id);
 assert.ok(ids.includes(mine)&&!ids.includes(trashed),'live matches only');
 const exact=byName.candidates.find(c=>c.id===mine)!;
 assert.equal(exact.relation,'mine');assert.equal(exact.reason,'name');assert.ok(exact.score>=85,`score ${exact.score}`);assert.equal(exact.code,`H${mine}`);
 assert.equal(exact.ownerName,undefined,'sellers never see the owner name');
 assert.equal(byName.blocked,true);assert.match(byName.blockReason??'',/Ya es tuyo/);
 const sol=byName.candidates.find(c=>c.id===theirs);
 if(sol){assert.equal(sol.relation,'other');assert.ok(sol.score<85,'del Sol is not almost equal');}
 assert.equal(expectStatus(await search(seller,`Hosteria ${word} del Rio`,'Paraná'),200,'other city').blocked,false,'another city does not block by name');
 const adminView=expectStatus(await search(admin,`Hosteria ${word} del Sol`),200,'admin');
 assert.equal(adminView.candidates.find(c=>c.id===theirs)?.ownerName,'Otra Vendedora');

 // Phone in another format: same line, score 100, blocks without a city.
 const byPhone=expectStatus(await search(other,'+54 9 3447 42-1180'),200,'phone');
 const phoneHit=byPhone.candidates.find(c=>c.id===mine);
 assert.equal(phoneHit?.reason,'phone');assert.equal(phoneHit?.score,100);assert.equal(phoneHit?.relation,'other');
 assert.equal(byPhone.blocked,true);assert.match(byPhone.blockReason??'',/mismo teléfono/);

 // Instagram profile; unassigned and archived relations.
 const byInstagram=expectStatus(await search(seller,`@${word.toLowerCase()}.cabanas`),200,'instagram');
 assert.deepEqual(byInstagram.candidates.map(c=>[c.id,c.reason,c.relation]),[[orphan,'instagram','unassigned']]);
 assert.equal(byInstagram.blocked,true);
 assert.equal(expectStatus(await search(seller,`Camping ${word} Viejo`),200,'archived').candidates.find(c=>c.id===archived)?.relation,'archived');

 // No contactar with the same phone: the block message is the DNC one.
 const dncPhone='3447 555 019';
 await makeAccount({nombre:`Kiosco ${word}`,telefono:dncPhone,doNotContact:true});
 const dnc=expectStatus(await search(seller,dncPhone),200,'dnc');
 assert.equal(dnc.blocked,true);assert.equal(dnc.blockReason,DNC_DUPLICATE_MESSAGE);assert.equal(dnc.candidates[0]?.doNotContact,true);

 // Validation: 3–120 characters.
 expectStatus(await search(seller,'ab'),400,'too short');
 expectStatus(await search(seller,'x'.repeat(121)),400,'too long');
 console.log('business similar tests passed');
}finally{await finish();}
