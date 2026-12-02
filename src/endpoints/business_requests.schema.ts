import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';

const id=z.string().regex(/^[1-9]\d*$/);

/** GET /_api/business_requests: admins see every request, sellers their own. */
export const querySchema=z.object({status:z.literal('pending').optional()}).strict();
/** POST /_api/business_requests (spec 111 §API): a seller asks for a business or cancels her pending request. */
export const mutationSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),accountId:id,kind:z.enum(['transfer','assign']),requestKey:z.string().uuid()}).strict(),
 z.object({action:z.literal('cancel'),requestId:id}).strict(),
]);
/** Validated mutation. */
export type MutationInput=z.infer<typeof mutationSchema>;
/** A request as listed. The business name is shown; the current responsible is not (sellers never see another seller's name). */
export type BusinessRequest={id:string;accountId:string;code:string;businessName:string;city:string|null;kind:'transfer'|'assign';status:'pending'|'approved'|'rejected'|'cancelled';requesterName:string;decisionReason:string|null;createdAt:Date;decidedAt:Date|null};
/** GET response. */
export type OutputType={requests:BusinessRequest[]};
/** POST response. */
export type MutationOutput={id:string;status:string};

/** Lists requests. */
export const getBusinessRequests=(input:{status?:'pending'}={},init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/business_requests'+(input.status?'?status=pending':''),init,{fallback:'No se pudieron cargar los pedidos.'});
/** Creates or cancels a request. Reuse the same `requestKey` when retrying. */
export const saveBusinessRequest=(body:MutationInput):Promise<MutationOutput>=>postJson<MutationOutput>('/_api/business_requests',mutationSchema.parse(body),{fallback:'No se pudo guardar el pedido.'});
