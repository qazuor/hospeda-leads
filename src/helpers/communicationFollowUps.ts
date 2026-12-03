import {sql} from 'kysely';
import type {Executor} from './communicationService';
import {FOLLOW_UP_GROUP_ITEM_LIMIT,OUTCOME_READY_STATUSES,OUTCOME_STALE_DAYS,UNCONFIRMED_FOLLOW_UP_STATUSES,UNCONFIRMED_STALE_HOURS,WHATSAPP_SCRIPT_WAIT_MS} from './contactOutcome';
import {INSTAGRAM_ECHO_WAIT_MS} from './instagramChat';

/** Spec 99/100 contact follow-ups, split out of `communicationService.ts` (spec 111 T-606) without behaviour change. */
/**
 * SQL condition on a send aliased `m`: a communication registered on the same business after the send covers it (spec 111: the
 * outcome of a send is registered with «Registrar comunicación», whose activity carries `how` and `outcome`).
 */
export const laterOutcomeCoversSend=sql<boolean>`EXISTS(SELECT 1 FROM crm_activities x WHERE x.account_id=m.account_id AND x.outcome IS NOT NULL AND x.deleted_at IS NULL AND x.created_at>=m.last_interaction_at)`;
/** A contact the seller left without registering how it went: it stays listed until a communication is registered on the business. */
export type PendingContactOutcome={id:string;accountId:string;accountName:string;contactId:string|null;channel:string;status:string;purpose:string|null;recipientName:string;lastInteractionAt:Date;externalId:string|null;destinationDetail:string|null;ownerEmail:string;confirmationSource:'userscript'|'instagram'|'manual';/** Sends in this item's group before the per-group cap ({@link FOLLOW_UP_GROUP_ITEM_LIMIT}); 1 for «¿Lo enviaste?», where each send is its own group. */groupTotal:number};
/**
 * One follow-up list: the items of its newest groups (up to the limit), the full `count` of sends and `groupCount`, neither of which
 * depends on the limit. An «Anotá cómo salió» group is one business (spec 111) and the limit counts groups, so a group never arrives
 * cut; for «¿Lo enviaste?» each send is its own group (`groupCount` = `count`).
 */
export type ContactFollowUpList={items:PendingContactOutcome[];count:number;groupCount:number};
/**
 * Spec 99 §3.6: «Envíos sin confirmar» (`unconfirmed`) and «Anotá cómo salió» (`outcomes`). Spec 100 §7: both hold only what has not
 * expired; `expired` holds the rest, with the same limit per list.
 */
export type ContactFollowUps={unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList;expired:{unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList}};
/**
 * The seller's own contacts since outcome tracking started (migration 028), split in two lists (spec 99 §3.6): `unconfirmed` (WhatsApp/
 * Instagram opened, manual attempt started) and `outcomes` (evidence without a later registered communication). She is the business's
 * responsible or an admin. A confirmed contact is resolved by a later registered communication on the business
 * ({@link laterOutcomeCoversSend}); an unconfirmed send is left out when No contactar blocks confirming it, while an Instagram attempt
 * waits for Meta's echo (15 min) or a WhatsApp open waits for the user script (5 min). Archived, merged or trashed businesses, drafts,
 * not-sent and uncertain sends never appear. With the database clock and without writing: outcomes are grouped by business; an
 * unconfirmed send expires 72 h after its open and an outcome group 7 days after its newest send. Each list is newest group first, cut
 * at `limit` groups, with its own `count` and `groupCount`. Spec 111: there are no managements and no delegated sends any more.
 */
