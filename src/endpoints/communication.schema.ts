import type {RecentActivity} from '../helpers/recentContact';
import type {TemplateMaterialWarning} from '../helpers/templateMaterials';
import {z} from 'zod';
import {composerChannelOf} from '../helpers/instagramChat';
import {apiJson,postJson,LONG_TIMEOUT_MS} from '../helpers/apiClient';
import type {MessageMaterial} from './salesMaterials.schema';
import type {EmailEngagement} from '../helpers/emailEngagement';
const id=z.string().regex(/^[1-9]\d*$/),uuid=z.string().uuid(),channel=z.enum(['email','whatsapp','call','social','other']);
/** Purpose of an outgoing contact. Spec 111: always required, since there is no management context any more. */
/** Purposes a NEW message can carry. `verification` (business verification, retired 2026-12-19) stays valid only when reading old rows. */
const purpose=z.enum(['first_contact','resume','relationship','care','operations','other'],{message:'Ese propósito ya no está disponible. Elegí otro.'});
/** Channels the composer prepares. `instagram` is stored as `social` with `destination_detail='instagram'` (spec 92). */
const composerChannel=z.enum(['email','whatsapp','instagram']);
export type ComposerChannel=z.infer<typeof composerChannel>;
/** A stale draft the seller chose to discard before starting again; the revision guards against a concurrent edit or use. */
/** Longest message body a draft can hold (`edit` and the material actions use the same cap). */
export const MESSAGE_BODY_MAX_LENGTH=50000;
/** Conflict text of a stale draft revision; the composer treats it as a concurrent edit and reloads. */
export const DRAFT_CHANGED_MESSAGE='El borrador cambió o ya fue utilizado.';
const discardDraft=z.object({id:uuid,revision:z.number().int()}).optional();
/**
 * Body of POST /_api/communication. Spec 111 removed `prepare` (per management), `outcome`, `response_create`, `response_correct` and
 * `interaction_correct`: they fail validation (400). No action carries `leadId`; `prepare_general` is the only prepare.
 */
