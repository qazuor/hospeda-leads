import {normalizeInstagramUsername} from './instagramChat';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';

/**
 * Spec 111 (D13, §Algoritmo de parecido): the pure part of the similar-business check of «Agregar negocio», shared by the server
 * (`businessDuplicates.ts`, which adds the SQL) and the client. Free of server imports (kysely, session) so the `*.schema.ts` files and the
 * screens can use it without pulling server code into the bundle.
 *
 * Owner decision of 2026-12-02 (open question 2): phone, WhatsApp, Instagram and email matches block in any city; a name blocks only when
 * its `nameSimilarityScore` reaches `NAME_BLOCK_SCORE` and the business is in the same normalized city. That score is what the screen
 * shows as «NN% parecido»; trigram similarity only prefilters and orders rows in SQL.
 */

/** A similar name blocks only in the same (normalized) city (owner decision, spec 111 open question 2). Exact matches block in any city. */
export const DUPLICATE_BLOCK_REQUIRES_SAME_CITY=true;
/** Maximum candidates returned. */
export const DUPLICATE_CANDIDATE_LIMIT=10;
/** pg_trgm threshold used to prefilter names with the `%` operator (the trigram GIN index of 032). */
export const DUPLICATE_SIMILARITY_THRESHOLD=0.3;
/** Words ignored by the word-by-word name comparison. */
export const DUPLICATE_NAME_STOPWORDS:ReadonlySet<string>=new Set(['de','del','la','las','el','los','y','e']);
/** Shortest word that may match another one as its abbreviation or prefix («cab» ~ «cabañas»). */
export const DUPLICATE_PREFIX_MIN_LENGTH=3;

/** How the typed text is searched. */
export type DuplicateQuery={mode:'phone';phone:string}|{mode:'instagram';username:string}|{mode:'email';email:string}|{mode:'name';name:string};

const PHONE_TEXT=/^\+?[\d\s().-]+$/u;
const INSTAGRAM_BARE=/^[a-z0-9._]{3,30}$/i;
const EMAIL_TEXT=/^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/**
 * Step 1 of the algorithm. Phone: 6+ digits in a text made only of phone characters (the same rule as `phoneSearchSql`, so «Hotel 1234567»
 * stays a name). Email: `user@domain.tld`. Instagram: starts with `@`, contains `instagram.com/`, or is a bare `a-z0-9._` word of 3–30
 * characters with a dot or an underscore, and normalizes to a valid username. Anything else is a name.
 */
export function classifyDuplicateQuery({q}:{q:string}):DuplicateQuery {
 const text=q.trim();
 if(PHONE_TEXT.test(text)&&text.replace(/\D/g,'').length>=6)return {mode:'phone',phone:text};
 if(EMAIL_TEXT.test(text))return {mode:'email',email:text.toLowerCase()};
 const looksInstagram=text.startsWith('@')||/instagram\.com\//i.test(text)||(INSTAGRAM_BARE.test(text)&&/[._]/.test(text));
 const username=looksInstagram?normalizeInstagramUsername(text):null;
 return username?{mode:'instagram',username}:{mode:'name',name:text};
}

// Same accent rule as normalizeSearchSql: strip Latin combining marks except U+0303, so ñ stays distinct from n.
const ACCENTS=/[̀-̂̄-ͯ]/gu;
/** JS mirror of `n(x)`: lowercase, accents removed (ñ kept), spaces collapsed and trimmed. Used for the trigram score and the city. */
export function normalizeDuplicateName({value}:{value:string|null|undefined}):string {
 return (value??'').toLowerCase().normalize('NFD').replace(ACCENTS,'').normalize('NFC').replace(/\s+/gu,' ').trim();
}

const trigrams=(text:string):Set<string>=>{
 const set=new Set<string>();
 for(const word of text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)){const padded=`  ${word} `;for(let i=0;i+3<=padded.length;i++)set.add(padded.slice(i,i+3));}
 return set;
};
/** JS mirror of pg_trgm `similarity` (words padded with two leading and one trailing space; shared / distinct trigrams). */
export function trigramSimilarity({a,b}:{a:string;b:string}):number {
 const x=trigrams(a),y=trigrams(b);
 if(!x.size||!y.size)return 0;
 let shared=0;for(const t of x)if(y.has(t))shared++;
 return shared/(x.size+y.size-shared);
}
/** Trigram score (0–100) of two names, `round(100 * similarity(n(a), n(b)))`: JS mirror of the SQL prefilter/ordering helper. Not shown and never blocks. */
export const nameScore=({a,b}:{a:string;b:string}):number=>Math.round(100*trigramSimilarity({a:normalizeDuplicateName({value:a}),b:normalizeDuplicateName({value:b})}));

