import {describe,expect,it} from 'vitest';
import {addMonths,argentinaMonth,batchQuantityEarnings,clientEarnings,divHalfUp,planLedger,reimputeGraceExpired,type ClientEarningsInput,type EarningLine,type RealCredit,type RealExtra,type PlannedEarning,type RealRefund,type StoredEarning} from './earningsReal';
import {argentinaInstant} from './workDates';

const START=argentinaInstant('2026-12-01T00:00');
/** A credit on the 10th of `month` (Argentina noon). `monthly` and `charged` in pesos. */
function credit({seq,month,cycle=1,monthly=18000,charged,chain='chain-1',sub='sub-1',cls='PRINCIPAL',kind='period',release=null,releasedOn=null,day='10',id}:{seq:number;month:string;cycle?:number;monthly?:number|null;charged?:number;chain?:string;sub?:string;cls?:'PRINCIPAL'|'COMPLEMENTO';kind?:'period'|'proration';release?:RealCredit['releaseReason'];releasedOn?:string|null;day?:string;id?:string}):RealCredit {
 return {creditId:id??`${chain}-${seq}-${month}`,chainId:chain,subscriptionId:sub,subscriptionClass:cls,sequence:seq,kind,creditedAt:argentinaInstant(`${month}-${day}T12:00`),
  cycleMonths:cycle,monthlyListAmountMinor:monthly===null?null:monthly*100,chargedAmountMinor:(charged??(monthly??0)*cycle)*100,releaseReason:release,releasedAt:releasedOn?argentinaInstant(`${releasedOn}T12:00`):null};
}
const monthlySeries=(count:number,{from='2027-01',monthly=18000}:{from?:string;monthly?:number}={})=>Array.from({length:count},(_,i)=>credit({seq:i+1,month:addMonths({month:from,months:i}),monthly}));
const NOW=argentinaInstant('2029-01-01T12:00');
const run=(overrides:Partial<ClientEarningsInput>)=>clientEarnings({userId:'u1',vertical:'accommodation',linkConfirmed:true,attribution:'seller',commissionBase:'list',fichaCompleta:false,startDate:START,credits:[],refunds:[],extras:[],now:NOW,...overrides});
const view=(lines:readonly EarningLine[])=>lines.map(l=>[l.concept,l.amount,l.factMonth]);
const total=(lines:readonly EarningLine[])=>lines.reduce((sum,l)=>sum+l.amount,0);
const refund=(creditId:string,amount:number,{key='r1',month='2027-03',discount=true}:{key?:string;month?:string;discount?:boolean|null}={}):RealRefund=>({refundKey:key,creditId,amountMinor:amount*100,executedAt:argentinaInstant(`${month}-15T12:00`),discount});

describe('helpers',()=>{
 it('rounds half up and moves months',()=>{
  expect([divHalfUp({value:15,by:10}),divHalfUp({value:14,by:10}),divHalfUp({value:-15,by:10})]).toEqual([2,1,-2]);
  expect([addMonths({month:'2026-11',months:2}),addMonths({month:'2027-01',months:-1}),addMonths({month:'2027-12',months:12})]).toEqual(['2027-01','2026-12','2028-12']);
  expect(argentinaMonth(new Date('2027-02-01T02:00:00Z'))).toBe('2027-01');
 });
});

