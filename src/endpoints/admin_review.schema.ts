import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import type {StoredNewBusiness} from './business_requests.schema';
import {referralModes,type ReferralMode} from '../helpers/referralMode';

const id=z.string().regex(/^[1-9]\d*$/);

/** POST /_api/admin/review (spec 111 §API): actions of the «Para revisar» queue. */
export const mutationSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('confirm_sale'),saleId:id}).strict(),
 /** Owner decision N6: the reject also sets the day of the seller's «Retomar» task (not before today, checked on the server). */
 z.object({action:z.literal('reject_sale'),saleId:id,reason:z.string().trim().min(3).max(500),retakeOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Elegí cuándo retomar.')}).strict(),
 /** «Cancelar sus tareas»: cancels the business's contact tasks; the sale stays pending. */
 z.object({action:z.literal('cancel_sale_tasks'),saleId:id}).strict(),
 z.object({action:z.literal('approve_request'),requestId:id}).strict(),
 z.object({action:z.literal('reject_request'),requestId:id,reason:z.string().trim().max(500).optional()}).strict(),
 z.object({action:z.literal('report_archive'),reportId:id}).strict(),
 z.object({action:z.literal('report_trash'),reportId:id,reason:z.string().trim().min(3).max(1000)}).strict(),
 z.object({action:z.literal('report_dismiss'),reportId:id}).strict(),
 /** Referred business: «Cerrar ayuda» (help) or «Devolver al vendedor» (handover). */
 z.object({action:z.literal('referral_end'),accountId:id}).strict(),
 /** Referred business: switch between «Pedir ayuda» and «Pasárselo al admin». */
 z.object({action:z.literal('referral_mode'),accountId:id,mode:z.enum(referralModes)}).strict(),
]);
/** Validated action. */
export type MutationInput=z.infer<typeof mutationSchema>;
/** Business shown on a card: «{negocio} · {ciudad}». */
export type ReviewAccount={id:string;code:string;name:string;city:string|null};
/** One card of «Para revisar», oldest first. */
export type ReviewItem=
 |{kind:'sale';saleId:string;account:ReviewAccount;sellerName:string;soldAt:Date;rubro:string|null;/** Smoke 3 m1: the viewing admin marked it. */markedByMe?:true;/** Smoke 3 m1: another user (not the seller) marked it. */markedByName?:string;/** Pending contact tasks «Cancelar sus tareas» would cancel (smoke 2: off when 0). */openTasks:number}
 |{kind:'request';requestId:string;account:ReviewAccount;requesterName:string;ownerName:string|null;lastContactDays:number|null;groupCodes:string[];createdAt:Date;
   /** Kind of request: «pasámelo» (transfer), «asignámelo» (assign) or «Es otro negocio» (new_business). The card is chosen from it. */
   requestKind:'transfer'|'assign'|'new_business';
   /**
    * `new_business`: the business to create (`account` is the one that blocked it) and the seller's optional reason (owner decision N2);
    * null for the other kinds or when the stored draft is invalid.
    */
   newBusiness:StoredNewBusiness|null}
 |{kind:'not_exists';reportId:string;account:ReviewAccount;reporterName:string;note:string|null;createdAt:Date}
 /**
  * A business referred to the admin (role, not a person), in its mode: `help` («Pedir ayuda», stays with the seller) or `handover`
  * («Pasárselo al admin»). Stays until an admin closes the help or gives it back. `sellerName`: who referred it.
  */
 |{kind:'referral';account:ReviewAccount;mode:ReferralMode;sellerName:string|null;note:string|null;createdAt:Date};
/** GET response. */
export type OutputType={items:ReviewItem[];count:number};
/** POST response. `message` is the notice for the admin when a request no longer applies. */
export type MutationOutput={ok:true;message:string|null};

/** Loads the admin queue. */
export const getAdminReview=(init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/admin/review',init,{fallback:'No se pudo cargar lo que hay para revisar.'});
/** Applies one queue action. */
export const saveAdminReview=(body:MutationInput):Promise<MutationOutput>=>postJson<MutationOutput>('/_api/admin/review',mutationSchema.parse(body),{fallback:'No se pudo guardar.'});
