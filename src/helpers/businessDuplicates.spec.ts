import {describe,expect,it} from 'vitest';
import {classifyDuplicateQuery,DUPLICATE_BLOCK_REQUIRES_SAME_CITY,DUPLICATE_BLOCK_SCORE,duplicateBlock,duplicateBlockMessage,duplicateRelation,isBlockingDuplicate,mergeDuplicateCandidates,nameScore,normalizeDuplicateName,trigramSimilarity,type DuplicateCandidate} from './businessDuplicates';
import {samePhone} from './phoneIdentity';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';

const candidate=(over:Partial<DuplicateCandidate>={}):DuplicateCandidate=>({id:'12',code:'H12',name:'Hostería del Río',city:'Colón',relation:'other',score:92,reason:'name',doNotContact:false,...over});

describe('constants (provisional rule of open question 2)',()=>{
 it('blocks names from 85% and requires the same city',()=>{
  expect(DUPLICATE_BLOCK_SCORE).toBe(85);
  expect(DUPLICATE_BLOCK_REQUIRES_SAME_CITY).toBe(true);
 });
});

describe('classifyDuplicateQuery',()=>{
 it('detects phones with 6+ digits in any format',()=>{
  expect(classifyDuplicateQuery({q:'03447-421180'})).toEqual({mode:'phone',phone:'03447-421180'});
  expect(classifyDuplicateQuery({q:'+54 9 3447 42-1180'})).toEqual({mode:'phone',phone:'+54 9 3447 42-1180'});
  expect(classifyDuplicateQuery({q:'42118'})).toEqual({mode:'name',name:'42118'});
  expect(classifyDuplicateQuery({q:'Hotel 1234567'})).toEqual({mode:'name',name:'Hotel 1234567'});
 });
 it('detects Instagram profiles and normalizes the username',()=>{
  expect(classifyDuplicateQuery({q:'@CabanasDelRio'})).toEqual({mode:'instagram',username:'cabanasdelrio'});
  expect(classifyDuplicateQuery({q:'https://www.instagram.com/hosteria.rio/'})).toEqual({mode:'instagram',username:'hosteria.rio'});
  expect(classifyDuplicateQuery({q:'instagram.com/el_mirador'})).toEqual({mode:'instagram',username:'el_mirador'});
  expect(classifyDuplicateQuery({q:'hosteria_rio'})).toEqual({mode:'instagram',username:'hosteria_rio'});
 });
 it('keeps plain words and Instagram pages that are not profiles as names',()=>{
  expect(classifyDuplicateQuery({q:'hosteria'})).toEqual({mode:'name',name:'hosteria'});
  expect(classifyDuplicateQuery({q:'  Hostería del Río '})).toEqual({mode:'name',name:'Hostería del Río'});
  expect(classifyDuplicateQuery({q:'instagram.com/reels/'})).toEqual({mode:'name',name:'instagram.com/reels/'});
 });
});

describe('name score (pg_trgm mirror over n(x))',()=>{
 it('normalizes case, accents and spaces but keeps ñ',()=>{
  expect(normalizeDuplicateName({value:'  Hostería   del RÍO '})).toBe('hosteria del rio');
  expect(normalizeDuplicateName({value:'Cañada'})).toBe('cañada');
  expect(normalizeDuplicateName({value:null})).toBe('');
 });
 it('«Hostería del Río» vs «Hosteria del Rio» ≥ 85',()=>expect(nameScore({a:'Hostería del Río',b:'Hosteria del Rio'})).toBeGreaterThanOrEqual(85));
 it('«Hostería del Río» vs «Hostería del Sol» < 85',()=>expect(nameScore({a:'Hostería del Río',b:'Hostería del Sol'})).toBeLessThan(85));
 it('ñ ≠ n: «Cañada» vs «Canada» is not 100',()=>expect(nameScore({a:'Cañada',b:'Canada'})).toBeLessThan(100));
 it('matches the pg_trgm similarity values checked against PostgreSQL',()=>{
  expect(Math.round(100*trigramSimilarity({a:'hosteria del rio',b:'hosteria del sol'}))).toBe(62);
  expect(Math.round(100*trigramSimilarity({a:'cañada',b:'canada'}))).toBe(40);
  expect(Math.round(100*trigramSimilarity({a:'posada del rio',b:'hosteria del rio'}))).toBe(33);
  expect(trigramSimilarity({a:'',b:'hotel'})).toBe(0);
 });
});

