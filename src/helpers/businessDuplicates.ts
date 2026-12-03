import {sql,type Kysely,type RawBuilder,type Transaction} from 'kysely';
import type {DB} from './schema';
import {normalizeSearchSql,phoneSearchSql,instagramSearchSql} from './searchSql';
import {samePhone} from './phoneIdentity';
import {normalizeInstagramUsername} from './instagramChat';
import {classifyDuplicateQuery,NAME_BLOCK_SCORE,nameSimilarityScore,duplicateNameWords,duplicateRelation,DUPLICATE_SIMILARITY_THRESHOLD,similarBusinessesResult,type DuplicateBlock,type DuplicateCandidate,type DuplicateReason} from './businessDuplicateMatch';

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
const collapsed=(value:RawBuilder<string>)=>sql<string>`regexp_replace(btrim(${normalizeSearchSql(value)}),'\\s+',' ','g')`;

/** Up to 50 rows, by `rank` (same city, matching words) then `score`: the SQL cut never drops a same-city name before a similar one. */
async function candidateRows(executor:Executor,where:RawBuilder<boolean>,score:RawBuilder<number>,rank:RawBuilder<number>=sql<number>`0::int`):Promise<Row[]> {
 return (await sql<Row>`SELECT a.id,a.nombre,a.ciudad,a.assigned_user_email,a.archived_at,a.do_not_contact,u.display_name AS owner_name,a.telefono,a.whatsapp,a.perfil_instagram,a.email,
  (SELECT array_agg(c.phone) FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL) AS contact_phones,${score} AS score
  FROM crm_accounts a LEFT JOIN users u ON u.email=a.assigned_user_email
  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND ${where}
  ORDER BY ${rank} DESC,score DESC NULLS LAST,a.id LIMIT 50`.execute(executor)).rows;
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

/** Phone candidates by digits (`phoneSearchSql`) on the business phones and its persons, confirmed with `samePhone`. */
async function phoneCandidates(executor:Executor,phone:string):Promise<{row:Row;reason:DuplicateReason}[]> {
 const parts=[phoneSearchSql('a.telefono',phone),phoneSearchSql('a.whatsapp',phone)].filter((p):p is RawBuilder<boolean>=>p!==null);
 const person=phoneSearchSql('c.phone',phone);
 if(!parts.length||!person)return [];
 const rows=await candidateRows(executor,sql<boolean>`(${sql.join(parts,sql` or `)} or exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${person}))`,sql<number>`100`);
 // «Mismo WhatsApp» only when the business WhatsApp is the only stored line that matches; the business phone and persons say «teléfono».
 return rows.flatMap((row):{row:Row;reason:DuplicateReason}[]=>{
  const same=(stored:string|null)=>samePhone({a:stored,b:phone});
  if(same(row.telefono)||(row.contactPhones??[]).some(same))return [{row,reason:'phone'}];
  return same(row.whatsapp)?[{row,reason:'whatsapp'}]:[];
 });
}

/** Instagram candidates: the stored profile normalizes to exactly the same username. */
async function instagramCandidates(executor:Executor,username:string):Promise<Row[]> {
 const match=instagramSearchSql('a.perfil_instagram',username);
 if(!match)return [];
 return (await candidateRows(executor,match,sql<number>`100`)).filter(r=>normalizeInstagramUsername(r.perfilInstagram)===username);
}

/** Email candidates: the business email or one of its persons' emails is the same address (trimmed, case-insensitive). */
async function emailCandidates(executor:Executor,email:string):Promise<Row[]> {
 const address=email.trim().toLowerCase();
 if(!address)return [];
 return candidateRows(executor,sql<boolean>`(lower(btrim(a.email))=${address} or exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND lower(btrim(c.email))=${address}))`,sql<number>`100`);
}

type Actor={email:string;role:'admin'|'user'};
const toCandidate=(row:Row,reason:DuplicateReason,actor:Actor,name:string|null|undefined):DuplicateCandidate=>{
 const nameScore=name?nameSimilarityScore({a:row.nombre,b:name}):0;
 return {
  id:String(row.id),code:`H${row.id}`,name:row.nombre,city:row.ciudad,
  relation:duplicateRelation({assignedUserEmail:row.assignedUserEmail,archived:!!row.archivedAt,actorEmail:actor.email}),
  score:reason==='name'?nameScore:100,reason,nameMatch:nameScore>=NAME_BLOCK_SCORE,doNotContact:row.doNotContact,
  ...(actor.role==='admin'&&row.ownerName?{ownerName:row.ownerName}:{}),
 };
};

/** Similar businesses and the block decision for the city of the new business (`similarBusinessesResult`). */
export type SimilarBusinesses={candidates:DuplicateCandidate[];block:DuplicateBlock};

/**
 * Similar businesses for the given search pieces (any of name, phones, Instagram, email) and the city of the new business: one query per
 * mode; the block is decided over everything found, then the list is cut to 10 with the blocker in it. The «Agregar negocio» search passes
 * the classified query; creation passes the final name, phone, WhatsApp, Instagram, email and city (step 7). Must run inside a
 * transaction for the trigram threshold to stay local.
 */
export async function findSimilarBusinesses(executor:Executor,{name,phones=[],instagram,email,city,actor,excludeId}:{name?:string|null;phones?:readonly (string|null|undefined)[];instagram?:string|null;email?:string|null;city?:string|null;actor:Actor;/** Business being edited: dropped before the candidate limit so it never takes another one's place. */excludeId?:string}):Promise<SimilarBusinesses> {
 const out:DuplicateCandidate[]=[];
 const typedName=name?.trim()||null;
 // A row the SQL prefilter found but whose name scores 0 (no word in common, or a one-word name against a longer one) is not similar.
 if(typedName)out.push(...(await nameCandidates(executor,typedName,city)).map(r=>toCandidate(r,'name',actor,typedName)).filter(c=>c.score>0));
 for(const phone of new Set(phones.map(p=>p?.trim()).filter((p):p is string=>!!p)))out.push(...(await phoneCandidates(executor,phone)).map(({row,reason})=>toCandidate(row,reason,actor,typedName)));
 const username=normalizeInstagramUsername(instagram);
 if(username)out.push(...(await instagramCandidates(executor,username)).map(r=>toCandidate(r,'instagram',actor,typedName)));
 if(email?.trim())out.push(...(await emailCandidates(executor,email)).map(r=>toCandidate(r,'email',actor,typedName)));
 return similarBusinessesResult({candidates:excludeId?out.filter(c=>c.id!==excludeId):out,city,admin:actor.role==='admin'});
}

/** Search entry for the «Agregar negocio» box: classifies `q` and searches only that mode, for `city` when known. */
export async function searchSimilarBusinesses(executor:Executor,{q,city,actor}:{q:string;city?:string|null;actor:Actor}):Promise<SimilarBusinesses> {
 const query=classifyDuplicateQuery({q});
 const pieces=query.mode==='phone'?{phones:[query.phone]}:query.mode==='instagram'?{instagram:query.username}:query.mode==='email'?{email:query.email}:{name:query.name};
 return findSimilarBusinesses(executor,{...pieces,city,actor});
}
