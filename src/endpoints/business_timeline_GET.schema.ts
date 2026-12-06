import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';
import type {MessageMediaView} from './messageMediaMaterial.schema';
import type {BusinessStatus,CommunicationHow,CommunicationOutcome} from '../helpers/businessStatus';

/** Filters of the «Historia» tab: Todo / Mensajes / Contactos / Notas. */
export const timelineFilters=['all','messages','contacts','notes'] as const;
/** A «Historia» filter. */
export type TimelineFilter=(typeof timelineFilters)[number];

/** GET /_api/business/timeline (spec 111 §API). */
export const schema=z.object({
 accountId:z.string().regex(/^[1-9]\d*$/),filter:z.enum(timelineFilters).default('all'),
 cursor:z.string().max(500).optional(),limit:z.coerce.number().int().min(1).max(100).default(40),
}).strict();
/** Query as the screen sends it. */
export type InputType=z.input<typeof schema>;

/** Origin of a status change: «Automático, al registrar la comunicación», «Cambiado a mano por {vendedor}», «Cambiado por el admin», «Confirmado / Rechazado por el admin», «Automático, desde Hospeda» (spec 113). */
export type TimelineStatusOrigin='automatic'|'seller'|'admin'|'sale_confirmed'|'sale_rejected'|'hospeda';
type Base={id:string;at:Date};
/** One entry of the timeline, discriminated by `kind`. Names of admins are never sent to sellers (`actorName` null, `byAdmin` true). */
export type TimelineItem=Base&(
 |{kind:'inbound';channel:string;text:string;subject:string|null;fromName:string|null;/** Spec 114: the file a WhatsApp message carried, with its material; null for any other message. */media?:MessageMediaView|null}
 |{kind:'outbound';channel:string;text:string;subject:string|null;actorName:string|null;media?:MessageMediaView|null}
 |{kind:'communication';how:CommunicationHow;outcome:CommunicationOutcome;note:string|null;actorName:string|null;byAdmin:boolean}
 |{kind:'note';noteId:string;body:string;authorName:string|null;byAdmin:boolean;canDelete:boolean}
 |{kind:'status_change';from:BusinessStatus|null;to:BusinessStatus;origin:TimelineStatusOrigin;/** Only when `origin='seller'`. */actorName?:string|null;/** Rejection reason or the reason of a manual change. */reason:string|null}
 |{kind:'verified';verified:boolean;actorName:string|null}
 |{kind:'assignment';fromName:string|null;toName:string|null;viaAssistant?:boolean}
 |{kind:'dnc';doNotContact:boolean;reason:string|null}
 |{kind:'referral';referred:boolean;/** Mode after / before the change (null on entries older than migration 077 or when not referred). */mode:'help'|'handover'|null;previousMode:'help'|'handover'|null}
 /** Smoke N4: from the commercial journal (`account_created`, `contact_created`, `contact_updated`). */
 |{kind:'business_created';actorName:string|null;viaAssistant?:boolean}
 |{kind:'person';added:boolean;personName:string|null;actorName:string|null;viaAssistant?:boolean}
 /** Smoke 2: an «Editar» of the business data (`account_updated` without a responsible change); `fields` are keys of `BUSINESS_DATA_FIELD_LABELS`. */
 |{kind:'data_updated';fields:string[];actorName:string|null;viaAssistant?:boolean}
 |{kind:'task_created';taskId:string;title:string;dueDate:string;taskKind:string}
 |{kind:'task_postponed';taskId:string;title:string;fromDate:string;toDate:string;reasonCode:string;reasonText:string|null}
 /** Smoke 3 m5: archived / unarchived, with the reason. */
 |{kind:'archived';archived:boolean;reason:string|null;actorName:string|null;byAdmin:boolean}
 /** Smoke 3 m5: a task the CRM or a person cancelled; `reason` is the result written on it. */
 |{kind:'task_cancelled';taskId:string;title:string;reason:string|null}
 /** Smoke 3 C11: WhatsApp or Instagram opened from the CRM; an attempt whose send was not confirmed, never a contact. */
 |{kind:'channel_opened';channel:string;actorName:string|null}
 /** Spec 113: an admin decision on the business's Hospeda link (confirmed, corrected, moved). Admins only. */
 |{kind:'hospeda_link';summary:string;actorName:string|null}
);
/** Response: newest first; `nextCursor` loads the next page. */
export type OutputType={items:TimelineItem[];nextCursor:string|null};

/** Loads one page of a business timeline. */
export const getBusinessTimeline=(input:InputType,init:RequestInit={}):Promise<OutputType>=>{
 const p=schema.parse(input);
 const qs=new URLSearchParams({accountId:p.accountId,filter:p.filter,limit:String(p.limit),...(p.cursor?{cursor:p.cursor}:{})});
 return apiJson<OutputType>('/_api/business/timeline?'+qs,init,{fallback:'No se pudo cargar la historia del negocio.'});
};
