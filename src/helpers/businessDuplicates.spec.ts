import {describe,expect,it} from 'vitest';
import {businessNamesMatch,classifyDuplicateQuery,DUPLICATE_BLOCK_REQUIRES_SAME_CITY,duplicateBlock,duplicateBlockMessage,duplicateNameWords,duplicateRelation,editDistance,NAME_BLOCK_SCORE,nameSimilarityScore,wordSimilarity,isBlockingDuplicate,isDncPhoneMatch,mergeDuplicateCandidates,similarBusinessesResult,nameScore,normalizeDuplicateName,trigramSimilarity,type DuplicateCandidate} from './businessDuplicateMatch';
import {samePhone} from './phoneIdentity';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';

const candidate=(over:Partial<DuplicateCandidate>={}):DuplicateCandidate=>({id:'12',code:'H12',name:'Hostería del Río',city:'Colón',relation:'other',score:92,reason:'name',nameMatch:true,doNotContact:false,via:'business',...over});

describe('constants (owner decision on open question 2)',()=>{
 it('a similar name blocks only in the same city',()=>expect(DUPLICATE_BLOCK_REQUIRES_SAME_CITY).toBe(true));
});

describe('word-by-word name match («nombre casi igual», owner decision 2026-12-02)',()=>{
 const existing='Cabañas del Río';
 it.each(['cabanios del rio','Cabañas Rio','Rio Cabañas','Cab. del Río','cabanas del rio','CABAÑAS DEL RÍO','Cabaña del Rio'])('«%s» is casi igual to «Cabañas del Río» (blocks in the same city)',typed=>{
  // Act / Assert
  expect(businessNamesMatch({a:existing,b:typed})).toBe(true);
  expect(businessNamesMatch({a:typed,b:existing})).toBe(true);
 });
 it.each(['Cabañas del Sol','Hotel del Río','Cabañas Los Aromos'])('«%s» is only similar to «Cabañas del Río» (warns)',typed=>{
  expect(businessNamesMatch({a:existing,b:typed})).toBe(false);
 });
 it('normalizes words: accents, ñ ≈ n, stopwords and punctuation',()=>{
  expect(duplicateNameWords({value:'Cabañas de la Ribera y el Sol'})).toEqual(['cabanas','ribera','sol']);
  expect(duplicateNameWords({value:'Cab.del-Río'})).toEqual(['cab','rio']);
  expect(duplicateNameWords({value:'  '})).toEqual([]);
 });
 it('scores words: exact 100, abbreviation/prefix 90, a small typo by length, else 0; numbers only match themselves',()=>{
  expect(wordSimilarity({a:'rio',b:'rio'})).toBe(100);
  expect(wordSimilarity({a:'cab',b:'cabanas'})).toBe(90);
  expect(wordSimilarity({a:'cabanios',b:'cabanas'})).toBe(75);
  expect(wordSimilarity({a:'hotel',b:'hostel'})).toBe(83);
  expect(wordSimilarity({a:'ca',b:'cabanas'})).toBe(0);
  expect(wordSimilarity({a:'sol',b:'rio'})).toBe(0);
  expect(wordSimilarity({a:'hostal',b:'hotel'})).toBe(0);
  expect(wordSimilarity({a:'2000',b:'2001'})).toBe(0);
  expect(wordSimilarity({a:'10',b:'10'})).toBe(100);
  expect(editDistance({a:'cabanios',b:'cabanas'})).toBe(2);
  expect(editDistance({a:'rio',b:'roi'})).toBe(1);
  expect(businessNamesMatch({a:'Cabañas del Río 2',b:'Cabañas Rio 3'})).toBe(false);
 });
 it('scores names over the shorter one, penalizing extra words a little (the table the owner tunes NAME_BLOCK_SCORE with)',()=>{
  expect(NAME_BLOCK_SCORE).toBe(85);
  const score=(b:string,a='Cabañas del Río')=>nameSimilarityScore({a,b});
  expect([score('cabanios del rio'),score('Cabañas Rio'),score('Rio Cabañas'),score('Cab. del Río'),score('cabanas del rio')]).toEqual([88,100,100,95,100]);
  expect([score('Complejo Cabañas del Río'),score('Cabañas del Río Grande')]).toEqual([95,95]);
  expect([score('Cabañas del Sol'),score('Hotel del Río'),score('Cabañas Los Aromos'),score('Cabañas')]).toEqual([50,50,50,0]);
  expect(nameSimilarityScore({a:'Hotel',b:'Hostel'})).toBe(83);
  expect(nameSimilarityScore({a:'Hotel Central',b:'Hotel Central Park'})).toBe(95);
  expect(nameSimilarityScore({a:'Uno',b:'Uno Dos Tres Cuatro Cinco Seis Siete'})).toBe(0);
  expect(nameSimilarityScore({a:'Uno Dos',b:'Uno Dos Tres Cuatro Cinco Seis Siete'})).toBe(80);
 });
 it('needs a distinct word of the other name for every word of the shorter one',()=>{
  expect(businessNamesMatch({a:'Rio Rio',b:'Cabañas del Río'})).toBe(false);
  expect(businessNamesMatch({a:'Cabañas del Río Grande',b:'Cabañas del Río'})).toBe(true);
 });
 it('a one-word name only matches another one-word name; no significant word never matches',()=>{
  expect(businessNamesMatch({a:'Cabañas',b:'Cabañas del Río'})).toBe(false);
  expect(businessNamesMatch({a:'Cabañas',b:'cabanas'})).toBe(true);
  expect(businessNamesMatch({a:'El',b:'Los'})).toBe(false);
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
 it('detects emails before Instagram and lowercases them',()=>{
  expect(classifyDuplicateQuery({q:' Reservas@Hosteria.com.ar '})).toEqual({mode:'email',email:'reservas@hosteria.com.ar'});
  expect(classifyDuplicateQuery({q:'@hosteria.rio'})).toEqual({mode:'instagram',username:'hosteria.rio'});
 });
 it('keeps plain words and Instagram pages that are not profiles as names',()=>{
  expect(classifyDuplicateQuery({q:'hosteria'})).toEqual({mode:'name',name:'hosteria'});
  expect(classifyDuplicateQuery({q:'  Hostería del Río '})).toEqual({mode:'name',name:'Hostería del Río'});
  expect(classifyDuplicateQuery({q:'instagram.com/reels/'})).toEqual({mode:'name',name:'instagram.com/reels/'});
 });
});

describe('name score (pg_trgm mirror over n(x), ranks the list)',()=>{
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
 it('blocks phone, WhatsApp, Instagram and email matches in any city',()=>{
  for(const reason of ['phone','whatsapp','instagram','email'] as const){
   expect(isBlockingDuplicate({candidate:candidate({reason,score:100,nameMatch:false,city:'Federación'}),city:'Colón'})).toBe(true);
   expect(isBlockingDuplicate({candidate:candidate({reason,score:100,nameMatch:false}),city:null})).toBe(true);
  }
 });
 it('blocks a casi igual name only in the same normalized city, whatever its trigram score',()=>{
  expect(isBlockingDuplicate({candidate:candidate({score:57}),city:'colon'})).toBe(true);
  expect(isBlockingDuplicate({candidate:candidate({score:95,nameMatch:false}),city:'Colón'})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate(),city:'Federación'})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate(),city:null})).toBe(false);
  expect(isBlockingDuplicate({candidate:candidate({city:null}),city:'Colón'})).toBe(false);
 });
 it('says which business (name, code, city) and what matched, without the other seller name',()=>{
  expect(duplicateBlockMessage({candidate:candidate()})).toBe('No podés crearlo: “Hostería del Río” (H12, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'phone',relation:'unassigned'})})).toBe('No podés crearlo: “Hostería del Río” (H12, Colón) tiene el mismo teléfono. Si es el mismo, pedí que te lo asignen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'whatsapp',city:null})})).toBe('No podés crearlo: “Hostería del Río” (H12) tiene el mismo WhatsApp. Si es el mismo, pedí que te lo pasen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'instagram',relation:'archived'})})).toBe('No podés crearlo: “Hostería del Río” (H12, Colón) tiene el mismo Instagram. Si es el mismo, pedí que te lo asignen.');
  expect(duplicateBlockMessage({candidate:candidate({reason:'email'})})).toBe('No podés crearlo: “Hostería del Río” (H12, Colón) tiene el mismo email. Si es el mismo, pedí que te lo pasen.');
  expect(duplicateBlockMessage({candidate:candidate({relation:'mine'})})).toBe('No podés crearlo: “Hostería del Río” (H12, Colón) tiene un nombre casi igual en la misma ciudad. Ya es tuyo: abrilo.');
 });
 it('HU-07: a casi igual name in the same city blocks with a request; a No contactar phone or WhatsApp blocks without one',()=>{
  const name=candidate();
  expect(duplicateBlock({candidates:[name],city:'Colón'})).toEqual({blocked:true,blockReason:'No podés crearlo: “Hostería del Río” (H12, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.',requestable:true,blocker:name,confirmable:false});
  const dnc=candidate({id:'13',reason:'phone',score:100,doNotContact:true});
  expect(duplicateBlock({candidates:[name,dnc],city:'Colón'})).toEqual({blocked:true,blockReason:DNC_DUPLICATE_MESSAGE,requestable:false,blocker:dnc,confirmable:false});
  expect(duplicateBlock({candidates:[candidate({reason:'whatsapp',doNotContact:true})],city:null})).toMatchObject({blocked:true,blockReason:DNC_DUPLICATE_MESSAGE,requestable:false});
  expect(duplicateBlock({candidates:[candidate({nameMatch:false})],city:'Colón'})).toEqual({blocked:false,blockReason:null,requestable:false,blocker:null,confirmable:false});
  expect(duplicateBlock({candidates:[],city:'Colón'}).blocked).toBe(false);
  expect(isDncPhoneMatch({candidate:candidate({reason:'email',doNotContact:true})})).toBe(false);
 });
});

