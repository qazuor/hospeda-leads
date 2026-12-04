import {sql} from 'kysely';
import {findContactConflicts} from '../../helpers/businessDuplicates';
import {duplicateRelation,type DuplicateCandidate} from '../../helpers/businessDuplicateMatch';
import {phoneNationalKeys} from '../../helpers/dataNormalization';
import type {Trx,WriteActor} from './write';

/** Result of the MCP No contactar guard. `truncated`: the exact-key query reached its cap, so the caller must fail closed. */
export type DncConflicts={candidates:DuplicateCandidate[];truncated:boolean};
/** Rows read by the national-number pass; reaching it fails closed too. */
const NATIONAL_ROW_CAP=200;
type Row={id:string;nombre:string;ciudad:string|null;assignedUserEmail:string|null;archivedAt:Date|null;telefono:string|null;whatsapp:string|null;contactPhones:(string|null)[]|null};

/**
 * Spec 112, owner decision 1: every No contactar business (fields or persons) that shares a contact value with the MCP write is a blocker,
 * never confirmable. Two passes:
 * 1. `findContactConflicts({kind:'dnc'})`: exact keys for phone/WhatsApp (last 10 digits), Instagram username and email, business fields
 *    and persons, capped and failing closed.
 * 2. National numbers (`phoneNationalKeys` → `phoneForms`): catches the local «15» and trunk-0 forms that the last-10-digits rule misses
 *    (`0343 15 412-3456` = `+54 9 343 412-3456`), on business phones and on persons' phones. Any shared national form counts, even when a
 *    value is ambiguous: stricter than the app's warning, on purpose (MCP only).
 * Read only; never changes app behaviour.
 */
export async function findMcpDncConflicts(trx:Trx,{actor,excludeId,phones,instagram,email}:{actor:WriteActor;excludeId?:string;phones:readonly (string|null|undefined)[];instagram?:string|null;email?:string|null}):Promise<DncConflicts>{
 const lines=[...new Set(phones.map(p=>p?.trim()).filter((p):p is string=>!!p))];
 const exact=lines.length||instagram?.trim()||email?.trim()?await findContactConflicts(trx,{kind:'dnc',actor,phones:lines,instagram:instagram??null,email:email??null,...(excludeId?{excludeId}:{})}):{candidates:[],truncated:false};
 const keys=new Set(lines.flatMap(p=>phoneNationalKeys(p)));
 if(!keys.size)return exact;
 const tails=[...new Set([...keys].map(k=>k.slice(-6)))];
 const digits=(column:string)=>sql<string>`regexp_replace(coalesce(${sql.ref(column)},''),'\\D','','g')`;
 const clauses=tails.flatMap(t=>[sql<boolean>`${digits('a.telefono')} LIKE ${'%'+t}`,sql<boolean>`${digits('a.whatsapp')} LIKE ${'%'+t}`,sql<boolean>`exists(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${digits('c.phone')} LIKE ${'%'+t})`]);
 const rows=(await sql<Row>`SELECT a.id::text,a.nombre,a.ciudad,a.assigned_user_email,a.archived_at,a.telefono,a.whatsapp,
  (SELECT array_agg(c.phone) FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL) AS contact_phones
  FROM crm_accounts a WHERE a.do_not_contact AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (${sql.join(clauses,sql` OR `)})${excludeId?sql` AND a.id<>${excludeId}`:sql``}
  ORDER BY a.id LIMIT ${NATIONAL_ROW_CAP+1}`.execute(trx)).rows;
 const shares=(value:string|null|undefined)=>phoneNationalKeys(value).some(k=>keys.has(k));
 const seen=new Set(exact.candidates.map(c=>c.id)),national:DuplicateCandidate[]=[];
 for(const row of rows.slice(0,NATIONAL_ROW_CAP)){
  if(seen.has(row.id))continue;
  const hit=shares(row.telefono)?{reason:'phone' as const,via:'business' as const}:shares(row.whatsapp)?{reason:'whatsapp' as const,via:'business' as const}:(row.contactPhones??[]).some(shares)?{reason:'phone' as const,via:'person' as const}:null;
  if(hit)national.push({id:row.id,code:`H${row.id}`,name:row.nombre,city:row.ciudad,relation:duplicateRelation({assignedUserEmail:row.assignedUserEmail,archived:!!row.archivedAt,actorEmail:actor.email}),score:100,nameMatch:false,doNotContact:true,...hit});
 }
 return {candidates:[...exact.candidates,...national],truncated:exact.truncated||rows.length>NATIONAL_ROW_CAP};
}
