import {sql,type Kysely,type RawBuilder,type Transaction} from 'kysely';
import type {DB} from './schema';
import {normalizeSearchSql,phoneSearchSql,instagramSearchSql} from './searchSql';
import {samePhone} from './phoneIdentity';
import {normalizeInstagramUsername} from './instagramChat';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';

/**
 * Spec 111 (D13, §Algoritmo de parecido): similar-business search for «Agregar negocio». A query is classified as a phone, an Instagram
 * profile or a name; phones and Instagram match exactly (score 100), names by pg_trgm similarity over the ñ-preserving normalization.
 * The pure part (classification, normalization, trigram mirror, relation and block decision) is shared with the client; the SQL part runs
 * on the server, over live businesses (not trashed, not merged; archived included).
 */

/** Name similarity (0–100) from which a candidate blocks creation. */
export const DUPLICATE_BLOCK_SCORE=85;
/**
 * Provisional answer to open question 2 of spec 111: a similar name blocks only in the same (normalized) city. Phone or Instagram
 * matches always block. Set to false for «solo nombre».
 */
export const DUPLICATE_BLOCK_REQUIRES_SAME_CITY=true;
/** Maximum candidates returned. */
export const DUPLICATE_CANDIDATE_LIMIT=10;
/** pg_trgm threshold used to prefilter names with the `%` operator (the trigram GIN index of 032). */
export const DUPLICATE_SIMILARITY_THRESHOLD=0.3;

/** How the typed text is searched. */
export type DuplicateQuery={mode:'phone';phone:string}|{mode:'instagram';username:string}|{mode:'name';name:string};

const PHONE_TEXT=/^\+?[\d\s().-]+$/u;
const INSTAGRAM_BARE=/^[a-z0-9._]{3,30}$/i;

/**
 * Step 1 of the algorithm. Phone: 6+ digits in a text made only of phone characters (the same rule as `phoneSearchSql`, so «Hotel 1234567»
 * stays a name). Instagram: starts with `@`, contains `instagram.com/`, or is a bare `a-z0-9._` word of 3–30 characters with a dot or an
 * underscore, and normalizes to a valid username. Anything else is a name.
 */
export function classifyDuplicateQuery({q}:{q:string}):DuplicateQuery {
 const text=q.trim();
 if(PHONE_TEXT.test(text)&&text.replace(/\D/g,'').length>=6)return {mode:'phone',phone:text};
 const looksInstagram=text.startsWith('@')||/instagram\.com\//i.test(text)||(INSTAGRAM_BARE.test(text)&&/[._]/.test(text));
 const username=looksInstagram?normalizeInstagramUsername(text):null;
 return username?{mode:'instagram',username}:{mode:'name',name:text};
}

// Same accent rule as normalizeSearchSql: strip Latin combining marks except U+0303, so ñ stays distinct from n.
const ACCENTS=/[̀-̂̄-ͯ]/gu;
/** JS mirror of `n(x)`: lowercase, accents removed (ñ kept), spaces collapsed and trimmed. */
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
/** Name score (0–100) of two business names: `round(100 * similarity(n(a), n(b)))`. */
export const nameScore=({a,b}:{a:string;b:string}):number=>Math.round(100*trigramSimilarity({a:normalizeDuplicateName({value:a}),b:normalizeDuplicateName({value:b})}));

/** Relation of a candidate to the actor: ya es tuyo, a cargo de otro vendedor, sin responsable, archivado. */
export type DuplicateRelation='mine'|'other'|'unassigned'|'archived';
/** Archived first (it is requested with «Pedir que me lo asignen» even when it keeps an owner), then by responsible. */
export function duplicateRelation({assignedUserEmail,archived,actorEmail}:{assignedUserEmail:string|null;archived:boolean;actorEmail:string}):DuplicateRelation {
 if(archived)return 'archived';
 if(!assignedUserEmail)return 'unassigned';
 return assignedUserEmail===actorEmail?'mine':'other';
}

/** A similar business as the API returns it. `ownerName` only for admins. */
export type DuplicateCandidate={id:string;code:string;name:string;city:string|null;relation:DuplicateRelation;score:number;reason:'name'|'phone'|'instagram';ownerName?:string;doNotContact:boolean};

