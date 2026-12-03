import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import {myBusinessRubros} from '../helpers/workflowCatalogs';

const id=z.string().regex(/^[1-9]\d*$/);

/** GET /_api/business_requests: admins see every request, sellers their own. */
export const querySchema=z.object({status:z.literal('pending').optional()}).strict();
const optional=(max:number)=>z.string().trim().max(max).nullable().optional();
/**
 * The business a blocked seller asks the admin to create («Es otro negocio, pedirle al admin»): the «Agregar negocio» form, with the same
 * limits as `account_save`. City and rubro are required, like when she creates it herself. «WhatsApp o celular» goes to `whatsapp`, the
 * optional «Teléfono fijo» to `telefono`.
 */
export const newBusinessDraftSchema=z.object({nombre:z.string().trim().min(1).max(300),ciudad:z.string().trim().min(1).max(200),rubro:z.enum(myBusinessRubros),
 whatsapp:optional(60),telefono:optional(60),perfilInstagram:optional(120),personName:z.string().trim().min(1).max(300).optional(),personRole:z.string().trim().max(200).optional()}).strict();
/** Draft of a `new_business` request. */
export type NewBusinessDraft=z.infer<typeof newBusinessDraftSchema>;
/** Owner decision N2: the optional «¿Por qué es otro negocio?» of a `new_business` request (same limit as other short reasons). */
export const newBusinessReasonSchema=z.string().trim().max(500);
/**
 * What a `new_business` request stores in `crm_business_requests.new_business`: the draft plus, when the seller wrote one, her reason
 * (owner decision N2). Approval only reads the draft fields; the reason is shown to the admin in «Para revisar».
 */
export const storedNewBusinessSchema=newBusinessDraftSchema.extend({reason:newBusinessReasonSchema.min(1).optional()}).strict();
/** Stored `new_business` payload: the draft and the optional reason. */
export type StoredNewBusiness=z.infer<typeof storedNewBusinessSchema>;
/**
 * POST /_api/business_requests (spec 111 §API): a seller asks for a business, asks the admin to create a business that the duplicate check
 * blocked (`create_new`, owner decision 2026-12-02) or cancels her pending request.
 */
export const mutationSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),accountId:id,kind:z.enum(['transfer','assign']),requestKey:z.string().uuid()}).strict(),
 z.object({action:z.literal('create_new'),business:newBusinessDraftSchema,reason:newBusinessReasonSchema.optional(),requestKey:z.string().uuid()}).strict(),
 z.object({action:z.literal('cancel'),requestId:id}).strict(),
]);
/** Validated mutation. */
export type MutationInput=z.infer<typeof mutationSchema>;
/**
 * A request as listed. The business name is shown; the current responsible is not (sellers never see another seller's name). For
 * `new_business` the business is the one that blocked the seller and `newBusinessName` the one she asked to create.
 */
export type BusinessRequest={id:string;accountId:string;code:string;businessName:string;city:string|null;kind:'transfer'|'assign'|'new_business';newBusinessName:string|null;status:'pending'|'approved'|'rejected'|'cancelled';requesterName:string;decisionReason:string|null;createdAt:Date;decidedAt:Date|null};
/** GET response. */
export type OutputType={requests:BusinessRequest[]};
/** POST response. */
export type MutationOutput={id:string;status:string};

/** Lists requests. */
export const getBusinessRequests=(input:{status?:'pending'}={},init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/business_requests'+(input.status?'?status=pending':''),init,{fallback:'No se pudieron cargar los pedidos.'});
/** Creates or cancels a request. Reuse the same `requestKey` when retrying. */
export const saveBusinessRequest=(body:MutationInput):Promise<MutationOutput>=>postJson<MutationOutput>('/_api/business_requests',mutationSchema.parse(body),{fallback:'No se pudo guardar el pedido.'});
