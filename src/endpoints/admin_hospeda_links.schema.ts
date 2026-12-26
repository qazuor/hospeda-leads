import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import {salePreviousStatuses,type BusinessStatus} from '../helpers/businessStatus';
import {myBusinessRubros} from '../helpers/workflowCatalogs';
import type {LinkCandidate} from '../helpers/hospedaLinkRules';
import type {TimelineItem} from './business_timeline_GET.schema';

/** Status of a Hospeda link (`hospeda_links.status`). */
export const hospedaLinkStatuses=['suggested','confirmed','dismissed'] as const;
/** A link status. */
export type HospedaLinkStatus=(typeof hospedaLinkStatuses)[number];

const id=z.string().regex(/^[1-9]\d{0,17}$/,'Identificador inválido.');
const email=z.string().trim().email('Email inválido.').max(320);
const expectedVersion=z.number().int().positive();
const note=z.string().trim().max(1000).optional();

/** GET /_api/admin/hospeda/links (spec 113, «Clientes de Hospeda»): one tab, optional search (name, email, phone, H-number) and seller. */
export const listQuery=z.object({status:z.enum(hospedaLinkStatuses).default('suggested'),q:z.string().trim().max(200).optional(),seller:email.optional()}).strict();
/** GET /_api/admin/hospeda/links/:id: `accountId` picks the business of the side panel (default: the linked one; none for a suggestion). */
export const detailQuery=z.object({accountId:id.optional()}).strict();

/** Business chosen when confirming: an existing one, or a new one created from the Hospeda data with the «Agregar negocio» logic. */
const business=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('existing'),accountId:id}).strict(),
 z.object({kind:z.literal('create'),/** Needed when the vertical has no rubro (partner, tourist). */rubro:z.enum(myBusinessRubros).optional(),/** Create although a similar business blocks it. */confirmDuplicate:z.boolean().optional()}).strict(),
]);

/**
 * POST /_api/admin/hospeda/links/:id/decide. One submission (I2, I3): `confirm` links the business (or corrects / moves an already
 * confirmed link) with attribution, commission base and marks; `dismiss` discards a suggestion; `restore` undoes a dismissal.
 * `expectedVersion` is the version the admin saw (409 `LINK_CHANGED` when another admin decided first).
 */
export const decideSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('confirm'),expectedVersion,
  /** Optional on a confirmed link (keeps its business). */business:business.optional(),
  attribution:z.enum(['seller','none']),/** Default: the business's responsible. */sellerEmail:email.optional(),
  commissionBase:z.enum(['list','charged']).default('list'),fichaCompleta:z.boolean().default(false),note,
  /** Moving the link to another business: optional new status of the business it leaves, in the same transaction. */previousAccountStatus:z.enum(salePreviousStatuses).optional()}).strict(),
 z.object({action:z.literal('dismiss'),expectedVersion,note}).strict(),
 z.object({action:z.literal('restore'),expectedVersion}).strict(),
]);
/** Decide body as the screen builds it. */
export type DecideInput=z.input<typeof decideSchema>;

/** A business as the screen names it. */
export type LinkAccountRef={id:string;code:string;name:string;status:BusinessStatus};
/** One row of «Por vincular» / «Vinculados» (and the head of the detail). Hospeda personal data: admins only. */
export type HospedaLinkRow={
 id:string;version:number;status:HospedaLinkStatus;userId:string;vertical:string;
 listingName:string|null;userName:string|null;city:string|null;contact:{email:string|null;phone:string|null};
 plan:{name:string|null;cycle:string|null};trial:{status:'active'|'expired'|'converted'|null;endsAt:Date|null};firstPaymentAt:Date|null;subscriptionStatus:string|null;
 candidates:LinkCandidate[];account:LinkAccountRef|null;attribution:'seller'|'none'|null;sellerEmail:string|null;sellerName:string|null;
 commissionBase:'list'|'charged';fichaCompleta:boolean;note:string|null;decidedAt:Date|null;decidedByName:string|null;updatedAt:Date;closed:boolean;
};
/** List response; `counts` per tab. */
export type ListOutput={rows:HospedaLinkRow[];counts:Record<HospedaLinkStatus,number>};

