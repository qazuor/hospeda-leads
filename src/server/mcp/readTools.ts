import type {Config} from './config';
import {read} from './data';
import {page,registeredCommunicationContract,statusLabel} from './contracts';
import {normalizedTextMatchSql,normalizedWordMatchSql} from './searchSql';
import {phoneNationalKeys,phoneSignificantKeys} from '../../helpers/dataNormalization';
import {instagramProfilePattern,normalizeInstagramUsername} from '../../helpers/instagramChat';
import {businessStatusLabels,businessStatuses} from '../../helpers/businessStatus';
import {redactJournalMetadata} from './privacy';


const digits=(v:unknown)=>String(v??'').replace(/\D/g,'');
const phoneQuery=(q:string)=>/^\+?[\d\s().-]+$/.test(q.trim())&&digits(q).length>=6;
const instagramUser=(q:string)=>normalizeInstagramUsername(q);
const plainPhone=(column:string,param:string)=>`regexp_replace(coalesce(${column},''),'[^0-9]','','g') LIKE '%'||regexp_replace(${param},'[^0-9]','','g')||'%'`;
const phoneSql=(column:string,param:string,query:string)=>{const stored=`regexp_replace(coalesce(${column},''),'[^0-9]','','g')`;const keys=phoneSignificantKeys(query).map(key=>`right(${stored},8)='${key}'`);const national=phoneNationalKeys(query).flatMap(value=>[2,3,4].map(area=>`${stored} LIKE '%${value.slice(0,area)}15${value.slice(area)}'`));return `(${plainPhone(column,param)}${keys.length?` OR ${keys.join(' OR ')}`:''}${national.length?` OR ${national.join(' OR ')}`:''})`;};
const normalizedEq=(column:string,param:string)=>normalizedTextMatchSql(column,param);
const textLiteral=(value:string)=>`'${value.replaceAll("'","''")}'`;
const tokenMatch=(fields:string[],token:string)=>fields.map(field=>token==='n'?normalizedWordMatchSql(field,token):normalizedTextMatchSql(field,textLiteral(token)));
const profileMatch=(column:string,token:string)=>{const user=instagramUser(token);return user?`coalesce(${column},'') ~* ${textLiteral(instagramProfilePattern(user))}`:'false';};
const fieldSearch=(fields:string[],phones:string[],profiles:string[],q:string)=>{
 if(phoneQuery(q))return `(${[...fields.map(f=>normalizedTextMatchSql(f,textLiteral(q.trim()))),...phones.map(f=>phoneSql(f,'$2',q)),...profiles.map(f=>profileMatch(f,q))].join(' OR ')})`;
 return q.trim().split(/\s+/).slice(0,5).map(token=>`(${[...tokenMatch(fields,token),...profiles.map(p=>profileMatch(p,token))].join(' OR ')})`).join(' AND ');
};