/**
 * Significant words of a business name for the word-by-word comparison: lowercase, every accent removed and ñ ≈ n (only here: the
 * general search keeps ñ ≠ n), split on anything that is not a letter or a digit, stopwords dropped.
 */
export function duplicateNameWords({value}:{value:string|null|undefined}):string[] {
 return (value??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').split(/[^\p{L}\p{N}]+/u).filter(word=>word&&!DUPLICATE_NAME_STOPWORDS.has(word));
}

/** Optimal string alignment distance (Levenshtein plus adjacent transpositions). */
export function editDistance({a,b}:{a:string;b:string}):number {
 const rows=Array.from({length:a.length+1},(_,i)=>Array.from({length:b.length+1},(_,j)=>i===0?j:j===0?i:0));
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
  const cost=a[i-1]===b[j-1]?0:1;
  let best=Math.min(rows[i-1]![j]!+1,rows[i]![j-1]!+1,rows[i-1]![j-1]!+cost);
  if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])best=Math.min(best,rows[i-2]![j-2]!+1);
  rows[i]![j]=best;
 }
 return rows[a.length]![b.length]!;
}

/** Typos allowed between two words, by the length of the shorter one: none up to 3 letters, 1 up to 6, 2 from 7. */
export const typoBudget=({length}:{length:number}):number=>length<=3?0:length<=6?1:2;

/** Name score (0–100) from which a «casi igual» name blocks in the same city. The single knob of the name rule; the owner tunes it. */
export const NAME_BLOCK_SCORE=85;
/** Score of a word that is an abbreviation or prefix of the other («cab» ~ «cabañas»). */
export const NAME_PREFIX_WORD_SCORE=90;
/** Points taken off per extra word of the longer name (at most `NAME_EXTRA_WORDS_MAX_PENALTY`): containment scores high, below an exact match. */
export const NAME_EXTRA_WORD_PENALTY=5;
/** Cap of the extra-words penalty. */
export const NAME_EXTRA_WORDS_MAX_PENALTY=20;

/**
 * Similarity (0–100) of two normalized words: equal 100; abbreviation/prefix of 3+ letters 90; a small typo (within `typoBudget`)
 * `100 × (1 − distance / longer length)`, so the same typo costs less in a longer word; anything else 0. A word with a digit only matches
 * the same word: «Cabañas 2» is not «Cabañas 3», nor «Hotel 2000» «Hotel 2001».
 */
export function wordSimilarity({a,b}:{a:string;b:string}):number {
 if(a===b)return 100;
 if(/\p{N}/u.test(a)||/\p{N}/u.test(b))return 0;
 const [short,long]=a.length<=b.length?[a,b]:[b,a];
 if(short.length>=DUPLICATE_PREFIX_MIN_LENGTH&&long.startsWith(short))return NAME_PREFIX_WORD_SCORE;
 // The edit distance is at least the length difference: skip it when no typo budget can cover that (also bounds the cost).
 if(long.length-short.length>typoBudget({length:short.length}))return 0;
 const distance=editDistance({a,b});
 return distance<=typoBudget({length:short.length})?Math.round(100*(1-distance/long.length)):0;
}

/**
 * Best total `wordSimilarity` pairing each word of `few` with a distinct word of `many`. The word similarities are computed once
 * (at most MAX_NAME_WORDS² edit distances) and the pairing search is memoized over the used words, so the cost stays bounded.
 */
const bestPairing=({few,many}:{few:readonly string[];many:readonly string[]}):number=>{
 const scores=few.map(a=>many.map(b=>wordSimilarity({a,b})));
 const memo=new Map<number,number>();
 const best=(i:number,used:number):number=>{
  if(i===few.length)return 0;
  const key=i*(1<<many.length)+used;
  const cached=memo.get(key);
  if(cached!==undefined)return cached;
  let top=0;
  for(let j=0;j<many.length;j++)if(!(used&(1<<j)))top=Math.max(top,scores[i]![j]!+best(i+1,used|(1<<j)));
  memo.set(key,top);
  return top;
 };
 return best(0,0);
};
/** Words compared per name (more are ignored): keeps the pairing search small. */
const MAX_NAME_WORDS=8;
/** Characters compared per word (longer words are cut): bounds each edit distance. */
const MAX_WORD_LENGTH=30;

