import {sql,type Kysely,type RawBuilder,type Transaction} from 'kysely';
import type {DB} from './schema';
import {normalizeSearchSql,phoneSearchSql,instagramSearchSql} from './searchSql';
import {samePhone} from './phoneIdentity';
import {normalizeInstagramUsername} from './instagramChat';
import {classifyDuplicateQuery,NAME_BLOCK_SCORE,nameSimilarityScore,duplicateNameWords,duplicateRelation,DUPLICATE_SIMILARITY_THRESHOLD,similarBusinessesResult,type DuplicateBlock,type DuplicateCandidate,type DuplicateReason,type DuplicateVia} from './businessDuplicateMatch';

export * from './businessDuplicateMatch';

/**
 * Spec 111 (D13, §Algoritmo de parecido): similar-business search for «Agregar negocio», server side. A query is classified as a phone,
 * an email, an Instagram profile or a name; phones, emails and Instagram match exactly (score 100), names are prefiltered by pg_trgm
 * similarity over the ñ-preserving normalization or by their normalized words, and `nameSimilarityScore` scores them. The pure
 * part lives in `businessDuplicateMatch.ts` (shared with the client) and is re-exported here. Runs over live businesses (not trashed,
 * not merged; archived included).
 */

type Executor=Kysely<DB>|Transaction<DB>;
type Row={id:string;nombre:string;ciudad:string|null;assignedUserEmail:string|null;archivedAt:Date|null;doNotContact:boolean;ownerName:string|null;telefono:string|null;whatsapp:string|null;perfilInstagram:string|null;email:string|null;contactPhones:(string|null)[]|null;score:number|null};
/**
 * Which rows a query reads. `actorEmail` puts No contactar rows, then other people's and archived ones, first among equal scores, so a
 * truncated list keeps them. `only` narrows the rows (the conflict check) and `limit: null` reads every row (also the conflict check).
 */
type Scope={actorEmail:string|null;limit:number|null;only?:RawBuilder<boolean>};
const LISTED:Scope={actorEmail:null,limit:50};
const collapsed=(value:RawBuilder<string>)=>sql<string>`regexp_replace(btrim(${normalizeSearchSql(value)}),'\\s+',' ','g')`;

/**
 * Up to `scope.limit` rows (50 for lists; every row for the conflict check), by `rank` (same city, matching words) then `score`: the SQL
 * cut never drops a same-city name before a similar one. Among equal scores No contactar rows come first, then (with an actor) rows of
 * other people or archived, so the rows that block are never the ones cut.
 */
async function candidateRows(executor:Executor,where:RawBuilder<boolean>,score:RawBuilder<number>,rank:RawBuilder<number>=sql<number>`0::int`,scope:Scope=LISTED):Promise<Row[]> {
 const foreign=scope.actorEmail?sql<number>`(a.archived_at IS NOT NULL OR a.assigned_user_email IS DISTINCT FROM ${scope.actorEmail})::int`:sql<number>`0::int`;
 return (await sql<Row>`SELECT a.id,a.nombre,a.ciudad,a.assigned_user_email,a.archived_at,a.do_not_contact,u.display_name AS owner_name,a.telefono,a.whatsapp,a.perfil_instagram,a.email,
  (SELECT array_agg(c.phone) FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL) AS contact_phones,${score} AS score
  FROM crm_accounts a LEFT JOIN users u ON u.email=a.assigned_user_email
  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND ${where}${scope.only?sql` AND ${scope.only}`:sql``}
  ORDER BY ${rank} DESC,score DESC NULLS LAST,a.do_not_contact DESC,${foreign} DESC,a.id${scope.limit===null?sql``:sql` LIMIT ${scope.limit}`}`.execute(executor)).rows;
}

/** Leading letters of a typed word that the word prefilter looks for at the start of a stored word (the whole word when shorter). */
const WORD_PREFIX=3;
/** 1 when the business is in the same normalized city as the new one (`sameDuplicateCity` in SQL), else 0. No city: always 0. */
const sameCitySql=(city:string|null|undefined):RawBuilder<number>=>city?.trim()?sql<number>`(${collapsed(sql<string>`a.ciudad`)}=${collapsed(sql<string>`${city}`)})::int`:sql<number>`0::int`;
/**
 * Name candidates, two prefilters merged: `n(nombre) % n(q)` (trigram index of 032) and, so typos, abbreviations and word order are not
 * missed, any significant typed word's first 3 letters at the start of a word of the ñ ≈ n normalized name (the matcher only needs the
 * words of the shorter name, so one shared prefix is enough to be a candidate). Same-city rows come first and the word prefilter ranks by
 * how many prefixes match. The trigram `score` only orders rows here; `nameSimilarityScore` gives the candidate its score afterwards.
 */