describe('phones',()=>{
 it('«03447-421180» and «+54 9 3447 42-1180» are the same line',()=>{
  expect(samePhone({a:'03447-421180',b:'+54 9 3447 42-1180'})).toBe(true);
  expect(samePhone({a:'3447 421180',b:'03447-421180'})).toBe(true);
 });
});

describe('relation and block decision',()=>{
 it('derives the relation (archived first)',()=>{
  expect(duplicateRelation({assignedUserEmail:'me@x.com',archived:false,actorEmail:'me@x.com'})).toBe('mine');
  expect(duplicateRelation({assignedUserEmail:'ana@x.com',archived:false,actorEmail:'me@x.com'})).toBe('other');
  expect(duplicateRelation({assignedUserEmail:null,archived:false,actorEmail:'me@x.com'})).toBe('unassigned');
  expect(duplicateRelation({assignedUserEmail:'ana@x.com',archived:true,actorEmail:'me@x.com'})).toBe('archived');
 });
 it('blocks phone and Instagram matches always',()=>{
  expect(isBlockingDuplicate({candidate:candidate({reason:'phone',score:100,city:'Federación'}),city:'Colón'})).toBe(true);
  expect(isBlockingDuplicate({candidate:candidate({reason:'instagram',score:100}),city:null})).toBe(true);
 });
 it('blocks a similar name only from 85% and in the same city',()=>{
  expect(isBlockingDuplicate({candidate:candidate({score:85}),city:'colon'})).toBe(true);
  expect(isBlockingDuplicate({candidate:candidate({score:84}),city:'Colón'})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate({score:100}),city:'Federación'})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate({score:100}),city:null})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate({score:100,city:null}),city:'Colón'})).toBe(false);
 });
 it('explains the block without the other seller name',()=>{
  expect(duplicateBlockMessage({candidate:candidate()})).toBe('No podés crearlo: “Hostería del Río” es casi igual (92%). Pedí que te lo pasen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'phone',score:100,relation:'unassigned'})})).toBe('No podés crearlo: “Hostería del Río” tiene el mismo teléfono. Pedí que te lo asignen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'instagram',score:100,relation:'archived'})})).toBe('No podés crearlo: “Hostería del Río” tiene el mismo Instagram. Pedí que te lo asignen.');
  expect(duplicateBlockMessage({candidate:candidate({relation:'mine'})})).toBe('No podés crearlo: “Hostería del Río” es casi igual (92%). Ya es tuyo: abrilo.');
 });
 it('HU-07: a 92% name in the same city blocks with a request; a No contactar phone blocks without one',()=>{
  expect(duplicateBlock({candidates:[candidate()],city:'Colón'})).toEqual({blocked:true,blockReason:'No podés crearlo: “Hostería del Río” es casi igual (92%). Pedí que te lo pasen.',requestable:true});
  expect(duplicateBlock({candidates:[candidate(),candidate({id:'13',reason:'phone',score:100,doNotContact:true})],city:'Colón'})).toEqual({blocked:true,blockReason:DNC_DUPLICATE_MESSAGE,requestable:false});
  expect(duplicateBlock({candidates:[candidate({score:70})],city:'Colón'})).toEqual({blocked:false,blockReason:null,requestable:false});
  expect(duplicateBlock({candidates:[],city:'Colón'}).blocked).toBe(false);
 });
});

describe('mergeDuplicateCandidates',()=>{
 it('keeps one entry per business, exact matches over names, sorted by score then id, at most 10',()=>{
  const merged=mergeDuplicateCandidates({candidates:[candidate({id:'5',score:90}),candidate({id:'5',reason:'phone',score:100}),candidate({id:'3',score:90}),candidate({id:'2',reason:'instagram',score:100}),candidate({id:'5',reason:'instagram',score:100})]});
  expect(merged.map(c=>[c.id,c.reason,c.score])).toEqual([['2','instagram',100],['5','phone',100],['3','name',90]]);
  expect(mergeDuplicateCandidates({candidates:Array.from({length:15},(_,i)=>candidate({id:String(i+1),score:50+i}))})).toHaveLength(10);
 });
});
