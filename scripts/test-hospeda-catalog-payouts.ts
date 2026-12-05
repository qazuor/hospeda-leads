import assert from 'node:assert/strict';
import {createServer,type IncomingHttpHeaders} from 'node:http';
import type {AddressInfo} from 'node:net';
import {sql} from 'kysely';
import {handle as catalogGET} from '../src/endpoints/earnings_catalog';
import type {EarningsCatalog} from '../src/endpoints/earnings_catalog.schema';
import {listGET as payoutsGET,createPOST as payoutsPOST,voidPOST as payoutVoidPOST} from '../src/endpoints/admin_payouts';
import type {AdminPayoutsOutput,SellerPayout} from '../src/endpoints/admin_payouts.schema';
import {handle as mineGET} from '../src/endpoints/earnings_mine';
import type {MineOutput} from '../src/endpoints/earnings_mine.schema';
import {fetchHospedaCatalog} from '../src/helpers/hospedaCatalog';
import {kickHospedaProcessor,storeHospedaEvent} from '../src/helpers/hospedaProcessor';
import {hospedaEnvelopeSchema} from '../src/helpers/hospedaContract';
import {addMonths,argentinaMonth} from '../src/helpers/earningsReal';
import {localDay} from '../src/helpers/workDates';
import {call,db,expectStatus,finish,makeUser,stamp,type ApiError} from './spec111TestKit';
import {envelope,productionCatalog} from './lib/hospedaFixtures';

/**
 * Spec 113 phase 2b: the plans and prices catalog (stored version, fallback, the fetcher against a local stub of Hospeda's API with ETag
 * / 304, failures that keep the last valid version, `catalog.changed` → one refetch) and seller payouts (record, list, void, permissions,
 * notice, balance that leaves out future-month ledger rows and voided payouts). No external network: the stub listens on 127.0.0.1.
 */

// --- Local stub of GET /api/v1/integrations/catalog ---
type StubMode='ok'|'invalid'|'error'|'always304';
const KEY=`test-integration-key-${stamp}`;
const stub={mode:'ok' as StubMode,version:1,basic:18000,delayMs:0,requests:[] as IncomingHttpHeaders[]};
/** Production-shaped catalog (hospeda2 0144): per-vertical slugs, vertical in the names; version 2+ adds a 4th accommodation plan. */
const catalogBody=({basic,extra=false}:{basic:number;extra?:boolean})=>{
 const body=productionCatalog({prices:{accommodation:[basic,35000,65000],venue:[30000,65000,80000],experience:[15000,35000,50000]},
  addons:[{addonId:'a1',slug:'destacado',name:'Destacado',chargeKind:'PERIODICO',cycle:'monthly',priceMinor:1000000,currency:'ARS',compatibleVerticals:['accommodation']}]});
 if(extra)body.verticals[0]!.plans.push({planId:'plan-owner-plus',planSlug:'owner-plus',planName:'Plus',planVersionId:'pv-owner-plus',rank:40,
  options:[{billingOptionId:'bo-plus',billingCycle:'monthly',cycleMonths:1,amountMinor:9000000,currency:'ARS'}]});
 return body;
};
const server=createServer((request,response)=>{
 if(request.method!=='GET'||request.url!=='/api/v1/integrations/catalog'){response.writeHead(404).end();return;}
 stub.requests.push(request.headers);
 const answer=()=>{
  if(request.headers['x-hospeda-integration-key']!==KEY){response.writeHead(401).end();return;}
  if(stub.mode==='error'){response.writeHead(500).end('boom');return;}
  const etag=`"v${stub.version}"`;
  if(stub.mode==='always304'||request.headers['if-none-match']===etag){response.writeHead(304,{ETag:etag}).end();return;}
  const body=stub.mode==='invalid'?{generatedAt:'ayer',verticals:'no'}:catalogBody({basic:stub.basic,extra:stub.version>1});
  response.writeHead(200,{'Content-Type':'application/json',ETag:etag}).end(JSON.stringify(body));
 };
 if(stub.delayMs)setTimeout(answer,stub.delayMs);else answer();
});
await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
process.env.HOSPEDA_API_URL=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.HOSPEDA_INTEGRATION_KEY=KEY;
process.env.HOSPEDA_INTEGRATION_ENABLED='1';

const storedCatalog=()=>db.selectFrom('hospedaCatalog').select(['etag','fetchedAt','updatedAt',sql<string>`catalog::text`.as('raw')]).where('id','=',true).executeTakeFirst();
const lodgingBasic=(catalog:EarningsCatalog)=>catalog.verticals.find(v=>v.vertical==='lodging')?.plans[0]?.monthlyPrice;