async function nameCandidates(executor:Executor,name:string,city:string|null|undefined):Promise<Row[]> {
 await sql`SELECT set_config('pg_trgm.similarity_threshold',${String(DUPLICATE_SIMILARITY_THRESHOLD)},true)`.execute(executor);
 const typed=sql<string>`${name}`;
 const score=sql<number>`round(100*similarity(${collapsed(sql<string>`a.nombre`)},${collapsed(typed)}))::int`;
 const sameCity=sameCitySql(city);
 const trigram=await candidateRows(executor,sql<boolean>`${normalizeSearchSql(sql<string>`a.nombre`)} % ${normalizeSearchSql(typed)}`,score,sameCity);
 const prefixes=[...new Set(duplicateNameWords({value:name}).map(w=>w.slice(0,WORD_PREFIX)))];
 if(!prefixes.length)return trigram;
 const folded=sql<string>`translate(${normalizeSearchSql(sql<string>`a.nombre`)},'ñ','n')`;
 const hits=prefixes.map(prefix=>sql<boolean>`${folded} ~ ${'(^|[^[:alnum:]])'+prefix}`);
 const byWords=await candidateRows(executor,sql<boolean>`(${sql.join(hits,sql` or `)})`,score,sql<number>`${sameCity}*100+(${sql.join(hits.map(hit=>sql`(${hit})::int`),sql` + `)})`);
 const seen=new Set(trigram.map(r=>String(r.id)));
 return [...trigram,...byWords.filter(r=>!seen.has(String(r.id)))];
}

type Hit={row:Row;reason:DuplicateReason;via:DuplicateVia};
/** Phone candidates by digits (`phoneSearchSql`) on the business phones and its persons, confirmed with `samePhone`. */
async function phoneCandidates(executor:Executor,phone:string,scope:Scope=LISTED):Promise<Hit[]> {
 const parts=[phoneSearchSql('a.telefono',phone),phoneSearchSql('a.whatsapp',phone)].filter((p):p is RawBuilder<boolean>=>p!==null);
 const person=phoneSearchSql('c.phone',phone);
 if(!parts.length||!person)return [];
 const rows=await candidateRows(executor,sql<boolean>`(${sql.join(parts,sql` or `)} or exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${person}))`,sql<number>`100`,undefined,scope);
 // «Mismo WhatsApp» only when the business WhatsApp is the only stored line that matches; the business phone and persons say «teléfono».
 return rows.flatMap((row):Hit[]=>{
  const same=(stored:string|null)=>samePhone({a:stored,b:phone});
  if(same(row.telefono))return [{row,reason:'phone',via:'business'}];
  if(same(row.whatsapp))return [{row,reason:'whatsapp',via:'business'}];
  return (row.contactPhones??[]).some(same)?[{row,reason:'phone',via:'person'}]:[];
 });
}

/** Instagram candidates: the stored profile normalizes to exactly the same username. */
async function instagramCandidates(executor:Executor,username:string,scope:Scope=LISTED):Promise<Hit[]> {
 const match=instagramSearchSql('a.perfil_instagram',username);
 if(!match)return [];
 return (await candidateRows(executor,match,sql<number>`100`,undefined,scope)).filter(r=>normalizeInstagramUsername(r.perfilInstagram)===username).map(row=>({row,reason:'instagram',via:'business'}));
}

/** Email candidates: the business email or one of its persons' emails is the same address (trimmed, case-insensitive). */
async function emailCandidates(executor:Executor,email:string,scope:Scope=LISTED):Promise<Hit[]> {
 const address=email.trim().toLowerCase();
 if(!address)return [];
 const rows=await candidateRows(executor,sql<boolean>`(lower(btrim(a.email))=${address} or exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND lower(btrim(c.email))=${address}))`,sql<number>`100`,undefined,scope);
 return rows.map(row=>({row,reason:'email',via:row.email?.trim().toLowerCase()===address?'business':'person'}));
}

type Actor={email:string;role:'admin'|'user'};
const toCandidate=(row:Row,reason:DuplicateReason,actor:Actor,name:string|null|undefined,via:DuplicateVia='business'):DuplicateCandidate=>{
 const nameScore=name?nameSimilarityScore({a:row.nombre,b:name}):0;
 return {
  id:String(row.id),code:`H${row.id}`,name:row.nombre,city:row.ciudad,
  relation:duplicateRelation({assignedUserEmail:row.assignedUserEmail,archived:!!row.archivedAt,actorEmail:actor.email}),
  score:reason==='name'?nameScore:100,reason,nameMatch:nameScore>=NAME_BLOCK_SCORE,doNotContact:row.doNotContact,via,
  ...(actor.role==='admin'&&row.ownerName?{ownerName:row.ownerName}:{}),
 };
};

/** Similar businesses and the block decision for the city of the new business (`similarBusinessesResult`). */
export type SimilarBusinesses={candidates:DuplicateCandidate[];block:DuplicateBlock};