export async function search(c:Config,q:string,limit:number,cursor:string,entity?:string){return read(c,async tx=>{
 const term=q.trim(),parts=cursor==='0'?[0,0]:cursor.split(':').map(Number),rank=parts[0]??0,id=parts[1]??0;
 const p=phoneQuery(term),phone=(col:string)=>p?phoneSql(col,'$2',term):'false';
 const businessMatch=fieldSearch(["a.nombre","a.ciudad","a.email","a.sitio_web"],["a.telefono","a.whatsapp"],["a.perfil_instagram"],term);
 const contactMatch=fieldSearch(["c.name","c.email"],["c.phone"],[],term);
 const businessEmailMatch=fieldSearch(['a.email'],[],[],term),businessWebsiteMatch=fieldSearch(['a.sitio_web'],[],[],term),contactEmailMatch=fieldSearch(['c.email'],[],[],term);
 const rows=await tx.unsafe(`SELECT * FROM (
  SELECT 'business'::text AS type,1 AS type_rank,a.id::bigint AS sort_id,a.id::text AS id,a.nombre AS name,a.ciudad AS city,
   CASE WHEN ${businessEmailMatch} THEN 'email' WHEN ${profileMatch('a.perfil_instagram',term)} THEN 'instagram' WHEN ${businessWebsiteMatch} THEN 'website' WHEN ${phone('a.telefono')} OR ${phone('a.whatsapp')} OR (${p} AND EXISTS(SELECT 1 FROM public.crm_contacts pc WHERE pc.account_id=a.id AND pc.deleted_at IS NULL AND ${phone('pc.phone')})) THEN 'phone' ELSE 'name' END AS matchedChannel,a.do_not_contact
   FROM public.crm_accounts a WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND (${businessMatch} OR EXISTS(SELECT 1 FROM public.crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${contactMatch}))
  UNION ALL SELECT 'contact',2,c.id::bigint,c.id::text,a.nombre,a.ciudad,CASE WHEN ${contactEmailMatch} THEN 'email' WHEN ${phone('c.phone')} THEN 'phone' ELSE 'contact' END,a.do_not_contact FROM public.crm_contacts c JOIN public.crm_accounts a ON a.id=c.account_id WHERE c.deleted_at IS NULL AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND ${contactMatch}
 ) hits WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND (type_rank,sort_id)>($3::int,$4::bigint) AND ($5::text IS NULL OR type=$5) ORDER BY type_rank,sort_id LIMIT $6`,[`%${term}%`,term,rank,id,entity??null,limit+1]);
 const items=rows.map((r:Record<string,unknown>)=>({type:r.type,id:String(r.id),name:r.name,city:r.city,matchedChannel:r.matchedchannel,doNotContact:Boolean(r.do_not_contact)}));return page(items,limit,r=>`${r.type==='business'?1:2}:${r.id}`);
});}
const accountGate=async(tx:Parameters<Parameters<typeof read>[1]>[0],businessId:string)=>{const [acct]=await tx`SELECT id,do_not_contact,merged_into_id FROM public.crm_accounts WHERE id=${businessId} AND deleted_at IS NULL`;if(!acct)return {gate:{found:false} as const};if(acct.merged_into_id)return {gate:{found:false,reason:'merged',mergedIntoId:String(acct.merged_into_id)} as const};return {doNotContact:Boolean(acct.do_not_contact)};};
const dueTime=(value:unknown)=>value?new Date(String(value)).toLocaleTimeString('en-GB',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):null;

/** Spec 111: the tasks of one business (pending by due date, or done/cancelled most recent first), with kind and origin. Keyset on id within each status order is unstable, so pages use OFFSET. */
export async function businessTasks(c:Config,input:{businessId:string;status:'pending'|'done';cursor:string;limit:number}){return read(c,async tx=>{
 const gate=await accountGate(tx,input.businessId);if('gate' in gate)return gate.gate;
 const offset=Number(input.cursor),pending=input.status==='pending';
 const rows=await tx`SELECT t.id::text,t.title,w.name AS type,t.kind,t.origin,t.status,t.due_date::text AS due_date,t.due_at,t.completed_at,u.id::text AS owner_id,u.display_name AS owner_name FROM public.crm_tasks t LEFT JOIN public.crm_work_types w ON w.id=t.type_id LEFT JOIN public.users u ON u.email=t.assigned_user_email
  WHERE t.account_id=${input.businessId} AND t.deleted_at IS NULL AND (${pending} AND t.status='pending' OR NOT ${pending} AND t.status<>'pending')
  ORDER BY CASE WHEN ${pending} THEN t.due_date END,CASE WHEN ${pending} THEN t.due_at END NULLS LAST,CASE WHEN NOT ${pending} THEN coalesce(t.completed_at,t.due_date::timestamptz) END DESC NULLS LAST,t.id OFFSET ${offset} LIMIT ${input.limit+1}`;
 const items=rows.map((r:Record<string,unknown>)=>({id:String(r.id),title:r.title,type:r.type??null,kind:r.kind,origin:r.origin,status:r.status,dueDate:r.due_date,dueTime:dueTime(r.due_at),completedAt:r.completed_at??null,ownerId:r.owner_id===null?null:String(r.owner_id),ownerName:r.owner_name??null,untrusted:true}));
 return {found:true,doNotContact:gate.doNotContact,...page(items,input.limit,r=>String(offset+items.indexOf(r)+1))};
});}