/**
 * Name similarity score (0–100, owner decision 2026-12-02): significant words (`duplicateNameWords`) of the shorter name paired with
 * distinct words of the other in any order, averaging their `wordSimilarity`, minus `NAME_EXTRA_WORD_PENALTY` per extra word of the longer
 * name (capped). A one-word name only scores against another one-word name (else 0), so a generic name («Cabañas», «Camping») does not
 * block every «Cabañas …» of the city. A name with no significant word scores 0. Blocks in the same city from `NAME_BLOCK_SCORE`.
 */
export function nameSimilarityScore({a,b}:{a:string|null|undefined;b:string|null|undefined}):number {
 const words=(value:string|null|undefined)=>duplicateNameWords({value}).slice(0,MAX_NAME_WORDS).map(word=>word.slice(0,MAX_WORD_LENGTH));
 const x=words(a),y=words(b);
 if(!x.length||!y.length)return 0;
 const [few,many]=x.length<=y.length?[x,y]:[y,x];
 if(few.length===1&&many.length>1)return 0;
 const average=bestPairing({few,many})/few.length;
 return Math.max(0,Math.round(average-Math.min(NAME_EXTRA_WORDS_MAX_PENALTY,NAME_EXTRA_WORD_PENALTY*(many.length-few.length))));
}

/** «Nombre casi igual»: `nameSimilarityScore ≥ NAME_BLOCK_SCORE`. */
export const businessNamesMatch=({a,b}:{a:string|null|undefined;b:string|null|undefined}):boolean=>nameSimilarityScore({a,b})>=NAME_BLOCK_SCORE;

/** Relation of a candidate to the actor: ya es tuyo, a cargo de otro vendedor, sin responsable, archivado. */
export type DuplicateRelation='mine'|'other'|'unassigned'|'archived';
/** Archived first (it is requested with «Pedir que me lo asignen» even when it keeps an owner), then by responsible. */
export function duplicateRelation({assignedUserEmail,archived,actorEmail}:{assignedUserEmail:string|null;archived:boolean;actorEmail:string}):DuplicateRelation {
 if(archived)return 'archived';
 if(!assignedUserEmail)return 'unassigned';
 return assignedUserEmail===actorEmail?'mine':'other';
}

/** What an existing business shares with the new one. `name`: similar name (blocks only when `nameMatch` and in the same city). */
export type DuplicateReason='name'|'phone'|'whatsapp'|'instagram'|'email';
/**
 * A similar business as the API returns it. `score`: 100 for an exact match, the `nameSimilarityScore` for a name (shown as «NN% parecido»).
 * `nameMatch`: that name score reaches `NAME_BLOCK_SCORE`. `ownerName` only for admins. `via`: the value matched a field of the business
 * itself or the phone/email of one of its persons (a person match never becomes a pair in the admin «Duplicados»).
 */
export type DuplicateCandidate={id:string;code:string;name:string;city:string|null;relation:DuplicateRelation;score:number;reason:DuplicateReason;nameMatch:boolean;ownerName?:string;doNotContact:boolean;via:DuplicateVia};
/** Where the matched value is stored: a business field or one of its persons. */
export type DuplicateVia='business'|'person';

/** A No contactar business that shares a phone or WhatsApp line: it blocks with the No contactar message and offers no request or escape. */
export const isDncPhoneMatch=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'doNotContact'>}):boolean=>candidate.doNotContact&&(candidate.reason==='phone'||candidate.reason==='whatsapp');

/** Whether two cities are the same after `n(x)`; an empty city never matches. */
export const sameDuplicateCity=({a,b}:{a:string|null|undefined;b:string|null|undefined}):boolean=>{const x=normalizeDuplicateName({value:a});return !!x&&x===normalizeDuplicateName({value:b});};

/** A candidate blocks on a phone, WhatsApp, Instagram or email match, or with a «casi igual» name in the same city as the new business. */
export function isBlockingDuplicate({candidate,city}:{candidate:Pick<DuplicateCandidate,'reason'|'nameMatch'|'city'>;city:string|null|undefined}):boolean {
 if(candidate.reason!=='name')return true;
 if(!candidate.nameMatch)return false;
 return !DUPLICATE_BLOCK_REQUIRES_SAME_CITY||sameDuplicateCity({a:candidate.city,b:city});
}

