import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {SENT_MESSAGE_STATUSES} from './businessContactSummary';
import {isBusinessStatus,type CommunicationHow,type CommunicationOutcome} from './businessStatus';
import type {TimelineFilter,TimelineItem,TimelineStatusOrigin} from '../endpoints/business_timeline_GET.schema';
import {changedBusinessDataFields} from './businessDataFields';
import {messageMediaFrom,messageMediaJsonSql} from './messageMediaRead';

/**
 * Spec 111 (D12, §Ficha → Historia): one date-ordered timeline of a business (and the businesses merged into it). Incoming and outgoing
 * messages with evidence, registered communications, notes, status / verification / assignment / data edits / No contactar / referral changes from the
 * commercial journal, tasks the CRM created and postponements. A status change says its origin (automatic, seller, admin, sale confirmed or
 * rejected); an admin's name never reaches a seller. Keyset pagination on (at, key). Called after the endpoint checks read access.
 */

type Row={key:string;kind:string;at:Date;cursorAt:string;actorEmail:string|null;data:Record<string,unknown>};
/** Kinds each filter keeps (`all` keeps every kind). */
const filterKinds:Readonly<Record<Exclude<TimelineFilter,'all'>,readonly string[]>>={messages:['inbound','outbound','channel_opened'],contacts:['communication'],notes:['note']};

/** Journal origin + actor role → the origin shown on screen. `system` changes by an admin read as the admin's. */
export function statusOrigin({origin,actorRole}:{origin:string|null|undefined;actorRole:string|null|undefined}):TimelineStatusOrigin {
 if(origin==='communication')return 'automatic';
 if(origin==='sale_confirmed'||origin==='sale_rejected'||origin==='hospeda')return origin;
 if(origin==='manual')return actorRole==='admin'?'admin':'seller';
 return actorRole==='admin'?'admin':'automatic';
}

/** `column IN (...)` over the family. */
const inFamily=(column:string,family:readonly string[])=>sql<boolean>`${sql.ref(column)} IN (${sql.join(family.map(id=>sql`${id}::bigint`))})`;

/** Opaque cursor: the Postgres text of `at` (full precision) and the row key. */
export const encodeTimelineCursor=({at,key}:{at:string;key:string}):string=>Buffer.from(JSON.stringify([at,key])).toString('base64url');
/** Reads a cursor back; null when it is not one of ours. */
export function decodeTimelineCursor({cursor}:{cursor:string}):{at:string;key:string}|null {
 try{const [at,key]=JSON.parse(Buffer.from(cursor,'base64url').toString()) as unknown[];return typeof at==='string'&&typeof key==='string'?{at,key}:null;}catch{return null;}
}

const ASSIGNEE_BEFORE=sql`coalesce(j.metadata->'before'->>'assignedUserEmail',j.metadata->'before'->>'assigned_user_email')`;
const ASSIGNEE_AFTER=sql`coalesce(j.metadata->'after'->>'assignedUserEmail',j.metadata->'after'->>'assigned_user_email')`;