/** Whether two cities are the same after `n(x)`; an empty city never matches. */
export const sameDuplicateCity=({a,b}:{a:string|null|undefined;b:string|null|undefined}):boolean=>{const x=normalizeDuplicateName({value:a});return !!x&&x===normalizeDuplicateName({value:b});};

/** A candidate blocks on a phone or Instagram match, or with score ≥ 85 (and, while provisional, in the same city as the new business). */
export function isBlockingDuplicate({candidate,city}:{candidate:Pick<DuplicateCandidate,'reason'|'score'|'city'>;city:string|null|undefined}):boolean {
 if(candidate.reason!=='name')return true;
 if(candidate.score<DUPLICATE_BLOCK_SCORE)return false;
 return !DUPLICATE_BLOCK_REQUIRES_SAME_CITY||sameDuplicateCity({a:candidate.city,b:city});
}

/** Message below a disabled «Crear» button. Phone/Instagram name the field; names show the percentage. */
export function duplicateBlockMessage({candidate}:{candidate:Pick<DuplicateCandidate,'name'|'score'|'reason'|'relation'|'doNotContact'>}):string {
 if(candidate.doNotContact&&candidate.reason==='phone')return DNC_DUPLICATE_MESSAGE;
 const ask=candidate.relation==='mine'?'Ya es tuyo: abrilo.':candidate.relation==='other'?'Pedí que te lo pasen.':'Pedí que te lo asignen.';
 const what=candidate.reason==='phone'?'tiene el mismo teléfono':candidate.reason==='instagram'?'tiene el mismo Instagram':`es casi igual (${candidate.score}%)`;
 return `No podés crearlo: “${candidate.name}” ${what}. ${ask}`;
}

/**
 * Block decision over the candidates. `requestable` is false when the blocker is a No contactar business with the same phone (no request
 * button). Admins see the same result but may create anyway (`confirmDuplicate`); the endpoint enforces that.
 */
export function duplicateBlock({candidates,city}:{candidates:readonly DuplicateCandidate[];city:string|null|undefined}):{blocked:boolean;blockReason:string|null;requestable:boolean} {
 const blockers=candidates.filter(candidate=>isBlockingDuplicate({candidate,city}));
 const first=blockers.find(c=>c.doNotContact&&c.reason==='phone')??blockers[0];
 if(!first)return {blocked:false,blockReason:null,requestable:false};
 return {blocked:true,blockReason:duplicateBlockMessage({candidate:first}),requestable:!(first.doNotContact&&first.reason==='phone')};
}

const reasonRank={phone:0,instagram:1,name:2} as const;
/** Union of the three modes: one entry per business (exact matches win over names), by score then id, at most 10. */
export function mergeDuplicateCandidates({candidates}:{candidates:readonly DuplicateCandidate[]}):DuplicateCandidate[] {
 const byId=new Map<string,DuplicateCandidate>();
 for(const c of candidates){const prev=byId.get(c.id);if(!prev||c.score>prev.score||(c.score===prev.score&&reasonRank[c.reason]<reasonRank[prev.reason]))byId.set(c.id,c);}
 return [...byId.values()].sort((a,b)=>b.score-a.score||Number(a.id)-Number(b.id)).slice(0,DUPLICATE_CANDIDATE_LIMIT);
}

type Executor=Kysely<DB>|Transaction<DB>;
type Row={id:string;nombre:string;ciudad:string|null;assignedUserEmail:string|null;archivedAt:Date|null;doNotContact:boolean;ownerName:string|null;telefono:string|null;whatsapp:string|null;perfilInstagram:string|null;contactPhones:(string|null)[]|null;score:number|null};
const collapsed=(value:RawBuilder<string>)=>sql<string>`regexp_replace(btrim(${normalizeSearchSql(value)}),'\\s+',' ','g')`;

async function candidateRows(executor:Executor,where:RawBuilder<boolean>,score:RawBuilder<number>):Promise<Row[]> {
 return (await sql<Row>`SELECT a.id,a.nombre,a.ciudad,a.assigned_user_email,a.archived_at,a.do_not_contact,u.display_name AS owner_name,a.telefono,a.whatsapp,a.perfil_instagram,
  (SELECT array_agg(c.phone) FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL) AS contact_phones,${score} AS score
  FROM crm_accounts a LEFT JOIN users u ON u.email=a.assigned_user_email
  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND ${where}
  ORDER BY score DESC NULLS LAST,a.id LIMIT 50`.execute(executor)).rows;
}