/** What matched, as the block message says it: «tiene el mismo teléfono», «tiene un nombre casi igual en la misma ciudad»… */
export const duplicateReasonText=({reason}:{reason:DuplicateReason}):string=>({
 phone:'tiene el mismo teléfono',whatsapp:'tiene el mismo WhatsApp',instagram:'tiene el mismo Instagram',email:'tiene el mismo email',name:'tiene un nombre casi igual en la misma ciudad',
} as const)[reason];

/**
 * Message of a block: which business (name, code, city) and what matched, then what the seller can do. Never names the other seller.
 * A No contactar business with the same phone or WhatsApp keeps the No contactar message.
 */
export function duplicateBlockMessage({candidate}:{candidate:Pick<DuplicateCandidate,'name'|'code'|'city'|'reason'|'relation'|'doNotContact'>}):string {
 if(isDncPhoneMatch({candidate}))return DNC_DUPLICATE_MESSAGE;
 const ask=candidate.relation==='mine'?'Ya es tuyo: abrilo.':candidate.relation==='other'?'Si es el mismo, pedí que te lo pasen.':'Si es el mismo, pedí que te lo asignen.';
 const where=[candidate.code,candidate.city].filter(Boolean).join(', ');
 return `No podés crearlo: “${candidate.name}” (${where}) ${duplicateReasonText({reason:candidate.reason})}. ${ask}`;
}

/** Result of the block decision. `blocker`: the business the message talks about. `confirmable`: a seller may create anyway (`ownDuplicateOnly`). */
export type DuplicateBlock={blocked:boolean;blockReason:string|null;requestable:boolean;blocker:DuplicateCandidate|null;confirmable:boolean};

/**
 * Owner decision «opción 4» (2026-12-03): a seller may create anyway, after confirming, only when every blocking match is a contact match
 * (phone, WhatsApp, Instagram or email) with one of her own active businesses (`relation 'mine'`, so not archived) that is not No contactar.
 * A name+city blocker, or any blocker of another seller, unassigned, archived or No contactar, keeps the block.
 */
export const ownDuplicateOnly=({blockers}:{blockers:readonly Pick<DuplicateCandidate,'reason'|'relation'|'doNotContact'>[]}):boolean=>
 blockers.length>0&&blockers.every(c=>c.reason!=='name'&&c.relation==='mine'&&!c.doNotContact);

/** «H12 · Hotel Sol»: how the own-business confirmation names a business. */
const codeAndName=(c:Pick<DuplicateCandidate,'code'|'name'>):string=>`${c.code} · ${c.name}`;
/** «a», «a y b», «a, b y c». */
const joinList=(items:readonly string[]):string=>items.length<2?items.join(''):`${items.slice(0,-1).join(', ')} y ${items[items.length-1]}`;

/** Message of the own-business confirmation: «Este dato ya está en tu negocio H12 · X. ¿Es otro negocio tuyo?» (button «Crear igual»). */
export function ownDuplicateMessage({blockers}:{blockers:readonly Pick<DuplicateCandidate,'id'|'code'|'name'>[]}):string {
 const unique=[...new Map(blockers.map(c=>[c.id,c])).values()];
 return unique.length===1?`Este dato ya está en tu negocio ${codeAndName(unique[0]!)}. ¿Es otro negocio tuyo?`:`Estos datos ya están en tus negocios ${joinList(unique.map(codeAndName))}. ¿Es otro negocio tuyo?`;
}

/**
 * Block decision over the candidates. `requestable` is false when the blocker is a No contactar business with the same phone or WhatsApp (no request
 * and no «Es otro negocio» escape). Admins see the same result but may create anyway (`confirmDuplicate`); the endpoint enforces that. A seller
 * (`admin` false) whose blockers are all her own active businesses (`ownDuplicateOnly`) gets the own-business message and `confirmable`.
 */