/** Builds one timeline page for `viewer`. `limit` 1–100. */
export async function businessTimeline(database:Kysely<DB>,{family,filter='all',cursor,limit=40,viewer}:{family:readonly string[];filter?:TimelineFilter;cursor?:string|null;limit?:number;viewer:{email:string;role:'admin'|'user'}}):Promise<{items:TimelineItem[];nextCursor:string|null}> {
 const sent=sql.join(SENT_MESSAGE_STATUSES.map(status=>sql`${status}`));
 const events=sql`WITH events AS (
  SELECT 'inbound:'||i.id::text AS key,CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END AS kind,i.received_at AS at,i.captured_by_email AS actor_email,
   jsonb_build_object('channel',CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,'text',left(i.text_body,2000),'subject',nullif(i.subject,''),'fromName',coalesce(nullif(i.from_name,''),i.from_address),'media',${messageMediaJsonSql({direction:'in',owner:'i.id'})}) AS data
  FROM crm_inbound_messages i WHERE ${inFamily('i.account_id',family)} AND i.status NOT IN ('dismissed','voided','unmatched') AND i.is_automatic=false
  UNION ALL
  SELECT 'message:'||m.id::text,'outbound',coalesce(m.completed_at,m.created_at),coalesce(m.last_actor_email,m.owner_email),
   jsonb_build_object('channel',CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,
    'text',left(coalesce(m.text_body,nullif(m.body,''),m.template_snapshot->>'finalBody',''),2000),'subject',nullif(m.subject,''),'media',${messageMediaJsonSql({direction:'out',owner:'m.id'})})
  FROM crm_messages m WHERE ${inFamily('m.account_id',family)} AND m.status IN (${sent})
  UNION ALL
  -- Smoke 3 C11: a channel opened from the CRM is an attempt, never a contact (the send was not confirmed).
  SELECT 'opened:'||m.id::text,'channel_opened',coalesce(m.last_interaction_at,m.created_at),coalesce(m.last_actor_email,m.owner_email),
   jsonb_build_object('channel',CASE WHEN m.status='instagram_opened' THEN 'instagram' ELSE 'whatsapp' END)
  FROM crm_messages m WHERE ${inFamily('m.account_id',family)} AND m.status IN ('whatsapp_opened','instagram_opened')
  UNION ALL
  SELECT 'communication:'||a.id::text,'communication',a.occurred_at,a.actor_email,jsonb_build_object('how',a.how,'outcome',a.outcome,'note',a.notes)
  FROM crm_activities a WHERE ${inFamily('a.account_id',family)} AND a.deleted_at IS NULL AND a.how IS NOT NULL
  UNION ALL
  SELECT 'note:'||n.id::text,'note',n.created_at,n.author_email,jsonb_build_object('noteId',n.id::text,'body',n.body)
  FROM crm_account_notes n WHERE ${inFamily('n.account_id',family)} AND n.deleted_at IS NULL
  UNION ALL
  SELECT 'journal:'||j.id::text,
   CASE WHEN j.action IN ('business_status_changed','converted_to_client','client_unmarked') THEN 'status_change'
    WHEN j.action IN ('business_verified','business_unverified') THEN 'verified'
    WHEN j.action='contact_policy' THEN 'dnc'
    WHEN j.action='leandro_referral_changed' THEN 'referral'
    WHEN j.action='account_created' THEN 'business_created'
    WHEN j.action IN ('account_archived','account_unarchived') THEN 'archived'
    WHEN j.action IN ('contact_created','contact_updated') THEN 'person'
    WHEN j.action='account_updated' AND ${ASSIGNEE_BEFORE} IS NOT DISTINCT FROM ${ASSIGNEE_AFTER} THEN 'data_updated'
    ELSE 'assignment' END,
   j.created_at,j.actor_email,
   jsonb_build_object('from',j.metadata->'before'->>'status','to',j.metadata->'after'->>'status','origin',j.metadata->>'origin','actorRole',j.metadata->>'actor_role','cause',j.metadata->>'cause','via',j.metadata->>'via',
    'verified',j.action='business_verified','doNotContact',(j.metadata->'after'->>'do_not_contact')::boolean,'referred',(j.metadata->'after'->>'referred_to_leandro')::boolean,'mode',j.metadata->'after'->>'referral_mode','previousMode',j.metadata->'before'->>'referral_mode',
    'fromEmail',${ASSIGNEE_BEFORE},'toEmail',${ASSIGNEE_AFTER},'added',j.action='contact_created','personName',j.metadata->'after'->>'name',
    'archived',j.action='account_archived','archiveReason',coalesce(j.metadata->'after'->>'reason',j.metadata->>'reason'),
    'before',CASE WHEN j.action='account_updated' AND ${ASSIGNEE_BEFORE} IS NOT DISTINCT FROM ${ASSIGNEE_AFTER} THEN j.metadata->'before' END,'after',CASE WHEN j.action='account_updated' AND ${ASSIGNEE_BEFORE} IS NOT DISTINCT FROM ${ASSIGNEE_AFTER} THEN j.metadata->'after' END)
  FROM crm_commercial_journal j WHERE ${inFamily('j.account_id',family)} AND (
   (j.action IN ('business_status_changed','converted_to_client','client_unmarked') AND j.metadata->'before' ? 'status')
   OR j.action IN ('business_verified','business_unverified','contact_policy','leandro_referral_changed','account_created','contact_created','contact_updated','account_archived','account_unarchived')
   -- Smoke 3 C6: the responsible change a referral makes is already told by its referral line (same transaction), so it is not repeated.
   OR (j.action='account_updated' AND jsonb_typeof(j.metadata->'after')='object' AND NOT (${ASSIGNEE_BEFORE} IS DISTINCT FROM ${ASSIGNEE_AFTER}
    AND EXISTS(SELECT 1 FROM crm_commercial_journal r WHERE r.account_id=j.account_id AND r.action='leandro_referral_changed' AND r.created_at=j.created_at))))
  UNION ALL
  SELECT 'task:'||t.id::text,'task_created',t.created_at,t.created_by_email,jsonb_build_object('taskId',t.id::text,'title',t.title,'taskKind',t.kind,
   -- Smoke 2: the due date it was created with; a postponement moved due_date, its first from_date is the original.
   'dueDate',coalesce((SELECT p.from_date FROM crm_task_postponements p WHERE p.task_id=t.id ORDER BY p.created_at,p.id LIMIT 1),t.due_date)::text)
  FROM crm_tasks t WHERE ${inFamily('t.account_id',family)} AND t.origin='automatic' AND t.deleted_at IS NULL
  UNION ALL
  -- Smoke 3 m5: cancelled tasks (archive, trash, No contactar, sale review) with the reason written on them.
  SELECT 'cancelled:'||t.id::text,'task_cancelled',t.updated_at,NULL,jsonb_build_object('taskId',t.id::text,'title',t.title,'reason',t.result)
  -- Review of bc0f83ee: a seller only reads the CRM's automatic tasks and her own; another person's task (and its result) stays private.
  -- crm_tasks keeps no cancellation timestamp, so updated_at (set by every cancel path) dates the line.
  FROM crm_tasks t WHERE ${inFamily('t.account_id',family)} AND t.status='cancelled' AND t.deleted_at IS NULL
   ${viewer.role==='admin'?sql``:sql`AND (t.origin='automatic' OR lower(t.assigned_user_email)=lower(${viewer.email}))`}
  UNION ALL
  -- Spec 113: Hospeda link decisions (who the sale counts for) are admin-only.
  SELECT 'journal:'||j.id::text,'hospeda_link',j.created_at,j.actor_email,jsonb_build_object('summary',j.metadata->>'summary')
  FROM crm_commercial_journal j WHERE ${inFamily('j.account_id',family)} AND j.action='hospeda_link_decided' AND ${viewer.role==='admin'?sql`true`:sql`false`}
  UNION ALL
  SELECT 'postponed:'||p.id::text,'task_postponed',p.created_at,p.actor_email,jsonb_build_object('taskId',p.task_id::text,'title',t.title,'fromDate',p.from_date::text,'toDate',p.to_date::text,'reasonCode',p.reason_code,'reasonText',p.reason_text)
  FROM crm_task_postponements p JOIN crm_tasks t ON t.id=p.task_id WHERE ${inFamily('p.account_id',family)}
 )`;
 const kinds=filter==='all'?sql``:sql`AND kind IN (${sql.join(filterKinds[filter].map(kind=>sql`${kind}`))})`;
 const after=cursor?decodeTimelineCursor({cursor}):null;
 const users=new Map<string,{email:string;displayName:string;role:'admin'|'user'}>();
 /** A name the viewer may see: admins see everyone; a seller never sees an admin's name. */
 const visibleName=(email:unknown):string|null=>{const user=typeof email==='string'?users.get(email):undefined;return user&&(viewer.role==='admin'||user.role!=='admin')?user.displayName:null;};
 const byAdmin=(email:unknown)=>typeof email==='string'&&users.get(email)?.role==='admin';
 /** Smoke 3 C6: a hidden admin is «el admin», never «otro usuario». */
 const personLabel=(email:unknown):string=>visibleName(email)??(byAdmin(email)?'el admin':'otro usuario');
 const text=(value:unknown)=>typeof value==='string'?value:null;
 const toItem=(row:Row):TimelineItem|null=>{
  const base={id:row.key,at:row.at},d=row.data,viaAssistant=d.via==='mcp';
  switch(row.kind){
   case 'inbound':return {...base,kind:'inbound',channel:text(d.channel)??'other',text:text(d.text)??'',subject:text(d.subject),fromName:text(d.fromName),media:messageMediaFrom({value:d.media})};
   case 'outbound':return {...base,kind:'outbound',channel:text(d.channel)??'other',text:text(d.text)??'',subject:text(d.subject),actorName:visibleName(row.actorEmail),media:messageMediaFrom({value:d.media})};
   case 'communication':return {...base,kind:'communication',how:d.how as CommunicationHow,outcome:d.outcome as CommunicationOutcome,note:text(d.note),actorName:visibleName(row.actorEmail),byAdmin:byAdmin(row.actorEmail)};
   case 'note':return {...base,kind:'note',noteId:text(d.noteId)??'',body:text(d.body)??'',authorName:visibleName(row.actorEmail),byAdmin:byAdmin(row.actorEmail),canDelete:viewer.role==='admin'||row.actorEmail===viewer.email};
   case 'status_change':{
    if(!isBusinessStatus(d.to))return null;
    const origin=statusOrigin({origin:text(d.origin),actorRole:text(d.actorRole)}),cause=text(d.cause);
    return {...base,kind:'status_change',from:isBusinessStatus(d.from)?d.from:null,to:d.to,origin,...(origin==='seller'?{actorName:visibleName(row.actorEmail)}:{}),
     reason:origin==='automatic'||!cause||cause.startsWith('communication:')?null:cause};
   }
   case 'verified':return {...base,kind:'verified',verified:d.verified===true,actorName:visibleName(row.actorEmail)};
   case 'dnc':return {...base,kind:'dnc',doNotContact:d.doNotContact===true,reason:text(d.cause)};
   case 'referral':return {...base,kind:'referral',referred:d.referred===true,mode:d.mode==='help'||d.mode==='handover'?d.mode:null,previousMode:d.previousMode==='help'||d.previousMode==='handover'?d.previousMode:null};
   case 'business_created':return {...base,kind:'business_created',actorName:visibleName(row.actorEmail),viaAssistant};
   case 'person':return {...base,kind:'person',added:d.added===true,personName:text(d.personName),actorName:visibleName(row.actorEmail),viaAssistant};
   case 'data_updated':{const fields=changedBusinessDataFields({before:d.before,after:d.after});return fields.length?{...base,kind:'data_updated',fields,actorName:visibleName(row.actorEmail),viaAssistant}:null;}
   case 'assignment':return {...base,kind:'assignment',fromName:d.fromEmail?personLabel(d.fromEmail):null,toName:d.toEmail?personLabel(d.toEmail):null,viaAssistant};
   case 'archived':return {...base,kind:'archived',archived:d.archived===true,reason:text(d.archiveReason),actorName:visibleName(row.actorEmail),byAdmin:byAdmin(row.actorEmail)};
   case 'task_cancelled':return {...base,kind:'task_cancelled',taskId:text(d.taskId)??'',title:text(d.title)??'',reason:text(d.reason)};
   case 'channel_opened':return {...base,kind:'channel_opened',channel:text(d.channel)??'whatsapp',actorName:visibleName(row.actorEmail)};
   case 'task_created':return {...base,kind:'task_created',taskId:text(d.taskId)??'',title:text(d.title)??'',dueDate:text(d.dueDate)??'',taskKind:text(d.taskKind)??'manual'};
   case 'hospeda_link':return viewer.role==='admin'?{...base,kind:'hospeda_link',summary:text(d.summary)??'',actorName:visibleName(row.actorEmail)}:null;
   case 'task_postponed':return {...base,kind:'task_postponed',taskId:text(d.taskId)??'',title:text(d.title)??'',fromDate:text(d.fromDate)??'',toDate:text(d.toDate)??'',reasonCode:text(d.reasonCode)??'other',reasonText:text(d.reasonText)};
   default:return null;
  }
 };
 // Review of ac1001ca: some rows map to nothing (an `account_updated` with no labelled field), so a page is filled in rounds until it has
 // `limit` items or the history ends; the cursor is the last row read. Bounded rounds keep a pathological history from looping long.
 const items:TimelineItem[]=[];
 let position=after,last:Row|undefined,more=false;
 for(let round=0;round<8&&items.length<limit;round++){
  const need=limit-items.length;
  // The cursor time travels as text: typed as timestamptz, postgres.js would serialize it through a JavaScript Date and drop the microseconds.
  const page=position?sql`AND (at,key) < (${position.at}::text::timestamptz,${position.key}::text)`:sql``;
  const rows=(await sql<Row>`${events} SELECT key,kind,at,at::text AS cursor_at,actor_email,data FROM events WHERE true ${kinds} ${page} ORDER BY at DESC,key DESC LIMIT ${need+1}`.execute(database)).rows;
  const batch=rows.slice(0,need);
  const emails=[...new Set(batch.flatMap(row=>[row.actorEmail,row.data.fromEmail,row.data.toEmail]).filter((email):email is string=>typeof email==='string'&&!!email&&!users.has(email)))];
  if(emails.length)for(const user of await database.selectFrom('users').select(['email','displayName','role']).where('email','in',emails).execute())users.set(user.email,user);
  for(const row of batch){const item=toItem(row);if(item)items.push(item);}
  last=batch.at(-1)??last;more=rows.length>need;
  if(!more||!last)break;
  position={at:last.cursorAt,key:last.key};
 }
 return {items,nextCursor:more&&last?encodeTimelineCursor({at:last.cursorAt,key:last.key}):null};
}