describe('mergeDuplicateCandidates',()=>{
 it('keeps one entry per business, exact matches over names, strong matches first, then score and id, at most 10',()=>{
  const merged=mergeDuplicateCandidates({candidates:[candidate({id:'5',score:90}),candidate({id:'5',reason:'phone',score:100}),candidate({id:'3',score:90}),candidate({id:'2',reason:'instagram',score:100}),candidate({id:'5',reason:'instagram',score:100})]});
  expect(merged.map(c=>[c.id,c.reason,c.score])).toEqual([['2','instagram',100],['5','phone',100],['3','name',90]]);
  expect(mergeDuplicateCandidates({candidates:Array.from({length:15},(_,i)=>candidate({id:String(i+1),score:50+i}))})).toHaveLength(10);
 });
 it('puts a same-city blocker before casi igual names of other cities, and decides the block before cutting the list',()=>{
  // Arrange: 11 identical names elsewhere (score 100) and one low-scored casi igual name in Colón
  const elsewhere=Array.from({length:11},(_,i)=>candidate({id:String(i+1),score:100,city:'Federación'}));
  const local=candidate({id:'99',score:41,city:'Colón'});
  // Act
  const merged=mergeDuplicateCandidates({candidates:[...elsewhere,local],city:'colon'});
  const result=similarBusinessesResult({candidates:[...elsewhere,local],city:'Colón'});
  // Assert
  expect(merged[0]?.id).toBe('99');expect(merged).toHaveLength(10);
  expect(result.block).toMatchObject({blocked:true,blocker:{id:'99'}});expect(result.candidates.map(c=>c.id)).toContain('99');
  expect(mergeDuplicateCandidates({candidates:[...elsewhere,local]}).map(c=>c.id)).not.toContain('99');
 });
 it('keeps the blocker in the list even when more than 10 blockers were found (No contactar phone first)',()=>{
  const names=Array.from({length:12},(_,i)=>candidate({id:String(i+1),score:100}));
  const dnc=candidate({id:'50',reason:'whatsapp',score:100,nameMatch:false,doNotContact:true});
  const result=similarBusinessesResult({candidates:[...names,dnc],city:'Colón'});
  expect(result.block).toMatchObject({requestable:false,blocker:{id:'50'}});expect(result.candidates[0]?.id).toBe('50');expect(result.candidates).toHaveLength(10);
 });
 it('never cuts a casi igual name behind higher-scored similar ones',()=>{
  const similar=Array.from({length:12},(_,i)=>candidate({id:String(i+1),score:80,nameMatch:false}));
  const merged=mergeDuplicateCandidates({candidates:[...similar,candidate({id:'99',score:41})]});
  expect(merged[0]).toMatchObject({id:'99',nameMatch:true});
  expect(merged).toHaveLength(10);
 });
});

describe('nameSimilarityScore cost bounds', () => {
  it('scores two long many-word names quickly', () => {
    // Arrange
    const long = Array.from({ length: 40 }, (_, i) => 'palabra' + 'x'.repeat(i % 7) + 'larguisima'.repeat(20)).join(' ');
    // Act
    const started = performance.now();
    for (let i = 0; i < 50; i++) nameSimilarityScore({ a: long, b: long + ' extra' });
    // Assert
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('duplicate rules in the user guide', () => {
  it('states the current name block score', async () => {
    // Arrange
    const guide = (await import('../content/user-guide.json')).default as { articles: { id: string; steps: string[] }[] }[];
    // Act
    const article = guide.flatMap(section => section.articles).find(item => item.id === 'duplicate-rules');
    // Assert
    expect(article?.steps.join(' ')).toContain(`llega a ${NAME_BLOCK_SCORE}`);
    const { HELP_HINTS } = await import('../content/helpHints');
    expect(HELP_HINTS.duplicates).toContain(`${NAME_BLOCK_SCORE}%`);
  });
});