/** CRM activity of a business, so the admin can judge whether the seller made the sale (§Pantalla, panel del negocio). */
export type AccountPanel=LinkAccountRef&{
 city:string|null;createdAt:Date;archived:boolean;responsible:{email:string;name:string}|null;
 pendingSale:{sellerEmail:string|null;sellerName:string|null;soldAt:Date}|null;
 tasks:{id:string;title:string;dueDate:string;kind:string;assigneeName:string|null}[];
 /** Business history (Historia), newest first: communications, responsible changes, tasks, status changes, creation. */history:TimelineItem[];
 /** Other Hospeda links of this business. */links:{id:string;userId:string;vertical:string;status:HospedaLinkStatus}[];
};
/** Contact data of a business the admin may link (live, not the stored snapshot), so she can recognize it before choosing. */
export type LinkBusinessInfo={
 id:string;status:BusinessStatus;archived:boolean;rubros:string[];city:string|null;address:string|null;phone:string|null;whatsapp:string|null;email:string|null;
 /** Main person first. */people:{name:string;position:string|null;phone:string|null;email:string|null}[];responsibleName:string|null;
};
/** Hospeda data of the client (admins only). */
export type HospedaClientData={
 user:{email:string|null;name:string|null;phones:string[];city:string|null;region:string|null;createdAt:Date|null;closed:boolean}|null;
 listings:{listingId:string;name:string|null;city:string|null;email:string|null;phone:string|null;whatsapp:string|null;status:string;publicUrl:string|null}[];
 client:{trialStatus:string|null;trialStartedAt:Date|null;trialEndsAt:Date|null;planName:string|null;billingCycle:string|null;subscriptionStatus:string|null;firstPaymentAt:Date|null}|null;
 payments:number;
};
/** Detail response. `businesses`: contact data of the candidates, the linked business and the picked one (trashed or merged ones are missing). `sellers`: active sellers (role user, never admins) who accepted their invitation (the attribution picker). */
export type DetailOutput={link:HospedaLinkRow;hospeda:HospedaClientData;account:AccountPanel|null;businesses:LinkBusinessInfo[];sellers:{email:string;displayName:string;role:'admin'|'user'}[]};
/** Decide response. `previousAccount`: the business the link left (it does not change by itself unless `previousAccountStatus` was sent). */
export type DecideOutput={
 link:{id:string;version:number;status:HospedaLinkStatus;accountId:string|null};account:LinkAccountRef|null;previousAccount:LinkAccountRef|null;created:boolean;
 task:{id:string;title:string;dueDate:string}|null;sale:{outcome:'confirmed'|'rejected'|'kept'}|null;
};
/** Query key of the pending counter (Administración and «Clientes de Hospeda» share it). */
export const HOSPEDA_PENDING_QUERY_KEY=['hospeda-pending'] as const;
/** GET /_api/admin/hospeda/pending: what waits for the admin (navigation counter): `links` to link plus `decisions` «Para decidir». */
export type PendingOutput={count:number;links:number;decisions:number};

/** Loads one tab of «Clientes de Hospeda». */
export const getHospedaLinks=(input:z.input<typeof listQuery>,init:RequestInit={}):Promise<ListOutput>=>{
 const p=listQuery.parse(input);
 const qs=new URLSearchParams({status:p.status,...(p.q?{q:p.q}:{}),...(p.seller?{seller:p.seller}:{})});
 return apiJson<ListOutput>('/_api/admin/hospeda/links?'+qs,init,{fallback:'No se pudieron cargar los clientes de Hospeda.'});
};
/** Loads one link with its candidates and the panel of a business. */
export const getHospedaLink=(linkId:string,input:z.input<typeof detailQuery>={},init:RequestInit={}):Promise<DetailOutput>=>{
 const p=detailQuery.parse(input);
 return apiJson<DetailOutput>(`/_api/admin/hospeda/links/${encodeURIComponent(id.parse(linkId))}?`+new URLSearchParams(p.accountId?{accountId:p.accountId}:{}),init,{fallback:'No se pudo cargar el cliente de Hospeda.'});
};
/** Confirms, corrects, dismisses or restores a link. */
export const decideHospedaLink=(linkId:string,body:DecideInput):Promise<DecideOutput>=>postJson<DecideOutput>(`/_api/admin/hospeda/links/${encodeURIComponent(id.parse(linkId))}/decide`,decideSchema.parse(body),{fallback:'No se pudo guardar la decisión.'});
/** Pending suggestions (admin navigation counter). */
export const getHospedaPending=(init:RequestInit={}):Promise<PendingOutput>=>apiJson<PendingOutput>('/_api/admin/hospeda/pending',init,{fallback:'No se pudo leer cuántos clientes de Hospeda faltan vincular.'});