export const communicationMutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('prepare_general'),id:uuid,accountId:id,contactId:id.nullable(),channel:composerChannel,purpose,otherPurpose:z.string().trim().max(300).nullable(),templateId:id.nullable(),variation:z.number().int().min(0).max(1000).optional(),discardDraft}),
 z.object({action:z.literal('manual_start'),id:uuid,accountId:id,contactId:id.nullable(),channel:z.enum(['call','social','other']),purpose,otherPurpose:z.string().trim().max(300).nullable(),recipient:z.string().trim().min(1).max(500),recipientName:z.string().trim().max(300),destination:z.string().trim().max(500).nullable(),body:z.string().max(50000),result:z.enum(['manual_sent','manual_no_contact']).nullable(),templateId:id.nullable(),variation:z.number().int().min(0).max(1000).optional()}),
 z.object({action:z.literal('manual_complete'),id:uuid,result:z.enum(['manual_sent','manual_no_contact','manual_not_done']),summary:z.string().trim().min(1).max(4000)}),
 z.object({action:z.literal('inbound_register'),id:uuid,inboundId:uuid,/** Spec 99 §3.4: what the screen shows. Omitted (undefined) keeps the received row's value; null clears it («El negocio», «No, es una respuesta nueva», «Ninguna»). */contactId:id.nullable().optional(),linkedMessageId:uuid.nullable().optional(),/** «No, es una respuesta nueva»: resolves no open send (spec 96 §10.1, owner decision 31/10/2026). */newReply:z.literal(true).optional(),category:z.enum(['interested','information','later','rejected','not_now','operational','do_not_contact','other']),summary:z.string().trim().min(1).max(4000),otherDetail:z.string().trim().max(500).nullable(),confirmDoNotContact:z.boolean().optional()}),
 z.object({action:z.literal('inbound_dismiss'),id:uuid,inboundId:uuid,reason:z.string().trim().min(3).max(500)}),
 z.object({action:z.literal('email_resolve_uncertain'),id:uuid,messageId:uuid,outcome:z.enum(['sent','not_sent']),reason:z.string().trim().min(10).max(500)}),
 z.object({action:z.literal('inbound_reply'),id:uuid,inboundId:uuid,bodyHtml:z.string().max(50000),recipient:z.string().email().max(320).optional()}),
 z.object({action:z.literal('auto_registration_void'),id:uuid,reason:z.string().trim().min(3).max(500)}),
 z.object({action:z.literal('cancel_draft'),id:uuid,revision:z.number().int()}),
 z.object({action:z.literal('edit'),id:uuid,revision:z.number().int(),subject:z.string().max(500),body:z.string().max(MESSAGE_BODY_MAX_LENGTH)}),
 z.object({action:z.literal('dispatch'),id:uuid,revision:z.number().int(),confirm:z.literal(true)}),
 z.object({action:z.literal('material_add'),id:uuid,revision:z.number().int(),materialId:uuid,attach:z.boolean()}),
 z.object({action:z.literal('material_remove'),id:uuid,revision:z.number().int(),shareId:uuid}),
 z.object({action:z.literal('material_attach'),id:uuid,revision:z.number().int(),shareId:uuid,attach:z.boolean()}),
 /** «Reintentar sin adjuntos»: `id` is the new draft (idempotency key), `messageId` the email Brevo refused. */
 z.object({action:z.literal('material_retry_without_attachments'),id:uuid,messageId:uuid}),
 z.object({action:z.literal('restrict'),accountId:id,contactId:id.nullable(),channel:z.enum(['email','whatsapp','call','social','other']),reason:z.string().trim().min(3).max(1000)}),
 z.object({action:z.literal('lift'),id,reason:z.string().trim().min(3).max(1000)}),
]);
export type CommunicationMutation=z.infer<typeof communicationMutation>;
export type Message={/** Spec 93, read-only: Brevo delivery, opens, clicks and spam of a sent email (null without linked events; only on GET). */emailEngagement?:EmailEngagement|null;id:string;accountId:string;contactId:string|null;channel:'email'|'whatsapp'|'call'|'social'|'other';recipient:string;recipientName:string;subject:string;body:string;htmlBody:string|null;textBody:string|null;templateSnapshot:any;ownerEmail:string;activityId:string|null;outboxId:string|null;taskId:string|null;status:string;revision:number;lastInteractionAt:Date|null;lastActorEmail:string|null;createdAt:Date;updatedAt:Date;autoRegistrationId?:string|null;autoRegistrationUserEmail?:string|null;purpose?:string|null;otherPurpose?:string|null;destinationDetail?:string|null;/** Provider id (Brevo, WhatsApp or the Instagram echo `mid`); read-only. */externalId?:string|null;/** Confirmation source derived from the immutable communication journal (E1). */confirmationSource?:'userscript'|'instagram'|'manual';contentHash?:string|null;summary?:string|null;completedAt?:Date|null;completedByEmail?:string|null;/** Sales material links of the message (spec 89 §8.4). */materials?:MessageMaterial[];/** Outcome recorded on the message's activity (only on GET). */activityOutcome?:string|null};
/** `reusedDraft` is set when prepare returns an earlier draft of the same seller, recipient and model instead of a new one (report item 1.14). */
/** A contact left without "¿Cómo salió?" (decision 2B); it stays pending until an outcome is recorded. */
export type PendingOutcome={id:string;accountId:string;accountName:string;contactId:string|null;channel:string;status:string;purpose:string|null;recipientName:string;lastInteractionAt:Date;externalId?:string|null;destinationDetail?:string|null;ownerEmail?:string;confirmationSource?:'userscript'|'instagram'|'manual';/** Spec 100 §6: sends in this item's group on the server, before the per-group cap of 10 (1 for «¿Lo enviaste?»); older servers omit it. */groupTotal?:number};
/**
 * One follow-up list: its newest `items` (up to the server limit), the full `count` of sends and `groupCount`, the groups the
 * limit and the counts use (spec 100 §6). For «¿Lo enviaste?» a group is one send; for «Anotá cómo salió» it is one business (spec 111).
 */
export type ContactFollowUpList={items:PendingOutcome[];count:number;groupCount:number};
/**
 * Spec 99 §3.6 and spec 100 §7: «¿Lo enviaste?» (`unconfirmed`) and «Anotá cómo salió» (`outcomes`) with only what has not expired,
 * and `expired` with what did (unconfirmed after 72 h, a business group 7 days after its newest send). Expiring writes nothing.
 */
export type ContactFollowUps={unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList;expired:{unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList}};
/** `materialWarnings`: template materials that `prepare` left out (archived, internal, missing) or could only link (spec 89 §9). */
/**
 * `instagramAutoConfirm` / `instagramShared` (spec 92 §2.6) come with an Instagram prepare: whether Meta's echo can confirm the send and whether
 * another business has the same username. Only booleans; older responses and reloads omit them.
 */
export type PreparedMessage=Message&{channel:'email'|'whatsapp'|'social';reusedDraft?:boolean;materialWarnings?:TemplateMaterialWarning[];instagramAutoConfirm?:boolean;instagramShared?:boolean;/** Spec 97: the learned Instagram chat page of the username for the Hospeda account. */instagramThreadId?:string|null};
/**
 * The prepare request that discards `draft` and starts again from the same business, recipient, purpose and model. Spec 111:
 * `prepare_general` is the only prepare, so every draft is rebuilt with it; `id` is the new idempotency key.
 */