/** Journal actions of the business status and its «Verificado» mark (migration 068). */
export const statusJournalActions:readonly string[]=Object.freeze(['business_status_changed','converted_to_client','client_unmarked','business_verified','business_unverified']);

/**
 * Spec 111: how the business got to its status, newest first: the status changes of the commercial journal (with origin and cause) and the
 * registered communications («Registrar comunicación»: how and outcome). Staff emails are never returned; metadata is redacted fail closed.
 */
export async function businessStatusHistory(c:Config,input:{businessId:string;cursor:string;limit:number}){return read(c,async tx=>{
 const gate=await accountGate(tx,input.businessId);if('gate' in gate)return gate.gate;
 const offset=Number(input.cursor);
 const rows=await tx`SELECT * FROM (
  SELECT 'status_change'::text AS type,'j'||j.id::text AS id,j.created_at AS date,j.action,j.actor_name,j.metadata,NULL::text AS how,NULL::text AS outcome,0 AS kind FROM public.crm_commercial_journal j WHERE j.account_id=${input.businessId} AND j.action=ANY(${tx.array([...statusJournalActions])})
  UNION ALL
  SELECT 'registered_communication','a'||a.id::text,a.occurred_at,NULL,u.display_name,NULL::jsonb,a.how,a.outcome,1 FROM public.crm_activities a LEFT JOIN public.users u ON u.email=a.actor_email WHERE a.account_id=${input.businessId} AND a.deleted_at IS NULL AND a.how IS NOT NULL
 ) events ORDER BY date DESC,kind,id OFFSET ${offset} LIMIT ${input.limit+1}`;
 const items=rows.map((r:Record<string,unknown>)=>{
  if(r.type==='registered_communication')return {type:r.type,id:String(r.id),date:r.date,actorName:r.actor_name??null,...registeredCommunicationContract(r)};
  const metadata=redactJournalMetadata(r.metadata),before=(metadata.before??{}) as Record<string,unknown>,after=(metadata.after??{}) as Record<string,unknown>;
  return {type:r.type,id:String(r.id),date:r.date,action:r.action,actorName:r.actor_name??null,before:{status:before.status??null,statusLabel:statusLabel(before.status),...('verified_at' in before?{verifiedAt:before.verified_at}:{})},after:{status:after.status??null,statusLabel:statusLabel(after.status),...('verified_at' in after?{verifiedAt:after.verified_at}:{})},origin:metadata.origin??null,cause:metadata.cause??null,actorRole:metadata.actor_role??null};
 });
 return {found:true,doNotContact:gate.doNotContact,...page(items,input.limit,r=>String(offset+items.indexOf(r)+1)),notice:'Cambios de estado del negocio y comunicaciones registradas. Abrir un canal o preparar un borrador no figura acá ni prueba contacto. Los emails del equipo se omiten.'};
});}
export async function catalogs(c:Config,name:string,includeInactive=false){return read(c,async tx=>{
 // Spec 111: the business statuses are a fixed list in code (migration 068 CHECK), not a table.
 const data=name==='statuses'?businessStatuses.map(status=>({id:status,label:businessStatusLabels[status],active:true}))
 :name==='verticals'?await tx`SELECT name AS id,name AS label,active FROM public.crm_verticals WHERE (${includeInactive} OR active) ORDER BY sort_order,name`
 :await tx`SELECT id::text,display_name AS label,role,(deactivated_at IS NULL) AS active FROM public.users WHERE (${includeInactive} OR deactivated_at IS NULL) ORDER BY display_name`;
 return {catalog:name,items:data.map((r:Record<string,unknown>)=>({...r,active:r.active??true}))};
});}