try{
 const admin=await makeUser({role:'admin',tag:'cp-admin'}),otherAdmin=await makeUser({role:'admin',tag:'cp-admin2'});
 const ana=await makeUser({role:'user',tag:'cp-ana'}),bea=await makeUser({role:'user',tag:'cp-bea'}),gone=await makeUser({role:'user',tag:'cp-gone'});
 const getCatalog=async()=>expectStatus(await call<EarningsCatalog&ApiError>(catalogGET,{user:ana,path:'/_api/earnings/catalog'}),200,'catalog');

 // --- A. No valid catalog ever stored → reference prices ---
 await sql`DELETE FROM hospeda_catalog`.execute(db);
 const fallback=await getCatalog();
 assert.equal(fallback.source,'fallback');assert.equal(fallback.fetchedAt,null);
 assert.deepEqual(fallback.verticals.map(v=>v.vertical),['lodging','experiences','dining']);
 assert.equal(lodgingBasic(fallback),18000);

 // --- B. A stored catalog (inserted directly) is what everyone sees; a stored version that no longer validates falls back ---
 const old=new Date(Date.now()-30*60*60*1000);
 await sql`INSERT INTO hospeda_catalog(id,catalog,etag,fetched_at) VALUES(true,${JSON.stringify(catalogBody({basic:21000,extra:true}))}::text::jsonb,'"manual"',${old})`.execute(db);
 const stored=await getCatalog();
 assert.equal(stored.source,'hospeda');assert.equal(new Date(stored.fetchedAt!).getTime(),old.getTime());
 assert.deepEqual(stored.verticals.map(v=>v.vertical),['lodging','experiences','dining'],'partner and tourist are never shown; verticals keep simulator order');
 assert.deepEqual(stored.verticals[0]!.plans.map(p=>[p.slug,p.name,p.monthlyPrice]),[['owner-basico','Basic',21000],['owner-pro','Professional',35000],['owner-premium','Premium',65000],['owner-plus','Plus',90000]]);
 assert.deepEqual(stored.verticals[2]!.plans.map(p=>p.name),['Básico','Profesional','Premium'],'the vertical is stripped from «Comer y salir Básico»');
 assert.deepEqual(stored.addons.map(a=>[a.slug,a.price,a.recurring]),[['destacado',10000,true]]);
 await sql`UPDATE hospeda_catalog SET catalog='{"verticals":"broken"}'::jsonb`.execute(db);
 assert.equal((await getCatalog()).source,'fallback','an invalid stored version is never shown');

 // --- C. Fetcher against the stub: 200 stores, 304 only touches fetched_at, failures keep the last valid version ---
 await sql`DELETE FROM hospeda_catalog`.execute(db);
 stub.requests.length=0;
 assert.deepEqual(await fetchHospedaCatalog(),{ok:true,status:'stored'});
 assert.equal(stub.requests[0]?.['x-hospeda-integration-key'],KEY,'sends the integration key');
 assert.equal(stub.requests[0]?.['if-none-match'],undefined,'no ETag to send the first time');
 const first=await storedCatalog();
 assert.equal(first?.etag,'"v1"');
 assert.equal(lodgingBasic(await getCatalog()),18000);
 await sql`UPDATE hospeda_catalog SET fetched_at=${old},updated_at=${old}`.execute(db);
 assert.deepEqual(await fetchHospedaCatalog(),{ok:true,status:'not_modified'});
 assert.equal(stub.requests[1]?.['if-none-match'],'"v1"','sends the stored ETag');
 const touched=await storedCatalog();
 assert.ok(touched!.fetchedAt.getTime()>old.getTime(),'a 304 refreshes fetched_at');
 assert.equal(touched!.updatedAt.getTime(),old.getTime(),'a 304 does not rewrite the version');
 assert.equal(touched!.raw,first!.raw);
 for(const mode of ['invalid','error'] as const){
  stub.mode=mode;stub.version++;
  const result=await fetchHospedaCatalog();
  assert.equal(result?.ok,false,`${mode} answer fails`);
  assert.equal((await storedCatalog())!.raw,first!.raw,`${mode} keeps the last valid version`);
 }
 stub.mode='ok';stub.version=1;
 // A stored version that no longer validates is not «not modified»: no If-None-Match, full read replaces it.
 await sql`UPDATE hospeda_catalog SET catalog='{"verticals":"broken"}'::jsonb,etag='"v1"'`.execute(db);
 const beforeBroken=stub.requests.length;
 assert.deepEqual(await fetchHospedaCatalog(),{ok:true,status:'stored'});
 assert.equal(stub.requests[beforeBroken]?.['if-none-match'],undefined,'no ETag for an invalid stored version');
 assert.equal(lodgingBasic(await getCatalog()),18000);
 // A 304 when nothing valid is stored: one more read without the header, then a harmless no-op (no error, nothing stored).
 await sql`DELETE FROM hospeda_catalog`.execute(db);
 stub.mode='always304';
 const before304=stub.requests.length;
 assert.deepEqual(await fetchHospedaCatalog(),{ok:true,status:'not_modified'});
 assert.equal(stub.requests.length,before304+1,'no ETag to send, so a single read');
 assert.equal(await storedCatalog(),undefined);
 stub.mode='ok';
 assert.deepEqual(await fetchHospedaCatalog(),{ok:true,status:'stored'});
 process.env.HOSPEDA_INTEGRATION_ENABLED='0';
 const before=stub.requests.length;
 assert.equal(await fetchHospedaCatalog(),null,'integration off: no read');
 assert.equal(stub.requests.length,before);
 process.env.HOSPEDA_INTEGRATION_ENABLED='1';

 // --- D. Live catalog.changed events → one refetch after the processor run; historical ones do not refetch ---
 stub.version=2;stub.basic=19000;
 const changed=(historical:boolean)=>hospedaEnvelopeSchema.parse(envelope({type:'catalog.changed',userId:null,vertical:null,historical,occurredAt:new Date().toISOString(),data:{reason:'price_set'}}));
 const beforeHistorical=stub.requests.length;
 await storeHospedaEvent({envelope:changed(true),via:'push'});
 await kickHospedaProcessor();
 assert.equal(stub.requests.length,beforeHistorical,'a historical catalog.changed does not refetch');
 const beforeLive=stub.requests.length;
 await storeHospedaEvent({envelope:changed(false),via:'push'});
 await storeHospedaEvent({envelope:changed(false),via:'push'});
 await kickHospedaProcessor();
 assert.equal(stub.requests.length,beforeLive+1,'two live catalog.changed coalesce into one read');
 const refreshed=await getCatalog();
 assert.equal(lodgingBasic(refreshed),19000);
 assert.ok(refreshed.verticals[0]!.plans.some(p=>p.slug==='owner-plus'),'a new Hospeda plan appears without code changes');
 assert.equal((await storedCatalog())?.etag,'"v2"');

 // --- D2. A kick that arrives while the catalog read is slow is not dropped: its events are processed by the same run ---
 stub.version=3;stub.delayMs=600;
 const slowStart=stub.requests.length;
 await storeHospedaEvent({envelope:changed(false),via:'push'});
 const run=kickHospedaProcessor();
 for(let i=0;i<100&&stub.requests.length===slowStart;i++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(stub.requests.length,slowStart+1,'the slow catalog read started');
 const late=changed(true);
 await storeHospedaEvent({envelope:late,via:'push'});
 void kickHospedaProcessor();
 await run;
 stub.delayMs=0;
 const lateRow=await db.selectFrom('hospedaEvents').select('processedAt').where('eventId','=',late.id).executeTakeFirstOrThrow();
 assert.ok(lateRow.processedAt,'the event of the kick during the slow read was processed');

 // --- E. Payouts: permissions ---
 await sql`UPDATE users SET deactivated_at=now() WHERE id=${gone.id}`.execute(db);
 const today=localDay(),M0=argentinaMonth(new Date());
 const record=(user:typeof admin,body:Record<string,unknown>)=>call<{payout:SellerPayout}&ApiError>(payoutsPOST,{user,path:'/_api/admin/payouts',body});
 const voidIt=(user:typeof admin,id:string,body:Record<string,unknown>)=>call<{payout:SellerPayout}&ApiError>(payoutVoidPOST,{user,path:`/_api/admin/payouts/${id}/void`,body});
 const list=async()=>expectStatus(await call<AdminPayoutsOutput&ApiError>(payoutsGET,{user:admin,path:'/_api/admin/payouts'}),200,'list payouts');
 const mine=async(user:typeof ana)=>expectStatus(await call<MineOutput&ApiError>(mineGET,{user,path:'/_api/earnings/mine'}),200,'mine');
 expectStatus(await call(payoutsGET,{user:ana,path:'/_api/admin/payouts'}),403,'seller cannot list payouts');
 expectStatus(await record(ana,{sellerEmail:ana.email,paidOn:today,amount:1000}),403,'seller cannot record payouts');
 expectStatus(await voidIt(ana,'1',{reason:'no corresponde'}),403,'seller cannot void payouts');

 // --- Validation: only active sellers, integer amounts > 0, real past dates ---
 for(const [body,label] of [
  [{sellerEmail:otherAdmin.email,paidOn:today,amount:1000},'an admin email'],[{sellerEmail:gone.email,paidOn:today,amount:1000},'a deactivated seller'],
  [{sellerEmail:`nobody-${stamp}@example.com`,paidOn:today,amount:1000},'an unknown email'],[{sellerEmail:ana.email,paidOn:today,amount:0},'amount 0'],
  [{sellerEmail:ana.email,paidOn:today,amount:10.5},'a decimal amount'],[{sellerEmail:ana.email,paidOn:'2026-02-30',amount:1000},'an impossible date'],
  [{sellerEmail:ana.email,paidOn:`${Number(today.slice(0,4))+1}${today.slice(4)}`,amount:1000},'a future date'],
 ] as const)expectStatus(await record(admin,body),400,`rejects ${label}`);
 assert.equal((await db.selectFrom('sellerPayouts').select('id').where('sellerEmail','in',[ana.email,otherAdmin.email,gone.email]).execute()).length,0,'nothing stored by rejected requests');

 // --- Ledger of Ana: last month, this month and a row written ahead for next month (not owed yet) ---
 for(const [offset,amount] of [[-1,20000],[0,9000],[1,9000]] as const)await sql`INSERT INTO seller_earnings(seller_email,user_id,vertical,concept,amount,earned_month,source_key)
  VALUES(${ana.email},${`u-${stamp}`},'accommodation','payment1',${amount},${addMonths({month:M0,months:offset})},${`test:${stamp}:${offset}`})`.execute(db);

 // --- Record: 201, stored, notice to the seller ---
 const paid=expectStatus(await record(admin,{sellerEmail:ana.email.toUpperCase(),paidOn:today,amount:15000,note:'Transferencia diciembre'}),201,'record payout').payout;
 assert.equal(paid.sellerEmail,ana.email,'stored with the user email');assert.equal(paid.paidOn,today);assert.equal(paid.amount,15000);assert.equal(paid.createdByName,admin.displayName);
 const notices=await db.selectFrom('crmNotices').select(['title','body','link']).where('userEmail','=',ana.email).where('kind','=','payout_recorded').execute();
 assert.equal(notices.length,1,'the seller gets a payout_recorded notice');
 assert.match(notices[0]!.title,/15\.000/);assert.equal(notices[0]!.link,'/earnings/mine');assert.match(notices[0]!.body,/Transferencia diciembre/);
 expectStatus(await record(admin,{sellerEmail:bea.email,paidOn:today,amount:7000}),201,'payout to Bea');

 // --- Balance: future month excluded; voided payouts excluded ---
 let anaView=await mine(ana);
 assert.deepEqual(anaView.balance,{earned:29000,paid:15000,balance:14000},'next month row is not owed yet');
 const mistake=expectStatus(await record(admin,{sellerEmail:ana.email,paidOn:today,amount:5000}),201,'mistaken payout').payout;
 assert.equal((await mine(ana)).balance.balance,9000);
 expectStatus(await voidIt(admin,mistake.id,{reason:''}),400,'void needs a reason');
 const voided=expectStatus(await voidIt(admin,mistake.id,{reason:'Monto equivocado'}),200,'void').payout;
 assert.ok(voided.voidedAt);assert.equal(voided.voidReason,'Monto equivocado');assert.equal(voided.voidedByName,admin.displayName);
 expectStatus(await voidIt(admin,mistake.id,{reason:'Otra vez'}),409,'already voided');
 expectStatus(await voidIt(admin,'999999999999',{reason:'No existe'}),404,'unknown payout');
 expectStatus(await voidIt(admin,'abc',{reason:'No existe'}),404,'non-numeric id');
 assert.equal((await db.selectFrom('crmNotices').select('id').where('userEmail','=',ana.email).where('kind','=','payout_recorded').execute()).length,2,'voiding sends no notice');

 // --- The seller sees only her own payouts (voided ones marked) and her balance ---
 anaView=await mine(ana);
 assert.deepEqual(anaView.balance,{earned:29000,paid:15000,balance:14000},'a voided payout does not count');
 assert.deepEqual(anaView.payouts.map(p=>[p.amount,!!p.voidedAt]).sort(),[[15000,false],[5000,true]].sort());
 assert.ok(anaView.payouts.every(p=>p.sellerEmail===ana.email),'never another seller\'s payouts');
 assert.deepEqual((await mine(bea)).balance,{earned:0,paid:7000,balance:-7000});

 // --- Admin list: per seller months (future marked not counted), payouts and balance; deactivated sellers without history hidden ---
 const summary=await list();
 const anaRow=summary.sellers.find(s=>s.email===ana.email);
 assert.ok(anaRow);assert.equal(summary.currentMonth,M0);
 assert.deepEqual(anaRow.months.map(m=>[m.month,m.total,m.counted]),[[addMonths({month:M0,months:1}),9000,false],[M0,9000,true],[addMonths({month:M0,months:-1}),20000,true]]);
 assert.equal(anaRow.payouts.length,2);assert.deepEqual(anaRow.balance,{earned:29000,paid:15000,balance:14000});
 assert.ok(!summary.sellers.some(s=>s.email===gone.email||s.email===admin.email||s.email===otherAdmin.email),'only sellers; deactivated without history hidden');

 // --- A seller who left with history can still be paid; a promoted seller keeps her history; an admin without history cannot ---
 await sql`INSERT INTO seller_earnings(seller_email,user_id,vertical,concept,amount,earned_month,source_key) VALUES(${gone.email},${`ug-${stamp}`},'accommodation','payment1',4000,${M0},${`test:${stamp}:gone`})`.execute(db);
 expectStatus(await record(admin,{sellerEmail:gone.email,paidOn:today,amount:4000}),201,'deactivated seller with earnings');
 const promoted=await makeUser({role:'user',tag:'cp-promoted'});
 await sql`INSERT INTO seller_earnings(seller_email,user_id,vertical,concept,amount,earned_month,source_key) VALUES(${promoted.email},${`up-${stamp}`},'accommodation','payment1',6000,${M0},${`test:${stamp}:promoted`})`.execute(db);
 await sql`UPDATE users SET role='admin' WHERE id=${promoted.id}`.execute(db);
 const withHistory=await list();
 const goneRow=withHistory.sellers.find(s=>s.email===gone.email),promotedRow=withHistory.sellers.find(s=>s.email===promoted.email);
 assert.ok(goneRow&&!goneRow.active&&goneRow.canRecord,'a deactivated seller with history stays listed and payable');
 assert.deepEqual(goneRow.balance,{earned:4000,paid:4000,balance:0});
 assert.ok(promotedRow?.canRecord&&promotedRow.balance.earned===6000,'a promoted seller keeps her history');
 expectStatus(await record(admin,{sellerEmail:promoted.email,paidOn:today,amount:6000}),201,'promoted seller with earnings');
 expectStatus(await record(admin,{sellerEmail:otherAdmin.email,paidOn:today,amount:1000}),400,'an admin without history is still refused');
 expectStatus(await record(admin,{sellerEmail:ana.email,paidOn:'2025-12-31',amount:1000}),400,'payouts before 2026 are refused');

 // --- Payouts are never edited or deleted outside voiding ---
 await assert.rejects(sql`UPDATE seller_payouts SET amount=1 WHERE id=${paid.id}`.execute(db),/never edited or deleted/);
 await assert.rejects(sql`DELETE FROM seller_payouts WHERE id=${paid.id}`.execute(db),/never edited or deleted/);
 await assert.rejects(sql`UPDATE seller_payouts SET void_reason='otro' WHERE id=${mistake.id}`.execute(db),/never edited or deleted/,'a voided payout stays as it is');
 await assert.rejects(sql`INSERT INTO seller_payouts(seller_email,paid_on,amount) VALUES(${ana.email},${today},0)`.execute(db),/check/i,'amount must be positive');
 await assert.rejects(sql`TRUNCATE seller_payouts`.execute(db),/never edited or deleted/,'TRUNCATE fails');
 // A user email change cascades through the guard (seller, creator and voider columns), leaving everything else as it was.
 const renamedAna=`renamed-${ana.email}`,renamedAdmin=`renamed-${admin.email}`;
 await sql`UPDATE users SET email=${renamedAna} WHERE id=${ana.id}`.execute(db);
 await sql`UPDATE users SET email=${renamedAdmin} WHERE id=${admin.id}`.execute(db);
 const moved=await db.selectFrom('sellerPayouts').select(['amount','createdByEmail','voidedByEmail','voidReason']).where('sellerEmail','=',renamedAna).orderBy('id').execute();
 assert.deepEqual(moved.map(r=>[r.amount,r.createdByEmail,r.voidedByEmail,r.voidReason]),[[15000,renamedAdmin,null,null],[5000,renamedAdmin,renamedAdmin,'Monto equivocado']]);
 await sql`UPDATE users SET email=${ana.email} WHERE id=${ana.id}`.execute(db);
 await sql`UPDATE users SET email=${admin.email} WHERE id=${admin.id}`.execute(db);

 console.log('hospeda catalog and payouts tests passed');
}finally{
 server.close();
 await finish();
}