/** Name candidates: `n(nombre) % n(q)` (trigram index of 032), scored with `round(100*similarity(...))` over the space-collapsed names. */
async function nameCandidates(executor:Executor,name:string):Promise<Row[]> {
 await sql`SELECT set_config('pg_trgm.similarity_threshold',${String(DUPLICATE_SIMILARITY_THRESHOLD)},true)`.execute(executor);
 const typed=sql<string>`${name}`;
 return candidateRows(executor,sql<boolean>`${normalizeSearchSql(sql<string>`a.nombre`)} % ${normalizeSearchSql(typed)}`,
  sql<number>`round(100*similarity(${collapsed(sql<string>`a.nombre`)},${collapsed(typed)}))::int`);
}

/** Phone candidates by digits (`phoneSearchSql`) on the business phones and its persons, confirmed with `samePhone`. */
async function phoneCandidates(executor:Executor,phone:string):Promise<Row[]> {
 const parts=[phoneSearchSql('a.telefono',phone),phoneSearchSql('a.whatsapp',phone)].filter((p):p is RawBuilder<boolean>=>p!==null);
 const person=phoneSearchSql('c.phone',phone);
 if(!parts.length||!person)return [];
 const rows=await candidateRows(executor,sql<boolean>`(${sql.join(parts,sql` or `)} or exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${person}))`,sql<number>`100`);
 return rows.filter(r=>[r.telefono,r.whatsapp,...(r.contactPhones??[])].some(stored=>samePhone({a:stored,b:phone})));
}

/** Instagram candidates: the stored profile normalizes to exactly the same username. */
async function instagramCandidates(executor:Executor,username:string):Promise<Row[]> {
 const match=instagramSearchSql('a.perfil_instagram',username);
 if(!match)return [];
 return (await candidateRows(executor,match,sql<number>`100`)).filter(r=>normalizeInstagramUsername(r.perfilInstagram)===username);
}

const toCandidate=(row:Row,reason:DuplicateCandidate['reason'],actor:{email:string;role:'admin'|'user'}):DuplicateCandidate=>({
 id:String(row.id),code:`H${row.id}`,name:row.nombre,city:row.ciudad,
 relation:duplicateRelation({assignedUserEmail:row.assignedUserEmail,archived:!!row.archivedAt,actorEmail:actor.email}),
 score:reason==='name'?Number(row.score??0):100,reason,doNotContact:row.doNotContact,
 ...(actor.role==='admin'&&row.ownerName?{ownerName:row.ownerName}:{}),
});

/**
 * Similar businesses for the given search pieces (any of name, phones, Instagram): one query per mode, merged with
 * `mergeDuplicateCandidates`. The «Agregar negocio» search passes the classified query; creation passes the final name, phone, WhatsApp
 * and Instagram (step 7). Must run inside a transaction for the trigram threshold to stay local.
 */
export async function findSimilarBusinesses(executor:Executor,{name,phones=[],instagram,actor}:{name?:string|null;phones?:readonly (string|null|undefined)[];instagram?:string|null;actor:{email:string;role:'admin'|'user'}}):Promise<DuplicateCandidate[]> {
 const out:DuplicateCandidate[]=[];
 if(name?.trim())out.push(...(await nameCandidates(executor,name.trim())).map(r=>toCandidate(r,'name',actor)));
 for(const phone of new Set(phones.map(p=>p?.trim()).filter((p):p is string=>!!p)))out.push(...(await phoneCandidates(executor,phone)).map(r=>toCandidate(r,'phone',actor)));
 const username=normalizeInstagramUsername(instagram);
 if(username)out.push(...(await instagramCandidates(executor,username)).map(r=>toCandidate(r,'instagram',actor)));
 return mergeDuplicateCandidates({candidates:out});
}

/** Search entry for the «Agregar negocio» box: classifies `q` and searches only that mode. */
export async function searchSimilarBusinesses(executor:Executor,{q,actor}:{q:string;actor:{email:string;role:'admin'|'user'}}):Promise<DuplicateCandidate[]> {
 const query=classifyDuplicateQuery({q});
 return findSimilarBusinesses(executor,query.mode==='phone'?{phones:[query.phone],actor}:query.mode==='instagram'?{instagram:query.username,actor}:{name:query.name,actor});
}
