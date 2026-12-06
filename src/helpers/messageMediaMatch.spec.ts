import {describe,expect,it} from 'vitest';
import {DHASH_MAX_DISTANCE,DHASH_MIN_MARGIN,eligibleCandidate,fileStem,normalizeMediaName,pickMaterial} from './messageMediaMatch';
import type {MediaCandidate,MediaShare} from './messageMediaMatch';

const A='00000000-0000-4000-8000-00000000000a',B='00000000-0000-4000-8000-00000000000b',C='00000000-0000-4000-8000-00000000000c';
const cand=(over:Partial<MediaCandidate>&{materialId:string}):MediaCandidate=>({version:1,fileName:null,title:'Material',dhash:null,kind:'deliverable',status:'active',deleted:false,...over});
const share=(over:Partial<MediaShare>&{materialId:string}):MediaShare=>({attach:false,attachedVersion:null,sentVersion:1,...over});
/** A dHash that differs from 0000000000000000 in exactly `bits` bits (lowest bits first). */
const flip=(bits:number)=>(bits>=64?'f'.repeat(16):(BigInt(2)**BigInt(bits)-BigInt(1)).toString(16).padStart(16,'0'));
const base={shares:[] as MediaShare[],fileName:null,dhash:null,candidates:[] as MediaCandidate[]};

describe('pickMaterial · share',()=>{
 it('associates the only material sent with the message, any kind',()=>{
  for(const kind of ['image','document','video','audio'] as const)expect(pickMaterial({...base,kind,shares:[share({materialId:A,sentVersion:3})]}).match).toEqual({materialId:A,version:3,source:'share'});
 });
 it('prefers attached sends and uses the attached version',()=>{
  const r=pickMaterial({...base,kind:'document',shares:[share({materialId:A,sentVersion:2}),share({materialId:B,attach:true,attachedVersion:4,sentVersion:4})]});
  expect(r.match).toEqual({materialId:B,version:4,source:'share'});
 });
 it('ignores sends without a sent version (prepared, never sent)',()=>{
  expect(pickMaterial({...base,kind:'video',shares:[share({materialId:A,sentVersion:null})]}).match).toBeNull();
 });
 it('never guesses between two different materials',()=>{
  expect(pickMaterial({...base,kind:'video',shares:[share({materialId:A}),share({materialId:B})]}).match).toBeNull();
  expect(pickMaterial({...base,kind:'document',shares:[share({materialId:A,attach:true,attachedVersion:1}),share({materialId:B,attach:true,attachedVersion:1})]}).match).toBeNull();
 });
 it('treats two sends of the same material as one, keeping the highest version',()=>{
  expect(pickMaterial({...base,kind:'image',shares:[share({materialId:A,sentVersion:1}),share({materialId:A,sentVersion:2})]}).match).toEqual({materialId:A,version:2,source:'share'});
 });
 it('falls through to the next rule when the sends are ambiguous',()=>{
  const r=pickMaterial({...base,kind:'document',fileName:'Folleto.pdf',shares:[share({materialId:A}),share({materialId:B})],candidates:[cand({materialId:B,fileName:'folleto.pdf'})]});
  expect(r.match).toEqual({materialId:B,version:1,source:'file_name'});
 });
});

describe('pickMaterial · file name',()=>{
 it('matches the exact normalized file name of the current version',()=>{
  const r=pickMaterial({...base,kind:'document',fileName:'  Presentación   HOSPEDA 2026.PDF ',candidates:[cand({materialId:A,version:5,fileName:'presentacion hospeda 2026.pdf'}),cand({materialId:B,fileName:'otro.pdf'})]});
  expect(r.match).toEqual({materialId:A,version:5,source:'file_name'});
 });
 it('keeps ñ distinct from n',()=>{
  expect(pickMaterial({...base,kind:'document',fileName:'Campaña.pdf',candidates:[cand({materialId:A,fileName:'campana.pdf'})]}).match).toBeNull();
  expect(pickMaterial({...base,kind:'document',fileName:'Campaña.pdf',candidates:[cand({materialId:A,fileName:'CAMPAÑA.pdf'})]}).match?.materialId).toBe(A);
 });
 it('falls back to the name without extension against the title',()=>{
  const r=pickMaterial({...base,kind:'document',fileName:'Folleto Termas.pdf',candidates:[cand({materialId:A,fileName:'upload-123.pdf',title:'Folleto termas'})]});
  expect(r.match).toEqual({materialId:A,version:1,source:'file_name'});
 });
 it('prefers an exact file name over a title match',()=>{
  const r=pickMaterial({...base,kind:'document',fileName:'Folleto.pdf',candidates:[cand({materialId:A,title:'Folleto'}),cand({materialId:B,fileName:'folleto.pdf',title:'Otro'})]});
  expect(r.match?.materialId).toBe(B);
 });
 it('leaves the message without material when more than one matches',()=>{
  expect(pickMaterial({...base,kind:'document',fileName:'a.pdf',candidates:[cand({materialId:A,fileName:'a.pdf'}),cand({materialId:B,fileName:'A.pdf'})]}).match).toBeNull();
  expect(pickMaterial({...base,kind:'document',fileName:'Folleto.pdf',candidates:[cand({materialId:A,title:'Folleto'}),cand({materialId:B,title:'folleto'})]}).match).toBeNull();
 });
 it('applies only to documents',()=>{
  for(const kind of ['image','video','audio'] as const)expect(pickMaterial({...base,kind,fileName:'a.pdf',candidates:[cand({materialId:A,fileName:'a.pdf'})]}).match).toBeNull();
 });
});