export function duplicateBlock({candidates,city,admin=false,failClosed=false}:{candidates:readonly DuplicateCandidate[];city:string|null|undefined;admin?:boolean;/** The conflict check reached its cap: never confirmable. */failClosed?:boolean}):DuplicateBlock {
 const blockers=candidates.filter(candidate=>isBlockingDuplicate({candidate,city}));
 const first=blockers.find(candidate=>isDncPhoneMatch({candidate}))??blockers[0];
 if(!first)return {blocked:false,blockReason:null,requestable:false,blocker:null,confirmable:false};
 if(!admin&&!failClosed&&ownDuplicateOnly({blockers}))return {blocked:true,blockReason:ownDuplicateMessage({blockers}),requestable:false,blocker:first,confirmable:true};
 return {blocked:true,blockReason:duplicateBlockMessage({candidate:first}),requestable:!isDncPhoneMatch({candidate:first}),blocker:first,confirmable:false};
}

const reasonRank:Readonly<Record<DuplicateReason,number>>={phone:0,whatsapp:1,instagram:2,email:3,name:4};
/**
 * Order of a candidate in the list: blockers first (a No contactar phone/WhatsApp before the rest, like `duplicateBlock`), then the other
 * strong matches (exact or «casi igual» in another city), then the merely similar.
 */
const listRank=({candidate,city}:{candidate:DuplicateCandidate;city:string|null|undefined}):number=>
 isBlockingDuplicate({candidate,city})?(isDncPhoneMatch({candidate})?3:2):candidate.reason!=='name'||candidate.nameMatch?1:0;

/** One entry per business: an exact match wins over a name, the higher score over the lower. */
export function dedupeDuplicateCandidates({candidates}:{candidates:readonly DuplicateCandidate[]}):DuplicateCandidate[] {
 const byId=new Map<string,DuplicateCandidate>();
 for(const c of candidates){const prev=byId.get(c.id);if(!prev||c.score>prev.score||(c.score===prev.score&&reasonRank[c.reason]<reasonRank[prev.reason]))byId.set(c.id,c);}
 return [...byId.values()];
}

/**
 * Union of the modes: one entry per business, blockers for `city` first (so the limit never cuts one), then the other strong matches,
 * then by score and id, at most 10. Without a city only exact matches block, and «casi igual» names still rank above similar ones.
 */
export function mergeDuplicateCandidates({candidates,city}:{candidates:readonly DuplicateCandidate[];city?:string|null}):DuplicateCandidate[] {
 return dedupeDuplicateCandidates({candidates}).sort((a,b)=>listRank({candidate:b,city})-listRank({candidate:a,city})||b.score-a.score||Number(a.id)-Number(b.id)).slice(0,DUPLICATE_CANDIDATE_LIMIT);
}

/**
 * The list and the block decision of a search: the block is decided over every candidate found, before the list is cut to 10, and the
 * business the block message talks about is always in the returned list.
 */
export function similarBusinessesResult({candidates,city,admin=false,failClosed=false}:{candidates:readonly DuplicateCandidate[];city:string|null|undefined;/** See `duplicateBlock`. */failClosed?:boolean;/** The actor is an admin: no own-business confirmation (she may create anyway). */admin?:boolean}):{candidates:DuplicateCandidate[];block:DuplicateBlock} {
 const block=duplicateBlock({candidates:dedupeDuplicateCandidates({candidates}),city,admin,failClosed});
 const list=mergeDuplicateCandidates({candidates,city});
 const blocker=block.blocker;
 if(blocker&&!list.some(c=>c.id===blocker.id))list.splice(Math.min(list.length,DUPLICATE_CANDIDATE_LIMIT-1),1,blocker);
 return {candidates:list,block};
}

/**
 * Review of bc0f83ee: comparable form of a contact field for «did the edit change it?»: email without case, phones by their digits,
 * Instagram by its username. Null when empty.
 */
export function duplicateFieldKey({key,value}:{key:'telefono'|'whatsapp'|'email'|'perfilInstagram';value:string|null|undefined}):string|null {
 const text=value?.trim();if(!text)return null;
 if(key==='email')return text.toLowerCase();
 if(key==='perfilInstagram')return normalizeInstagramUsername(text)??text.toLowerCase();
 return text.replace(/\D/g,'')||text;
}

/** Seller message when an edited contact field belongs to a No contactar business: it cannot be saved, and an admin can review it. */
export const EDIT_DNC_DUPLICATE_MESSAGE='No podés guardar ese dato: es de un negocio que pidió no ser contactado, así que no se puede agregar. Si creés que es un error, avisale a un admin para que lo revise.';

