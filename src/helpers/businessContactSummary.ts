import {sql,type RawBuilder} from 'kysely';
import {relativeAgo} from './crmDates';
import {communicationHowLabels,communicationOutcomeLabels,type CommunicationHow,type CommunicationOutcome} from './businessStatus';

/**
 * Spec 111 (§Último contacto): one SQL source for a business's last contact and next task, reused by «Mis negocios», the business page,
 * Inicio and MCP, plus the pure text of the «Último contacto» column. Opening a channel, saving a draft or `whatsapp_opened` never count.
 */

/** Outgoing message statuses that prove a send. */
export const SENT_MESSAGE_STATUSES=['manual_sent','accepted','delivery_confirmed','replied'] as const;

/** Channel of a contact, as shown on screen. */
export type ContactChannel='whatsapp'|'email'|'instagram'|'call'|'other';
/** Screen label of each contact channel. */
export const contactChannelLabels:Readonly<Record<ContactChannel,string>>={whatsapp:'WhatsApp',email:'Email',instagram:'Instagram',call:'Llamada',other:'Otro'};

/** Last contact row produced by `lastContactLateral` (keys camelCased by the db plugin). */
export type LastContact=
 |{kind:'communication';at:Date|string;channel:null;how:CommunicationHow;outcome:CommunicationOutcome}
 |{kind:'outbound'|'inbound';at:Date|string;channel:ContactChannel;how:null;outcome:null};

/**
 * `LEFT JOIN LATERAL (...) <alias> ON true` with the most recent of: (a) registered communication (`crm_activities.how` set, not deleted),
 * (b) outgoing message with evidence of sending, (c) associated incoming message (not dismissed and not voided; a captured outgoing echo
 * counts as outgoing). Columns: `<alias>.kind`, `.at`, `.channel`, `.how`, `.outcome`. Each branch is served by an index of 024/043/072.
 */
export function lastContactLateral({accountId,alias='last_contact'}:{accountId:RawBuilder<unknown>;alias?:string}):RawBuilder<unknown> {
 const sent=sql.join(SENT_MESSAGE_STATUSES.map(s=>sql`${s}`));
 return sql`LEFT JOIN LATERAL (
  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
     WHERE act.account_id=${accountId} AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
   UNION ALL
   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
     FROM crm_messages m WHERE m.account_id=${accountId} AND m.status IN (${sent}) ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
   UNION ALL
   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
     FROM crm_inbound_messages i WHERE i.account_id=${accountId} AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
  ) x ORDER BY x.at DESC LIMIT 1
 ) ${sql.raw(alias)} ON true`;
}

/**
 * `LEFT JOIN LATERAL (...) <alias> ON true` with the first pending, not deleted task of the business (overdue first: by due date, then
 * time, then id) and the pending count. With `assigneeEmail` it only considers tasks assigned to that user («Próximo paso» of
 * «Mis negocios»); without it, any assignee (banner «Próxima tarea» of the business page). Columns: `.id`, `.title`, `.due_date`,
 * `.due_at`, `.kind`, `.origin`, `.pending_count`.
 */
export function nextTaskLateral({accountId,assigneeEmail,alias='next_task'}:{accountId:RawBuilder<unknown>;assigneeEmail?:string|null;alias?:string}):RawBuilder<unknown> {
 const mine=assigneeEmail?sql`AND t.assigned_user_email=${assigneeEmail}`:sql``;
 return sql`LEFT JOIN LATERAL (
  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
  WHERE t.account_id=${accountId} AND t.status='pending' AND t.deleted_at IS NULL ${mine}
  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
 ) ${sql.raw(alias)} ON true`;
}

/**
 * Text of the «Último contacto» column. Incoming: «Te respondió · {canal} · {hace cuánto}». Outgoing: «{canal} · {hace cuánto}» over
 * «Le escribiste». Registered: «{Cómo fue} · {hace cuánto}» over the «¿Qué pasó?» label, plus «· N intentos» from 2 consecutive no-answers.
 * Without any: «Nunca contactado».
 */
export function lastContactText({lastContact,noAnswerStreak=0,now=new Date()}:{lastContact:LastContact|null;noAnswerStreak?:number;now?:Date}):{line:string;detail:string|null} {
 if(!lastContact)return {line:'Nunca contactado',detail:null};
 const ago=relativeAgo(lastContact.at,now);
 if(lastContact.kind==='communication'){
  const attempts=noAnswerStreak>=2?` · ${noAnswerStreak} intentos`:'';
  return {line:`${communicationHowLabels[lastContact.how]} · ${ago}`,detail:`${communicationOutcomeLabels[lastContact.outcome]}${attempts}`};
 }
 const channel=contactChannelLabels[lastContact.channel];
 return lastContact.kind==='inbound'?{line:`Te respondió · ${channel} · ${ago}`,detail:null}:{line:`${channel} · ${ago}`,detail:'Le escribiste'};
}