describe('pickMaterial · dHash',()=>{
 const zero='0000000000000000';
 it(`matches within ${DHASH_MAX_DISTANCE} bits and not beyond`,()=>{
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,version:2,dhash:flip(DHASH_MAX_DISTANCE)})]}).match).toEqual({materialId:A,version:2,source:'dhash'});
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:flip(DHASH_MAX_DISTANCE+1)})]}).match).toBeNull();
 });
 it(`requires the second closest material to be ${DHASH_MIN_MARGIN}+ bits further`,()=>{
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:flip(2)}),cand({materialId:B,dhash:flip(2+DHASH_MIN_MARGIN)})]}).match?.materialId).toBe(A);
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:flip(2)}),cand({materialId:B,dhash:flip(2+DHASH_MIN_MARGIN-1)})]}).match).toBeNull();
  // The margin counts the next material even when it is beyond the threshold.
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:flip(9)}),cand({materialId:B,dhash:flip(11)})]}).match).toBeNull();
 });
 it('leaves two materials with the same hash without material',()=>{
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:zero}),cand({materialId:B,dhash:zero})]}).match).toBeNull();
 });
 it('ignores candidates without a hash and applies only to images',()=>{
  expect(pickMaterial({...base,kind:'image',dhash:zero,candidates:[cand({materialId:A,dhash:zero}),cand({materialId:B})]}).match?.materialId).toBe(A);
  expect(pickMaterial({...base,kind:'video',dhash:zero,candidates:[cand({materialId:A,dhash:zero})]}).match).toBeNull();
 });
});

describe('pickMaterial · manual and eligibility',()=>{
 it('a valid manual choice wins over every automatic source',()=>{
  const r=pickMaterial({...base,kind:'document',manualMaterialId:C,fileName:'a.pdf',shares:[share({materialId:A})],candidates:[cand({materialId:B,fileName:'a.pdf'}),cand({materialId:C,version:7})]});
  expect(r.match).toEqual({materialId:C,version:7,source:'manual'});
 });
 it('an ineligible or unknown manual choice is ignored and the automatic rules run',()=>{
  for(const bad of [cand({materialId:C,kind:'internal'}),cand({materialId:C,status:'archived'}),cand({materialId:C,deleted:true})])
   expect(pickMaterial({...base,kind:'video',manualMaterialId:C,shares:[share({materialId:A})],candidates:[bad]}).match).toEqual({materialId:A,version:1,source:'share'});
  expect(pickMaterial({...base,kind:'video',manualMaterialId:C,candidates:[]}).match).toBeNull();
 });
 it('never picks archived, deleted or internal materials by name or hash',()=>{
  for(const over of [{kind:'internal'},{status:'archived'},{deleted:true}]){
   expect(pickMaterial({...base,kind:'document',fileName:'a.pdf',candidates:[cand({materialId:A,fileName:'a.pdf',...over})]}).match).toBeNull();
   expect(pickMaterial({...base,kind:'image',dhash:'0000000000000000',candidates:[cand({materialId:A,dhash:'0000000000000000',...over})]}).match).toBeNull();
  }
  expect(eligibleCandidate(cand({materialId:A,kind:'social'}))).toBe(true);
 });
 it('an ineligible lookalike does not block the eligible match',()=>{
  expect(pickMaterial({...base,kind:'document',fileName:'a.pdf',candidates:[cand({materialId:A,fileName:'a.pdf',status:'archived'}),cand({materialId:B,fileName:'a.pdf'})]}).match?.materialId).toBe(B);
 });
 it('without evidence nothing is associated',()=>{
  expect(pickMaterial({...base,kind:'audio'}).match).toBeNull();
 });
});

describe('normalizeMediaName',()=>{
 it('ignores case, accents and repeated spaces but keeps ñ',()=>{
  expect(normalizeMediaName('  Árbol   GRANDE ')).toBe('arbol grande');
  expect(normalizeMediaName('Año')).not.toBe(normalizeMediaName('Ano'));
 });
});

describe('fileStem',()=>{
 it.each([['Folleto.pdf','Folleto'],['video.mp4','video'],['Planilla.xlsx','Planilla'],['Plan 2.5','Plan 2.5'],['Version v.2025','Version v.2025'],['archivo.a','archivo.a'],['nota.abcdef','nota.abcdef'],['sin extension','sin extension'],['doble.tar.gz','doble.tar']])('%s → %s',(name,expected)=>{
  expect(fileStem(name)).toBe(expected);
 });
 it('a decimal in the name never hides the title match',()=>{
  expect(pickMaterial({...base,kind:'document',fileName:'Plan 2.5',candidates:[cand({materialId:A,title:'Plan 2'}),cand({materialId:B,title:'Plan 2.5'})]}).match?.materialId).toBe(B);
 });
});