export function restartDraftRequest(draft:PreparedMessage,id:string):CommunicationMutation{
 const templateId=draft.templateSnapshot?.id==null?null:String(draft.templateSnapshot.id);
 const parsedPurpose=purpose.safeParse(draft.purpose);
 return {action:'prepare_general',id,accountId:String(draft.accountId),contactId:draft.contactId==null?null:String(draft.contactId),channel:composerChannelOf(draft),purpose:parsedPurpose.success?parsedPurpose.data:'other',otherPurpose:draft.otherPurpose??(parsedPurpose.success&&parsedPurpose.data!=='other'?null:'Contacto anterior'),templateId,discardDraft:{id:draft.id,revision:draft.revision}};
}
/** Rows per list (messages, received messages, responses) that GET /_api/communication returns, newest first. */
export const COMMUNICATION_LIST_LIMIT=200;
export type InboundMessage={id:string;channel:string;channelDetail?:string|null;receivedAt:Date;fromAddress:string;fromName:string;subject:string;textBody:string;status:string;isAutomatic:boolean;autoRegistrationId?:string|null;autoRegistrationUserEmail?:string|null;matchMethod:string;/** Person the message came from (stored on receipt), when known. */contactId?:string|null;/** Spec 99 §3.5: first CRM reply with evidence of sending; it is then «Respondido desde el CRM», not «Por revisar». */repliedAt?:Date|null;linkedMessageId:string|null;responseId:string|null;attachments:unknown[];canReply:boolean;replyAvailable:boolean;replyRestricted:boolean};
/** A registered response as GET /_api/communication returns it. `resolvedTaskTitles` (spec 90) lists the tasks it completed and `hasInbound` whether a received message is linked; older servers omit them. */
export type CommunicationResponse={id:string;accountId?:string;contactId?:string|null;channel:string;recipient?:string;recipientName?:string;linkedMessageId?:string|null;category:string;summary:string;exactText:string|null;otherDetail?:string|null;actorEmail:string;occurredAt:Date;resolvedTaskTitles?:string[]|null;/** True when a received message is linked to this response (spec 90); older servers omit it. */hasInbound?:boolean};
export type InboundReview={id:string;channel:string;accountId:string;accountName:string;fromAddress:string;fromName:string;subject:string;textBody:string;receivedAt:Date};
export type CommunicationDetail={/** Spec 91 §12: the caller's previous visit to this business «Comunicación» tab (null on the first one); older servers omit it. */lastSeenAt?:Date|null;/** Spec 99 §3.6: the viewer's own «Envíos sin confirmar» and «Anotá cómo salió» here (decision 2B); older servers omit it. */followUps?:ContactFollowUps;templatePicks?:Record<string,Record<string,string>>;messages:Message[];recentMessages:Message[];/** Owner decision 2026-12-02: «Registrar comunicación» contacts inside `recentContactHours` (newest first, at most 20); older servers omit it. */recentActivities?:RecentActivity[];restrictions:any[];/** Every active restriction of the business (no cap), for blocking checks. */activeRestrictions?:any[];responses:CommunicationResponse[];inbound?:InboundMessage[];replyAvailable?:boolean;recentContactHours:number;webhookConfigured:boolean};
export async function postCommunication(body:CommunicationMutation):Promise<any>{return postJson<any>('/_api/communication',communicationMutation.parse(body),{timeoutMs:LONG_TIMEOUT_MS});}
/** The communication of a business (spec 111: always by business). */
export async function getCommunication(accountId:string,includeVoided=false):Promise<CommunicationDetail>{return apiJson<CommunicationDetail>('/_api/communication?accountId='+encodeURIComponent(accountId)+(includeVoided?'&includeVoided=1':''));}
export async function getInboundReview():Promise<{rows:InboundReview[]}>{return apiJson('/_api/inbound/review');}
/** Spec 91 §12: input of POST /_api/communication/seen. `seenAt` is the newest loaded item's time, never the client clock. */
export const communicationSeenInput=z.object({accountId:id,seenAt:z.date()});
export type CommunicationSeenInput=z.infer<typeof communicationSeenInput>;
/** Marks the caller's visit to a business «Comunicación» tab. It writes only the caller's own read state: not contact, not history. */
export async function markCommunicationSeen(input:CommunicationSeenInput):Promise<{lastSeenAt:Date}>{return postJson('/_api/communication/seen',communicationSeenInput.parse(input));}