export async function pendingContactFollowUps(e:Executor,{ownerEmail,isAdmin,accountId=null,limit=20}:{ownerEmail:string;isAdmin:boolean;accountId?:string|null;limit?:number}):Promise<ContactFollowUps>{
 const unconfirmedStatuses=[...UNCONFIRMED_FOLLOW_UP_STATUSES];
 const rows=(await sql<PendingContactOutcome&{unconfirmed:boolean;stale:boolean;total:string|number;groups:string|number;groupTotal:string|number;grank:string|number;gitem:string|number;groupAt:Date;groupId:string}>`WITH f AS (SELECT m.id,m.account_id,a.nombre AS account_name,m.contact_id,m.channel,m.status,m.purpose,m.recipient_name,m.last_interaction_at,m.external_id,m.destination_detail,m.owner_email,CASE WHEN m.external_id IS NOT NULL AND EXISTS(SELECT 1 FROM crm_communication_journal j WHERE j.entity_type='interaction' AND j.entity_id=m.id::text AND j.action IN ('contact_completed','contact_resolved') AND j.triggered_by_email='userscript') THEN 'userscript' WHEN m.external_id IS NOT NULL AND EXISTS(SELECT 1 FROM crm_communication_journal j WHERE j.entity_type='interaction' AND j.entity_id=m.id::text AND j.action IN ('contact_completed','contact_resolved') AND j.triggered_by_email='instagram-webhook') THEN 'instagram' ELSE 'manual' END AS "confirmationSource",m.status=ANY(${unconfirmedStatuses}::text[]) AS unconfirmed
  FROM crm_messages m JOIN crm_accounts a ON a.id=m.account_id
  WHERE m.owner_email=${ownerEmail} AND (${accountId}::bigint IS NULL OR m.account_id=${accountId}::bigint) AND m.status=ANY(${[...OUTCOME_READY_STATUSES]}::text[])
   -- Spec 111 migration 067 deletes this cutoff (management configuration): without it every send is eligible, never none.
   AND m.last_interaction_at>=coalesce((SELECT value::timestamptz FROM app_settings WHERE key='crm_contact_outcome_since'),'-infinity'::timestamptz)
   AND a.deleted_at IS NULL AND a.archived_at IS NULL AND a.merged_into_id IS NULL
   AND (${isAdmin} OR a.assigned_user_email=${ownerEmail})
   AND NOT (m.status='instagram_opened' AND m.last_interaction_at>now()-(${INSTAGRAM_ECHO_WAIT_MS}*interval '1 millisecond'))
   AND NOT (m.status='whatsapp_opened' AND m.last_interaction_at>now()-(${WHATSAPP_SCRIPT_WAIT_MS}*interval '1 millisecond'))
   AND (m.status<>ALL(${unconfirmedStatuses}::text[]) OR NOT a.do_not_contact)
   AND NOT EXISTS(SELECT 1 FROM crm_activities x WHERE x.id=m.activity_id AND x.outcome IS NOT NULL AND x.deleted_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM crm_communication_responses r WHERE r.linked_message_id=m.id AND r.category='do_not_contact')
   AND (m.status=ANY(${unconfirmedStatuses}::text[]) OR NOT ${laterOutcomeCoversSend})),
  g AS (SELECT f.*,CASE WHEN f.unconfirmed THEN f.last_interaction_at ELSE max(f.last_interaction_at) OVER p END AS group_at,CASE WHEN f.unconfirmed THEN f.id ELSE first_value(f.id) OVER (p ORDER BY f.last_interaction_at DESC,f.id DESC) END AS group_id FROM f WINDOW p AS (PARTITION BY f.unconfirmed,f.account_id)),
  s AS (SELECT g.*,g.group_at<now()-CASE WHEN g.unconfirmed THEN ${UNCONFIRMED_STALE_HOURS}*interval '1 hour' ELSE ${OUTCOME_STALE_DAYS}*interval '1 day' END AS stale FROM g),
  r AS (SELECT s.*,count(*) OVER (PARTITION BY s.unconfirmed,s.stale) AS total,count(*) OVER (PARTITION BY s.unconfirmed,s.stale,s.group_id) AS group_total,dense_rank() OVER (PARTITION BY s.unconfirmed,s.stale ORDER BY s.group_at DESC,s.group_id DESC) AS grank,row_number() OVER (PARTITION BY s.unconfirmed,s.stale,s.group_id ORDER BY s.last_interaction_at DESC,s.id DESC) AS gitem FROM s),
  t AS (SELECT r.*,max(r.grank) OVER (PARTITION BY r.unconfirmed,r.stale) AS groups FROM r)
  SELECT * FROM t WHERE grank<=${limit} AND gitem<=${FOLLOW_UP_GROUP_ITEM_LIMIT} ORDER BY last_interaction_at DESC,id DESC`.execute(e)).rows;
 const list=(unconfirmed:boolean,stale:boolean):ContactFollowUpList=>{const own=rows.filter(r=>r.unconfirmed===unconfirmed&&r.stale===stale);return {count:Number(own[0]?.total??0),groupCount:Number(own[0]?.groups??0),items:own.map(({unconfirmed:_u,stale:_s,total:_t,groups:_g,grank:_r,gitem:_n,groupAt:_a,groupId:_i,...r})=>({...r,id:String(r.id),accountId:String(r.accountId),contactId:r.contactId==null?null:String(r.contactId),groupTotal:Number(r.groupTotal)}))};};
 return {unconfirmed:list(true,false),outcomes:list(false,false),expired:{unconfirmed:list(true,true),outcomes:list(false,true)}};
}
