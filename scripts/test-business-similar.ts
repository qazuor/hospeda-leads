import assert from 'node:assert/strict';
import {handle as similar} from '../src/endpoints/business_duplicate_check';
import {DNC_DUPLICATE_MESSAGE,type OutputType} from '../src/endpoints/business_duplicate_check.schema';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError,type TestUser} from './spec111TestKit';
import {NAME_BLOCK_SCORE,nameSimilarityScore,normalizeDuplicateName,trigramSimilarity} from '../src/helpers/businessDuplicateMatch';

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

 // Name: accents and case do not matter; the trash never appears; relation per viewer; «casi igual» word by word + same city blocks.
 const byName=expectStatus(await search(seller,`Hosteria ${word} del Rio`,'colón'),200,'name');
 const ids=byName.candidates.map(c=>c.id);
 assert.ok(ids.includes(mine)&&!ids.includes(trashed),'live matches only');
 const exact=byName.candidates.find(c=>c.id===mine)!;
 assert.equal(exact.relation,'mine');assert.equal(exact.reason,'name');assert.equal(exact.nameMatch,true);assert.equal(exact.code,`H${mine}`);
 assert.equal(exact.ownerName,undefined,'sellers never see the owner name');
 assert.equal(byName.blocked,true);assert.match(byName.blockReason??'',/Ya es tuyo/);
 // Owner decision «opción 4»: a name+city match with her own business keeps today's block (no «Crear igual»).
 assert.equal(byName.confirmable,false);
 const sol=byName.candidates.find(c=>c.id===theirs);
 if(sol){assert.equal(sol.relation,'other');assert.equal(sol.nameMatch,false,'del Sol is not almost equal');}
 assert.equal(expectStatus(await search(seller,`Hosteria ${word} del Rio`,'Paraná'),200,'other city').blocked,false,'another city does not block by name');
 const adminView=expectStatus(await search(admin,`Hosteria ${word} del Sol`),200,'admin');
 assert.equal(adminView.candidates.find(c=>c.id===theirs)?.ownerName,'Otra Vendedora');

 // Owner decision 2026-12-02: the brief's examples against «Cabañas del Río», word by word, through the API (same city blocks).
 const rio=await makeAccount({nombre:`Cabañas del Río ${word}`,assignedUserEmail:other.email,ciudad:'Federación'});
 for(const typed of [`cabanios del rio ${word}`,`Cabañas Rio ${word}`,`Rio Cabañas ${word}`,`Cab. del Río ${word}`,`cabanas del rio ${word}`]){
  const result=expectStatus(await search(seller,typed,'Federacion'),200,typed);
  const hit=result.candidates.find(c=>c.id===rio);
  assert.equal(hit?.nameMatch,true,`${typed} is casi igual`);assert.equal(hit?.score,nameSimilarityScore({a:`Cabañas del Río ${word}`,b:typed}),'the list shows the name score');assert.equal(result.blocked,true,`${typed} blocks`);
  assert.equal(result.blockReason,`No podés crearlo: “Cabañas del Río ${word}” (H${rio}, Federación) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.`);
  assert.equal(result.requestable,true);assert.ok(!JSON.stringify(result).includes('Otra Vendedora'),'the seller never sees the other seller');
  assert.equal(expectStatus(await search(seller,typed,'Colón'),200,`${typed} elsewhere`).blocked,false,'another city only warns');
 }
 for(const typed of [`Cabañas del Sol ${word}`,`Hotel del Río ${word}`,`Cabañas Los Aromos ${word}`]){
  const result=expectStatus(await search(seller,typed,'Federación'),200,typed);
  const hit=result.candidates.find(c=>c.id===rio);
  assert.ok(hit,`${typed} is still listed as similar`);assert.equal(hit.nameMatch,false);assert.equal(result.blocked,false,`${typed} only warns`);
 }

 // Review fix: the word prefilter needs one shared prefix, not all of them. «Cab. Río» covers the shorter side of «Complejo Turístico
 // Cabanios Rio» but shares no «com»/«tur» prefix and is below the trigram threshold, so only the OR prefilter finds it.
 const town=`Pueblo ${word}`,typedLong='Complejo Turístico Cabanios Rio';
 const short=await makeAccount({nombre:'Cab. Río',assignedUserEmail:other.email,ciudad:town});
 assert.ok(trigramSimilarity({a:normalizeDuplicateName({value:'Cab. Río'}),b:normalizeDuplicateName({value:typedLong})})<0.3,'not found by trigrams');
 const longSearch=expectStatus(await search(seller,typedLong,town),200,'word prefilter');
 const longHit=longSearch.candidates.find(c=>c.id===short);
 assert.ok(longHit&&longHit.score>0,'found by one shared prefix');
 assert.equal(longSearch.blocked,longHit.score>=NAME_BLOCK_SCORE,'blocks exactly from NAME_BLOCK_SCORE');
 if(longSearch.blocked)assert.match(longSearch.blockReason??'',new RegExp(`H${short}`));

 // Phone in another format: same line, score 100, blocks without a city.
 const byPhone=expectStatus(await search(other,'+54 9 3447 42-1180'),200,'phone');
 const phoneHit=byPhone.candidates.find(c=>c.id===mine);
 assert.equal(phoneHit?.reason,'phone');assert.equal(phoneHit?.score,100);assert.equal(phoneHit?.relation,'other');
 assert.equal(byPhone.blocked,true);assert.match(byPhone.blockReason??'',/mismo teléfono/);assert.equal(byPhone.confirmable,false,'another seller\'s business is never confirmable');
 // Owner decision «opción 4»: the same phone only on her own active business → «Este dato ya está en tu negocio…», confirmable; never for an admin.
 const ownLine='3447 71'+String(Date.now()).slice(-4);
 const ownOnly=await makeAccount({nombre:`Propia ${word}`,assignedUserEmail:seller.email,ciudad:'Colón',telefono:ownLine});
 const ownPhone=expectStatus(await search(seller,ownLine),200,'own phone');
 assert.deepEqual(ownPhone.candidates.map(c=>[c.id,c.relation]),[[ownOnly,'mine']]);
 assert.equal(ownPhone.blocked,true);assert.equal(ownPhone.confirmable,true);
 assert.equal(ownPhone.blockReason,`Este dato ya está en tu negocio H${ownOnly} · Propia ${word}. ¿Es otro negocio tuyo?`);
 assert.equal(expectStatus(await search(other,ownLine),200,'own phone, other seller').confirmable,false);
 const adminPhone=expectStatus(await search(admin,ownLine),200,'admin phone');
 assert.equal(adminPhone.confirmable,false);assert.match(adminPhone.blockReason??'',/mismo teléfono/);

 // Instagram profile; unassigned and archived relations.
 const byInstagram=expectStatus(await search(seller,`@${word.toLowerCase()}.cabanas`),200,'instagram');
 assert.deepEqual(byInstagram.candidates.map(c=>[c.id,c.reason,c.relation]),[[orphan,'instagram','unassigned']]);
 assert.equal(byInstagram.blocked,true);assert.equal(byInstagram.confirmable,false,'unassigned is never confirmable');
 // Owner decision N1 (review): step 1 now sends the chosen city; phone and Instagram still block when it is a DIFFERENT city.
 const phoneElsewhere=expectStatus(await search(other,'+54 9 3447 42-1180','Paraná'),200,'phone, other city');
 assert.equal(phoneElsewhere.candidates.find(c=>c.id===mine)?.reason,'phone');assert.equal(phoneElsewhere.blocked,true,'a phone match blocks in any city');
 const instagramElsewhere=expectStatus(await search(seller,`@${word.toLowerCase()}.cabanas`,'Colón'),200,'instagram, other city');
 assert.equal(instagramElsewhere.candidates.find(c=>c.id===orphan)?.reason,'instagram');assert.equal(instagramElsewhere.blocked,true,'an Instagram match blocks in any city');
 assert.equal(expectStatus(await search(seller,`Camping ${word} Viejo`),200,'archived').candidates.find(c=>c.id===archived)?.relation,'archived');

 // WhatsApp and email (new) block in any city and say what matched.
 const linePhone='3447 600 '+String(Date.now()).slice(-3),mail=`reservas.${word.toLowerCase()}@example.com`;
 const lines=await makeAccount({nombre:`Posada ${word} Lineas`,ciudad:'Colón'});
 await db.updateTable('crmAccounts').set({whatsapp:linePhone,email:mail.toUpperCase()}).where('id','=',lines).execute();
 const byWhatsapp=expectStatus(await search(seller,linePhone),200,'whatsapp');
 assert.equal(byWhatsapp.candidates.find(c=>c.id===lines)?.reason,'whatsapp');assert.equal(byWhatsapp.blocked,true);assert.match(byWhatsapp.blockReason??'',/tiene el mismo WhatsApp/);
 const byEmail=expectStatus(await search(seller,` ${mail} `),200,'email');
 assert.deepEqual(byEmail.candidates.map(c=>[c.id,c.reason]),[[lines,'email']]);assert.equal(byEmail.blocked,true);assert.match(byEmail.blockReason??'',/tiene el mismo email/);

 // No contactar with the same phone: the block message is the DNC one.
 const dncPhone='3447 555 019';
 await makeAccount({nombre:`Kiosco ${word}`,telefono:dncPhone,doNotContact:true});
 const dnc=expectStatus(await search(seller,dncPhone),200,'dnc');
 assert.equal(dnc.blocked,true);assert.equal(dnc.blockReason,DNC_DUPLICATE_MESSAGE);assert.equal(dnc.candidates[0]?.doNotContact,true);assert.equal(dnc.requestable,false);assert.equal(dnc.confirmable,false);

 // Validation: 3–120 characters.
 expectStatus(await search(seller,'ab'),400,'too short');
 expectStatus(await search(seller,'x'.repeat(121)),400,'too long');
 console.log('business similar tests passed');
}finally{await finish();}