/** Contact values to look for: business phones (also matched against persons' phones), Instagram, email (also persons' emails). */
type ContactPieces={phones?:readonly (string|null|undefined)[];instagram?:string|null;email?:string|null};
/**
 * Exact contact candidates (phone/WhatsApp, Instagram, email; business fields and persons) for `scope`. Without a scope, the list cut
 * at 50 rows per value; with the conflict scope, every row that matters to the decision.
 */
async function contactCandidates(executor:Executor,{phones=[],instagram,email,actor,name,scope}:ContactPieces&{actor:Actor;name?:string|null;scope?:Scope}):Promise<DuplicateCandidate[]> {
 const out:DuplicateCandidate[]=[];
 const listScope=scope??{...LISTED,actorEmail:actor.email};
 const add=(hits:Hit[])=>out.push(...hits.map(h=>toCandidate(h.row,h.reason,actor,name,h.via)));
 for(const phone of new Set(phones.map(p=>p?.trim()).filter((p):p is string=>!!p)))add(await phoneCandidates(executor,phone,listScope));
 const username=normalizeInstagramUsername(instagram);
 if(username)add(await instagramCandidates(executor,username,listScope));
 if(email?.trim())add(await emailCandidates(executor,email,listScope));
 return out;
}

/** Which conflicts `findContactConflicts` looks for: No contactar only (edits), or anything but the actor's own active contactable businesses (a seller's creation). */
export type ConflictKind='dnc'|'not_own';
/**
 * Owner decision «opción 4», review of 334c7880: every live business (no row limit) that shares one of the contact values and is No
 * contactar (`dnc`), or is not the actor's own active, contactable business (`not_own`). The confirmation of a seller is decided on this,
 * never on the 50-row list, so 60 own matches cannot hide one of another seller or a No contactar one. Business fields and persons count.
 */
export async function findContactConflicts(executor:Executor,{kind,actor,excludeId,...pieces}:ContactPieces&{kind:ConflictKind;actor:Actor;excludeId?:string}):Promise<DuplicateCandidate[]> {
 const only=kind==='dnc'?sql<boolean>`a.do_not_contact`:sql<boolean>`(a.do_not_contact OR a.archived_at IS NOT NULL OR a.assigned_user_email IS DISTINCT FROM ${actor.email})`;
 const found=await contactCandidates(executor,{...pieces,actor,scope:{actorEmail:actor.email,limit:null,only}});
 return excludeId?found.filter(c=>c.id!==excludeId):found;
}

/**
 * Similar businesses for the given search pieces (any of name, phones, Instagram, email) and the city of the new business: one query per
 * mode; the block is decided over everything found, then the list is cut to 10 with the blocker in it. The «Agregar negocio» search passes
 * the classified query; creation passes the final name, phone, WhatsApp, Instagram, email and city (step 7). `conflicts` adds the
 * unlimited `findContactConflicts` rows before deciding, so the block and its `confirmable` never depend on the 50-row cut. Must run
 * inside a transaction for the trigram threshold to stay local.
 */
export async function findSimilarBusinesses(executor:Executor,{name,phones=[],instagram,email,city,actor,excludeId,conflicts}:{name?:string|null;phones?:readonly (string|null|undefined)[];instagram?:string|null;email?:string|null;city?:string|null;actor:Actor;/** Business being edited: dropped before the candidate limit so it never takes another one's place. */excludeId?:string;/** Also read every conflicting row (`findContactConflicts`). */conflicts?:ConflictKind}):Promise<SimilarBusinesses> {
 const out:DuplicateCandidate[]=[];
 const typedName=name?.trim()||null;
 // A row the SQL prefilter found but whose name scores 0 (no word in common, or a one-word name against a longer one) is not similar.
 if(typedName)out.push(...(await nameCandidates(executor,typedName,city)).map(r=>toCandidate(r,'name',actor,typedName)).filter(c=>c.score>0));
 out.push(...await contactCandidates(executor,{phones,instagram,email,actor,name:typedName}));
 if(conflicts)out.push(...await findContactConflicts(executor,{kind:conflicts,phones,instagram,email,actor}));
 return similarBusinessesResult({candidates:excludeId?out.filter(c=>c.id!==excludeId):out,city,admin:actor.role==='admin'});
}

/** Search entry for the «Agregar negocio» box: classifies `q` and searches only that mode, for `city` when known. */
export async function searchSimilarBusinesses(executor:Executor,{q,city,actor}:{q:string;city?:string|null;actor:Actor}):Promise<SimilarBusinesses> {
 const query=classifyDuplicateQuery({q});
 const pieces=query.mode==='phone'?{phones:[query.phone]}:query.mode==='instagram'?{instagram:query.username}:query.mode==='email'?{email:query.email}:{name:query.name};
 return findSimilarBusinesses(executor,{...pieces,city,actor,...(actor.role==='admin'?{}:{conflicts:'not_own' as const})});
}