describe('clientEarnings · monthly',()=>{
 it('pays 50% with payment 1 and the other 50% with payment 2, each in its month',()=>{
  const out=run({credits:monthlySeries(3)});
  expect(view(out.lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
  expect([out.batchMonth,out.counted]).toEqual(['2027-01',true]);
  expect(out.lines.map(l=>l.sourceKey)).toEqual(['payment1:u1:accommodation','payment2:u1:accommodation']);
 });
 it('without payment 1 there is nothing (D4)',()=>{
  expect(run({credits:[credit({seq:2,month:'2027-02'}),credit({seq:3,month:'2027-03'})]})).toEqual({lines:[],batchMonth:null,counted:false,batches:[],earningCredits:[],returnChains:[]});
 });
 it('adds one monthly fee with payment 1 when the ficha is marked (D3)',()=>{
  expect(view(run({credits:monthlySeries(1),fichaCompleta:true}).lines)).toEqual([['payment1',9000,'2027-01'],['ficha',18000,'2027-01']]);
 });
 it('pays continuity on the original plan after a downgrade (D1, R7)',()=>{
  const credits=[credit({seq:1,month:'2027-01',monthly:35000}),...[2,3,4,5,6].map(seq=>credit({seq,month:addMonths({month:'2027-01',months:seq-1}),monthly:18000}))];
  expect(view(run({credits}).lines)).toEqual([['payment1',17500,'2027-01'],['payment2',9000,'2027-02'],['continuity',10500,'2027-06']]);
 });
 it('rounds the fee and tramo 1 half up; tramo 2 is the remainder so they add up exactly',()=>{
  const credits=[credit({seq:1,month:'2027-01',monthly:null,charged:15001}),credit({seq:2,month:'2027-02',monthly:null,charged:15001})];
  credits[0]={...credits[0]!,monthlyListAmountMinor:1500050};credits[1]={...credits[1]!,monthlyListAmountMinor:1500050};
  const out=run({credits});
  expect(view(out.lines)).toEqual([['payment1',7501,'2027-01'],['payment2',7500,'2027-02']]);
 });
 it('uses the charged amount when the base is charged, rounded half up',()=>{
  const credits=[credit({seq:1,month:'2027-01',charged:10001}),credit({seq:2,month:'2027-02',charged:10001})];
  expect(view(run({credits,commissionBase:'charged'}).lines)).toEqual([['payment1',5001,'2027-01'],['payment2',5000,'2027-02']]);
  expect(view(run({credits,commissionBase:'list'}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
 });
});

describe('clientEarnings · cycles longer than a month (R3, P8)',()=>{
 it('annual: payment 1 in its month, payment 2 next month, continuity on the 6th covered month; the renewal pays nothing (P5)',()=>{
  const first=credit({seq:1,month:'2027-01',cycle:12,monthly:18000,charged:180000});
  const out=run({credits:[first]});
  expect(view(out.lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02'],['continuity',5400,'2027-06']]);
  expect(out.batchMonth).toBe('2027-01');
  const renewed=run({credits:[first,credit({seq:2,month:'2028-01',cycle:12,monthly:18000,charged:180000})]});
  expect(view(renewed.lines)).toEqual(view(out.lines));
 });
 it('annual with charged base mensualises what was charged',()=>{
  expect(view(run({credits:[credit({seq:1,month:'2027-01',cycle:12,charged:150000})],commissionBase:'charged'}).lines)).toEqual([['payment1',6250,'2027-01'],['payment2',6250,'2027-02'],['continuity',3750,'2027-06']]);
 });
 it('bimonthly: continuity in the month of the payment that covers the 6th month',()=>{
  const credits=[1,2,3].map(seq=>credit({seq,month:addMonths({month:'2027-01',months:(seq-1)*2}),cycle:2}));
  expect(view(run({credits}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02'],['continuity',5400,'2027-05']]);
 });
 it('quarterly: continuity with the second payment (it covers months 4 to 6)',()=>{
  const credits=[credit({seq:1,month:'2027-01',cycle:3}),credit({seq:2,month:'2027-04',cycle:3})];
  expect(view(run({credits}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02'],['continuity',5400,'2027-04']]);
 });
 it('monthly → annual in the same chain counts covered months continuously; each milestone once',()=>{
  const credits=[...monthlySeries(3),credit({seq:4,month:'2027-04',cycle:12,charged:180000,sub:'sub-2'}),credit({seq:5,month:'2028-04',cycle:12,charged:180000,sub:'sub-2'})];
  expect(view(run({credits}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02'],['continuity',5400,'2027-04']]);
 });
 it('ignores proration credits and complements for the plan milestones',()=>{
  const credits=[credit({seq:1,month:'2027-01'}),credit({seq:1,month:'2027-01',kind:'proration',id:'pr'}),credit({seq:1,month:'2027-02',cls:'COMPLEMENTO',chain:'addon-1',id:'c'})];
  expect(view(run({credits}).lines)).toEqual([['payment1',9000,'2027-01']]);
 });
});

describe('clientEarnings · eligibility',()=>{
 it('only credits on or after the start date count (P2); without a start date nothing does',()=>{
  expect(run({credits:monthlySeries(2,{from:'2026-11'})}).lines).toEqual([]);
  expect(run({credits:monthlySeries(2,{from:'2026-12'})}).lines).toHaveLength(2);
  expect(run({credits:monthlySeries(2),startDate:null}).lines).toEqual([]);
 });
 it('partner and tourist do not earn (P1); a link without seller or not confirmed does not either',()=>{
  for(const vertical of ['partner','tourist'])expect(run({vertical,credits:monthlySeries(2)}).lines).toEqual([]);
  for(const vertical of ['venue','experience'])expect(run({vertical,credits:monthlySeries(1)}).lines).toHaveLength(1);
  expect(run({attribution:'none',credits:monthlySeries(2)}).lines).toEqual([]);
  expect(run({linkConfirmed:false,credits:monthlySeries(2)}).lines).toEqual([]);
 });
 it('a reimputed / other release is ignored until Hospeda credits the period again; a refund release keeps counting (R5)',()=>{
  const [p1,p2]=monthlySeries(2);
  expect(view(run({credits:[p1!,{...p2!,releaseReason:'reimputed'}]}).lines)).toEqual([['payment1',9000,'2027-01']]);
  expect(view(run({credits:[p1!,{...p2!,releaseReason:'other'},credit({seq:2,month:'2027-02',id:'again'})]}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
  expect(run({credits:[{...p1!,releaseReason:'other'},p2!]}).lines).toEqual([]);
  expect(view(run({credits:[{...p1!,releaseReason:'refund'},p2!]}).lines)).toHaveLength(2);
 });
});

describe('clientEarnings · reimputation and ordering',()=>{
 it('a re-credit across a month boundary keeps the original month and batch of payment 1',()=>{
  const original=credit({seq:1,month:'2027-01',day:'30',release:'reimputed',releasedOn:'2027-02-03',id:'orig'});
  const again=credit({seq:1,month:'2027-02',day:'05',id:'again'});
  const out=run({credits:[original,again,credit({seq:2,month:'2027-02',day:'28'})]});
  expect(view(out.lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
  expect(out.batchMonth).toBe('2027-01');
  expect(out.earningCredits).toEqual(expect.arrayContaining(['orig','again']));
 });
 it('holds a released credit as live for 30 days while the re-credit has not arrived, then drops it',()=>{
  const released=credit({seq:1,month:'2027-01',release:'reimputed',releasedOn:'2027-02-01'});
  const within=run({credits:[released],now:argentinaInstant('2027-03-02T11:00')});
  expect([view(within.lines),within.batchMonth]).toEqual([[['payment1',9000,'2027-01']],'2027-01']);
  expect(run({credits:[released],now:argentinaInstant('2027-03-04T12:00')}).lines).toEqual([]);
  expect(run({credits:[{...released,releasedAt:null}],now:argentinaInstant('2027-02-02T12:00')}).lines).toEqual([]);
 });
 it('orders credits by chain and sequence, not by credited instant',()=>{
  const credits=[credit({seq:2,month:'2027-02',day:'05'}),credit({seq:1,month:'2027-02',day:'10'})];
  expect(view(run({credits}).lines)).toEqual([['payment1',9000,'2027-02'],['payment2',9000,'2027-02']]);
 });
});

describe('clientEarnings · complement and upgrade (D2, P4)',()=>{
 const credits=[...monthlySeries(4),credit({seq:1,month:'2027-03',cls:'COMPLEMENTO',chain:'addon-1',sub:'addon-1',monthly:null,charged:10000}),credit({seq:5,month:'2027-05',sub:'sub-pro',monthly:35000})];
 const extras=(caused:boolean|null):RealExtra[]=>[{kind:'complement',subjectKey:'addon-1',sellerCaused:caused},{kind:'upgrade',subjectKey:'sub-pro',sellerCaused:caused}];
 it('pays one monthly fee in the month of their first payment when the admin says the seller caused it',()=>{
  const out=run({credits,extras:extras(true)});
  expect(view(out.lines.filter(l=>l.concept==='complement'||l.concept==='upgrade'))).toEqual([['complement',10000,'2027-03'],['upgrade',35000,'2027-05']]);
  expect(out.lines.find(l=>l.concept==='complement')?.sourceKey).toBe('complement:u1:accommodation:addon-1');
 });
 it('pays nothing while undecided or when the seller did not cause it',()=>{
  for(const caused of [null,false])expect(run({credits,extras:extras(caused)}).lines.map(l=>l.concept)).toEqual(['payment1','payment2']);
 });
});

describe('clientEarnings · upgrade before payment 2 (P12)',()=>{
 const credits=[credit({seq:1,month:'2027-01'}),credit({seq:2,month:'2027-02',sub:'sub-pro',monthly:35000}),credit({seq:3,month:'2027-03',sub:'sub-pro',monthly:35000})];
 const upgrade=(caused:boolean|null):RealExtra[]=>[{kind:'upgrade',subjectKey:'sub-pro',sellerCaused:caused}];
 it('payment 2 stays on the plan of payment 1 when the fee went up and the seller did not cause the upgrade',()=>{
  for(const caused of [false,null])expect(view(run({credits,extras:upgrade(caused)}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
 });
 it('the upgrade money comes only through the upgrade decision',()=>{
  expect(view(run({credits,extras:upgrade(true)}).lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02'],['upgrade',35000,'2027-02']]);
 });
 it('a downgrade keeps R7: 50% of the lower fee',()=>{
  const down=[credit({seq:1,month:'2027-01',monthly:35000}),credit({seq:2,month:'2027-02',sub:'sub-basic',monthly:18000})];
  expect(view(run({credits:down}).lines)).toEqual([['payment1',17500,'2027-01'],['payment2',9000,'2027-02']]);
 });
});

describe('clientEarnings · return after cancelling (P13)',()=>{
 // Old chain: payments 1 and 2 (Jan, Feb), then cancelled. New chain from June, no succeeds relation.
 const credits=[...monthlySeries(2),...Array.from({length:6},(_,i)=>credit({seq:i+1,month:addMonths({month:'2027-06',months:i}),chain:'chain-2',sub:'sub-2'}))];
 const back=(caused:boolean|null):RealExtra[]=>[{kind:'return',subjectKey:'chain-2',sellerCaused:caused}];
 const old=[['payment1',9000,'2027-01'],['payment2',9000,'2027-02']];
 it('undecided or no: the return generates nothing and does not continue the old count; it is listed as a return',()=>{
  for(const caused of [null,false]){
   const out=run({credits,extras:back(caused)});
   expect(view(out.lines)).toEqual(old);
   expect([out.batches,out.returnChains]).toEqual([[{month:'2027-01',counted:true}],['chain-2']]);
  }
  expect(run({credits}).lines.some(l=>l.concept==='continuity')).toBe(false);
 });
 it('yes: a new sale with its own payment 1, payment 2, continuity and batch; no second ficha; the old milestones stay',()=>{
  const out=run({credits,extras:back(true),fichaCompleta:true});
  expect(view(out.lines)).toEqual([['payment1',9000,'2027-01'],['ficha',18000,'2027-01'],['payment2',9000,'2027-02'],['payment1',9000,'2027-06'],['payment2',9000,'2027-07'],['continuity',5400,'2027-11']]);
  expect(out.lines.filter(l=>l.factMonth>='2027-06').map(l=>[l.sourceKey,l.batchMonth])).toEqual([['payment1:u1:accommodation:schain-2.1','2027-06'],['payment2:u1:accommodation:schain-2.1','2027-06'],['continuity:u1:accommodation:schain-2.1','2027-06']]);
  expect(out.batches).toEqual([{month:'2027-01',counted:true},{month:'2027-06',counted:true}]);
 });
});

describe('clientEarnings · payment 1 refunded and paid again (P14)',()=>{
 const first=credit({seq:1,month:'2027-01'});
 const again=[credit({seq:2,month:'2027-03'}),credit({seq:3,month:'2027-04'})];
 const out=run({credits:[first,...again],refunds:[refund(first.creditId,18000,{key:'full',month:'2027-02'})]});
 it('the first credit after the discounted full refund is a new payment 1 with its own batch',()=>{
  expect(view(out.lines)).toEqual([['payment1',9000,'2027-01'],['payment1',9000,'2027-03'],['payment2',9000,'2027-04'],['clawback',-9000,'2027-02']]);
  expect(out.batches).toEqual([{month:'2027-01',counted:false},{month:'2027-03',counted:true}]);
  expect([out.batchMonth,out.counted]).toEqual(['2027-01',false]);
 });
 it('a refund of the new payment 1 reaches «Para decidir» and is discounted normally',()=>{
  expect(out.earningCredits).toEqual(expect.arrayContaining([again[0]!.creditId]));
  const later=run({credits:[first,...again],refunds:[refund(first.creditId,18000,{key:'full',month:'2027-02'}),refund(again[0]!.creditId,6000,{key:'part',month:'2027-05'})]});
  expect(later.lines.filter(l=>l.sourceKey.startsWith('clawback:part')).map(l=>[l.amount,l.factMonth])).toEqual([[-3000,'2027-05']]);
 });
 it('an undecided full refund keeps the client in its first sale',()=>{
  const kept=run({credits:[first,...again],refunds:[refund(first.creditId,18000,{month:'2027-02',discount:null})]});
  expect([view(kept.lines),kept.batches]).toEqual([[['payment1',9000,'2027-01'],['payment2',9000,'2027-03']],[{month:'2027-01',counted:true}]]);
 });
});

describe('clientEarnings · P14 scope, scenario K, complements and ficha (owner clarifications)',()=>{
 const sum=(lines:readonly EarningLine[],concept:string)=>lines.filter(l=>l.concept===concept||l.sourceKey.endsWith(`:${concept}`)).reduce((t,l)=>t+l.amount,0);
 it('a sale that kept going after payment 1 stays out after a full refund: renewals never become a new payment 1',()=>{
  const credits=monthlySeries(4);
  const out=run({credits,refunds:[refund(credits[0]!.creditId,18000,{key:'full',month:'2027-02'})]});
  // The refund is on Feb 15: payment 2 (Feb 10) was already credited, so the subscription did not stop at payment 1.
  expect(out.lines.filter(l=>l.concept==='payment1').length).toBe(1);
  expect([total(out.lines),out.batches,out.returnChains]).toEqual([0,[{month:'2027-01',counted:false}],[]]);
 });
 const first=credit({seq:1,month:'2027-01'});
 const full=refund(first.creditId,18000,{key:'full',month:'2027-01'});
 const chain2=(month:string,day='10')=>[credit({seq:1,month,day,chain:'chain-2',sub:'sub-2'}),credit({seq:2,month:addMonths({month,months:1}),day,chain:'chain-2',sub:'sub-2'})];
 it('a new chain within 30 Argentina days after the refund is the same sale paid again (no decision)',()=>{
  const out=run({credits:[first,...chain2('2027-02','10')],refunds:[full]});
  expect([out.batches,out.returnChains]).toEqual([[{month:'2027-01',counted:false},{month:'2027-02',counted:true}],[]]);
 });
 it('a new chain more than 30 days after the refund is a P13 return that waits for the admin',()=>{
  const credits=[first,...chain2('2027-02','20')];
  const undecided=run({credits,refunds:[full]});
  expect([total(undecided.lines),undecided.batches,undecided.returnChains]).toEqual([0,[{month:'2027-01',counted:false}],['chain-2']]);
  const caused=run({credits,refunds:[full],extras:[{kind:'return',subjectKey:'chain-2',sellerCaused:true}],fichaCompleta:true});
  expect(caused.batches).toEqual([{month:'2027-01',counted:false},{month:'2027-02',counted:true}]);
  expect(caused.lines.filter(l=>l.concept==='ficha').length).toBe(1);
 });
 it('scenario K: a chain credited before the refund is a return candidate, not silently skipped',()=>{
  const k=[credit({seq:1,month:'2027-01',day:'05'}),credit({seq:1,month:'2027-01',day:'12',chain:'chain-k',sub:'sub-k'})];
  const r=refund(k[0]!.creditId,18000,{key:'full',month:'2027-01'});
  expect(run({credits:k,refunds:[r]}).returnChains).toEqual(['chain-k']);
  const caused=run({credits:k,refunds:[r],extras:[{kind:'return',subjectKey:'chain-k',sellerCaused:true}]});
  expect(caused.lines.filter(l=>l.concept==='payment1').map(l=>l.sourceKey)).toEqual(['payment1:u1:accommodation','payment1:u1:accommodation:schain-k.1']);
 });
 it('a complement follows the sale rules: nothing during an undecided return or after an out before a repayment',()=>{
  const addon=(month:string)=>credit({seq:1,month,cls:'COMPLEMENTO',chain:'addon-1',sub:'addon-1',monthly:null,charged:10000});
  const caused:RealExtra[]=[{kind:'complement',subjectKey:'addon-1',sellerCaused:true}];
  const back=[...monthlySeries(2),...chain2('2027-06')];
  expect(run({credits:[...back,addon('2027-02')],extras:caused}).lines.some(l=>l.concept==='complement')).toBe(true);
  expect(run({credits:[...back,addon('2027-07')],extras:caused}).lines.some(l=>l.concept==='complement')).toBe(false);
  const repaidLater=[first,credit({seq:2,month:'2027-04'})];
  expect(run({credits:[...repaidLater,addon('2027-03')],refunds:[full],extras:caused}).lines.some(l=>l.concept==='complement')).toBe(false);
  expect(run({credits:[...repaidLater,addon('2027-05')],refunds:[full],extras:caused}).lines.some(l=>l.concept==='complement')).toBe(true);
 });
 it('the ficha clawed back by the out is paid again with the P14 repayment (net once)',()=>{
  const out=run({credits:[first,credit({seq:2,month:'2027-03'})],refunds:[full],fichaCompleta:true});
  expect(out.lines.filter(l=>l.concept==='ficha').map(l=>l.sourceKey)).toEqual(['ficha:u1:accommodation','ficha:u1:accommodation:schain-1.2']);
  expect(sum(out.lines,'ficha')).toBe(18000);
 });
 it('a return chain that starts before the start date is not offered and generates nothing',()=>{
  const early=run({credits:[credit({seq:1,month:'2026-10'}),...chain2('2026-11')]});
  expect([early.returnChains,early.lines]).toEqual([[],[]]);
 });
 it('the reimputation grace counts Argentina calendar days: 30 held, 31 expired',()=>{
  const releasedAt=argentinaInstant('2027-02-01T23:30');
  expect([reimputeGraceExpired({releasedAt,now:argentinaInstant('2027-03-03T00:30')}),reimputeGraceExpired({releasedAt,now:argentinaInstant('2027-03-04T00:30')})]).toEqual([false,true]);
 });
});

describe('clientEarnings · refunds (R5, P9)',()=>{
 const credits=monthlySeries(6);
 const p1=credits[0]!.creditId,p2=credits[1]!.creditId;
 it('discounts nothing until the admin decides, nor when she says no',()=>{
  for(const discount of [null,false])expect(run({credits,refunds:[refund(p1,18000,{discount})]}).lines.every(l=>l.concept!=='clawback')).toBe(true);
 });
 it('a partial refund discounts the proportional share of what that payment generated, in the refund month',()=>{
  const out=run({credits,fichaCompleta:true,refunds:[refund(p1,6000)]});
  expect(view(out.lines.filter(l=>l.concept==='clawback'))).toEqual([['clawback',-3000,'2027-03'],['clawback',-6000,'2027-03']]);
  expect(out.lines.filter(l=>l.concept==='clawback').map(l=>l.sourceKey)).toEqual(['clawback:r1:payment1','clawback:r1:ficha']);
  expect(out.counted).toBe(true);
 });
 it('two partial refunds of the same payment use their own keys and never exceed the line',()=>{
  const out=run({credits,refunds:[refund(p2,9000,{key:'ra'}),refund(p2,12000,{key:'rb',month:'2027-04'})]});
  expect(view(out.lines.filter(l=>l.concept==='clawback'))).toEqual([['clawback',-4500,'2027-03'],['clawback',-4500,'2027-04']]);
  expect(out.counted).toBe(true);
 });
 it('a refund of a payment that generated nothing discounts nothing',()=>{
  expect(run({credits,refunds:[refund(credits[2]!.creditId,18000)]}).lines.some(l=>l.concept==='clawback')).toBe(false);
  expect(run({credits}).earningCredits).toEqual([p1,p2,credits[5]!.creditId]);
 });
 it('a full refund of payment 1 takes the client out: every line compensated and it stops counting',()=>{
  const out=run({credits,fichaCompleta:true,refunds:[refund(p1,18000,{month:'2027-07'})]});
  expect(total(out.lines)).toBe(0);
  expect(out.counted).toBe(false);
  expect(out.lines.filter(l=>l.concept==='clawback').map(l=>l.sourceKey).sort()).toEqual(['clawback:r1:continuity','clawback:r1:ficha','clawback:r1:payment1','clawback:r1:payment2']);
 });
 it('a long cycle refunded in full discounts payment 1, payment 2 and continuity, never before their months',()=>{
  const annual=credit({seq:1,month:'2027-01',cycle:12,charged:180000});
  const out=run({credits:[annual],refunds:[refund(annual.creditId,180000,{month:'2027-01'})]});
  expect(view(out.lines.filter(l=>l.concept==='clawback'))).toEqual([['clawback',-9000,'2027-01'],['clawback',-9000,'2027-02'],['clawback',-5400,'2027-06']]);
  expect([total(out.lines),out.counted]).toEqual([0,false]);
 });
});

describe('clientEarnings · chargeback Hospeda won (P15)',()=>{
 const credits=monthlySeries(6);
 const p1=credits[0]!.creditId,p2=credits[1]!.creditId;
 const chargeback=(creditId:string,amount:number,{discount=true,reversed=false}:{discount?:boolean|null;reversed?:boolean}={}):RealRefund=>({...refund(creditId,amount,{key:'cb1',month:'2027-07',discount}),reversed});
 /** Reconciles the engine output into a ledger the way the reconciler does: plan the difference, store it, return every row so far. */
 const reconcile=(stored:readonly StoredEarning[],lines:readonly EarningLine[],currentMonth:string):StoredEarning[]=>{
  const planned:PlannedEarning[]=planLedger({desired:lines.map(l=>({...l,sellerEmail:'ana@x',accountId:'7'})),stored,currentMonth});
  return [...stored,...planned.map(({retroactive:_r,...row})=>row)];
 };
 const sumOf=(rows:readonly StoredEarning[],concept?:string)=>rows.filter(r=>!concept||r.concept===concept).reduce((sum,r)=>sum+r.amount,0);
 it('a discounted chargeback that is reversed is compensated: the payment nets what it generated',()=>{
  const base=reconcile([],run({credits}).lines,'2027-06');
  const discounted=reconcile(base,run({credits,refunds:[chargeback(p2,18000)]}).lines,'2027-07');
  expect(sumOf(discounted,'clawback')).toBe(-9000);
  const reversed=reconcile(discounted,run({credits,refunds:[chargeback(p2,18000,{reversed:true})]}).lines,'2027-08');
  expect(sumOf(reversed,'clawback')).toBe(0);
  expect(sumOf(reversed)).toBe(sumOf(base));
  expect(reversed.slice(discounted.length).map(r=>[r.sourceKey,r.concept,r.amount,r.earnedMonth])).toEqual([['clawback:cb1:payment2#1','clawback',9000,'2027-08']]);
  expect(reconcile(reversed,run({credits,refunds:[chargeback(p2,18000,{reversed:true})]}).lines,'2027-09')).toHaveLength(reversed.length);
 });
 it('a full chargeback of payment 1 takes the client out and drops the batch tier; reversed, the client and the tier come back',()=>{
  const others=Array.from({length:9},(_,i)=>({userId:`o${i}`,vertical:'accommodation',batches:[{month:'2027-01',counted:true}]}));
  const tier=(out:ReturnType<typeof run>)=>batchQuantityEarnings({sellerKey:'u1',batchMonth:'2027-01',clients:[...others,{userId:'u1',vertical:'accommodation',batches:out.batches}]}).tier?.bonus??0;
  const before=run({credits,fichaCompleta:true});
  const out=run({credits,fichaCompleta:true,refunds:[chargeback(p1,18000)]});
  expect([total(out.lines),out.counted,tier(out)]).toEqual([0,false,0]);
  const back=run({credits,fichaCompleta:true,refunds:[chargeback(p1,18000,{reversed:true})]});
  expect([back.lines,back.counted,back.batches,tier(back)]).toEqual([before.lines,true,before.batches,50000]);
  const discounted=reconcile(reconcile([],before.lines,'2027-06'),out.lines,'2027-07');
  const restored=reconcile(discounted,back.lines,'2027-08');
  expect([sumOf(restored),sumOf(restored,'clawback')]).toEqual([total(before.lines),0]);
 });
 it('a P14 repayment on a new chain within 30 days continues sale 1 once the chargeback is reversed: no return, batch of payment 1',()=>{
  const a1=credit({seq:1,month:'2027-01'});
  const b=[1,2,3].map(seq=>credit({seq,month:addMonths({month:'2027-02',months:seq-1}),chain:'chain-2',sub:'sub-2'}));
  const cb=(reversed:boolean)=>({...refund(a1.creditId,18000,{key:'cb1',month:'2027-01'}),reversed});
  const repaid=run({credits:[a1,...b],refunds:[cb(false)]});
  expect(repaid.batches).toEqual([{month:'2027-01',counted:false},{month:'2027-02',counted:true}]);
  const back=run({credits:[a1,...b],refunds:[cb(true)]});
  expect(view(back.lines)).toEqual([['payment1',9000,'2027-01'],['payment2',9000,'2027-02']]);
  expect(back.lines.map(l=>l.sourceKey)).toEqual(['payment1:u1:accommodation','payment2:u1:accommodation']);
  expect([back.batches,back.returnChains]).toEqual([[{month:'2027-01',counted:true}],[]]);
  const before=reconcile([],repaid.lines,'2027-05');
  const planned=planLedger({desired:back.lines.map(l=>({...l,sellerEmail:'ana@x',accountId:'7'})),stored:before,currentMonth:'2027-05'});
  expect(planned.map(p=>[p.sourceKey,p.amount,p.earnedMonth])).toEqual([
   ['clawback:cb1:payment1#1',9000,'2027-05'],
   ['payment1:u1:accommodation:schain-2.1#1',-9000,'2027-05'],
   ['payment2:u1:accommodation',9000,'2027-05'],
   ['payment2:u1:accommodation:schain-2.1#1',-9000,'2027-05'],
  ]);
  expect([sumOf(before),sumOf(reconcile(before,back.lines,'2027-05'))]).toEqual([18000,18000]);
 });
 it('a new chain more than 30 days after the reversed chargeback is still a return (P13)',()=>{
  const a1=credit({seq:1,month:'2027-01'});
  const late=credit({seq:1,month:'2027-03',chain:'chain-2',sub:'sub-2'});
  const out=run({credits:[a1,late],refunds:[{...refund(a1.creditId,18000,{key:'cb1',month:'2027-01'}),reversed:true}]});
  expect([view(out.lines),out.returnChains,out.batches]).toEqual([[['payment1',9000,'2027-01']],['chain-2'],[{month:'2027-01',counted:true}]]);
 });
 it('a reversed chargeback that was never discounted changes nothing: no rows',()=>{
  for(const discount of [null,false]){
   const base=reconcile([],run({credits}).lines,'2027-06');
   const out=run({credits,refunds:[chargeback(p1,18000,{discount,reversed:true})]});
   expect(out).toEqual(run({credits}));
   expect(reconcile(base,out.lines,'2027-08')).toHaveLength(base.length);
  }
 });
});

describe('batchQuantityEarnings (P3)',()=>{
 const clients=(count:number,batchMonth='2027-01')=>Array.from({length:count},(_,i)=>({userId:`u${i}`,vertical:'accommodation',batches:[{month:batchMonth,counted:true}]}));
 const sum=(count:number)=>total(batchQuantityEarnings({sellerKey:'u1',batchMonth:'2027-01',clients:clients(count)}).lines);
 it('pays the highest tier reached, exact thresholds and one below',()=>{
  expect([sum(9),sum(10),sum(24),sum(25),sum(39),sum(40),sum(59),sum(60),sum(80)]).toEqual([0,50000,50000,100000,100000,180000,180000,300000,300000]);
 });
 it('pays in batch + 2 with one line per reached tier',()=>{
  const out=batchQuantityEarnings({sellerKey:'u1',batchMonth:'2027-01',clients:clients(25)});
  expect(out.lines.map(l=>[l.sourceKey,l.amount,l.factMonth])).toEqual([['quantity:u1:2027-01:10',50000,'2027-03'],['quantity:u1:2027-01:25',50000,'2027-03']]);
  expect([out.clients,out.tier?.clients,out.nextTier?.clients]).toEqual([25,25,40]);
 });
 it('counts distinct clients of that batch only; a client out of earnings does not count',()=>{
  const list=[...clients(9),{userId:'u0',vertical:'accommodation',batches:[{month:'2027-01',counted:true}]},{userId:'x',vertical:'venue',batches:[{month:'2027-02',counted:true}]},{userId:'y',vertical:'venue',batches:[{month:'2027-01',counted:false}]}];
  expect(batchQuantityEarnings({sellerKey:'u1',batchMonth:'2027-01',clients:list}).clients).toBe(9);
  expect(batchQuantityEarnings({sellerKey:'u1',batchMonth:'2027-01',clients:[...clients(9),{userId:'u0',vertical:'venue',batches:[{month:'2027-01',counted:true}]}]}).clients).toBe(10);
 });
});

describe('planLedger (corrections and retroactive rows)',()=>{
 const line=(over:Partial<EarningLine>&{sellerEmail?:string}={})=>({concept:'payment1' as const,amount:9000,sourceKey:'payment1:u1:accommodation',factMonth:'2027-01',creditId:'c1',sellerEmail:'ana@x',batchMonth:'2027-01',accountId:'7',...over});
 const stored=(over:Partial<StoredEarning>={}):StoredEarning=>({sellerEmail:'ana@x',sourceKey:'payment1:u1:accommodation',concept:'payment1',amount:9000,earnedMonth:'2027-01',batchMonth:'2027-01',accountId:'7',...over});
 it('inserts a timely fact in its own month, not retroactive',()=>{
  expect(planLedger({desired:[line()],stored:[],currentMonth:'2027-01'})).toEqual([{sellerEmail:'ana@x',sourceKey:'payment1:u1:accommodation',concept:'payment1',amount:9000,earnedMonth:'2027-01',batchMonth:'2027-01',retroactive:false,accountId:'7'}]);
 });
 it('keeps a future fact in its month and moves a late one to the current month as retroactive',()=>{
  expect(planLedger({desired:[line({factMonth:'2027-03'})],stored:[],currentMonth:'2027-01'})[0]).toMatchObject({earnedMonth:'2027-03',retroactive:false});
  expect(planLedger({desired:[line()],stored:[],currentMonth:'2027-04'})[0]).toMatchObject({earnedMonth:'2027-04',retroactive:true});
 });
 it('is idempotent: what is stored is not inserted again',()=>{
  expect(planLedger({desired:[line()],stored:[stored()],currentMonth:'2027-05'})).toEqual([]);
 });
 it('re-attribution: a compensating row for the old seller and the fact for the new one, both in the current month',()=>{
  const planned=planLedger({desired:[line({sellerEmail:'bea@x'})],stored:[stored()],currentMonth:'2027-03'});
  expect(planned.map(p=>[p.sellerEmail,p.sourceKey,p.amount,p.earnedMonth,p.retroactive])).toEqual([['ana@x','payment1:u1:accommodation#1',-9000,'2027-03',true],['bea@x','payment1:u1:accommodation',9000,'2027-03',true]]);
 });
 it('a changed amount adds only the difference with the next suffix; going back and forth never repeats a key',()=>{
  const first=planLedger({desired:[line({amount:5000})],stored:[stored()],currentMonth:'2027-02'});
  expect(first.map(p=>[p.sourceKey,p.amount])).toEqual([['payment1:u1:accommodation#1',-4000]]);
  const again=planLedger({desired:[line()],stored:[stored(),stored({sourceKey:'payment1:u1:accommodation#1',amount:-4000,earnedMonth:'2027-02'})],currentMonth:'2027-02'});
  expect(again.map(p=>[p.sourceKey,p.amount])).toEqual([['payment1:u1:accommodation#2',4000]]);
 });
 it('a compensation of a future row stays in that month',()=>{
  expect(planLedger({desired:[],stored:[stored({sourceKey:'quantity:ana@x:2027-01:10',concept:'quantity',amount:50000,earnedMonth:'2027-03'})],currentMonth:'2027-02'})[0]).toMatchObject({amount:-50000,earnedMonth:'2027-03',concept:'quantity'});
 });
});