/** Seller message when the conflict check reached its cap: it fails closed and an admin reviews it. */
export const EDIT_TOO_MANY_MESSAGE='Ese dato está en demasiados negocios para revisarlo desde acá. Avisale a un admin para que lo revise.';

/**
 * Result of the duplicate check of a record edit. `candidates`: the other businesses that now share a value (No contactar first, then
 * other people's, at most 10). `blocked`: the save needs a confirmation (`confirmDuplicate`) or is refused. `confirmable`: the actor may
 * confirm and save anyway. The decision is taken over every match given, before the list is cut.
 */
export type EditDuplicateBlock={blocked:boolean;confirmable:boolean;blockReason:string|null;candidates:DuplicateCandidate[]};

/** What matched in an edit, saying when it is a person of that business: «tiene una persona con el mismo teléfono». */
const editReasonText=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'via'>}):string=>
 candidate.via==='person'?(candidate.reason==='email'?'tiene una persona con el mismo email':'tiene una persona con el mismo teléfono'):duplicateReasonText({reason:candidate.reason});

/**
 * Owner decision «opción 4» (2026-12-03): an edit that makes the phone, WhatsApp, Instagram or email equal to another live business warns
 * and can be saved anyway (`confirmDuplicate`) by a seller or an admin. Only a No contactar match refuses a seller (not confirmable); an
 * admin may still save it. Names never count and the edited business itself is ignored. The copy promises the admin «Duplicados» review
 * only when every match is a business field and none of the pairs was already marked «No son duplicados» (`reviewedIds`), because only
 * those become a pair there. The message never names other people. `dncConfirmable` (default: `admin`; spec 112, MCP) set to false makes a
 * No contactar match never confirmable, for an admin too. It never widens: a seller cannot confirm a No contactar match whatever it says.
 */
export function editDuplicateBlock({candidates,accountId,admin,dncConfirmable=admin,reviewedIds=new Set<string>(),failClosed=false}:{candidates:readonly DuplicateCandidate[];accountId:string;admin:boolean;/** An admin may confirm a No contactar match (the app); false in the MCP. */dncConfirmable?:boolean;/** The No contactar check reached its cap: a seller cannot confirm (review of 497e30c9). */failClosed?:boolean;/** Businesses already marked «No son duplicados» with the edited one. */reviewedIds?:ReadonlySet<string>}):EditDuplicateBlock {
 const all=dedupeDuplicateCandidates({candidates:candidates.filter(c=>c.id!==accountId&&c.reason!=='name')}).sort((a,b)=>Number(b.doNotContact)-Number(a.doNotContact)||Number(b.relation!=='mine')-Number(a.relation!=='mine')||reasonRank[a.reason]-reasonRank[b.reason]||Number(a.id)-Number(b.id));
 const first=all[0];
 if(!first)return {blocked:false,confirmable:false,blockReason:null,candidates:[]};
 const matches=all.slice(0,DUPLICATE_CANDIDATE_LIMIT);
 const where=`“${first.name}” (${[first.code,first.city].filter(Boolean).join(', ')})`;
 if(!admin&&failClosed)return {blocked:true,confirmable:false,blockReason:EDIT_TOO_MANY_MESSAGE,candidates:matches};
 if(all.some(c=>c.doNotContact)){
  if(!admin)return {blocked:true,confirmable:false,blockReason:EDIT_DNC_DUPLICATE_MESSAGE,candidates:matches};
  if(!dncConfirmable)return {blocked:true,confirmable:false,blockReason:`${where} pidió no ser contactado y ${editReasonText({candidate:first})}. Ese dato no se puede guardar desde acá.`,candidates:matches};
  return {blocked:true,confirmable:true,blockReason:`${where} pidió no ser contactado y ${editReasonText({candidate:first})}. Guardalo igual solo si son negocios distintos.`,candidates:matches};
 }
 const what=`${where} ${editReasonText({candidate:first})}`;
 const reviewed=all.every(c=>c.via==='business'&&!reviewedIds.has(c.id));
 const message=admin
  ?`${what}. Revisá el dato o guardalo igual si son negocios distintos${reviewed?': queda para revisar en Duplicados':''}.`
  :`${what}. Si son negocios distintos, podés guardarlo igual${reviewed?': un admin lo va a revisar en Duplicados':''}.`;
 return {blocked:true,confirmable:true,blockReason:message,candidates:matches};
}
