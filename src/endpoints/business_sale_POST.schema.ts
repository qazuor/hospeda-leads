import {z} from 'zod';
import {postJson} from '../helpers/apiClient';
import type {BusinessStatus} from '../helpers/businessStatus';

const id=z.string().regex(/^[1-9]\d*$/);

/** POST /_api/business/sale (spec 111 §API): the admin confirms or rejects a pending sale. */
export const schema=z.discriminatedUnion('action',[
 z.object({action:z.literal('confirm'),saleId:id}).strict(),
 z.object({action:z.literal('reject'),saleId:id,reason:z.string().trim().min(3).max(500),/** Day of the seller's «Retomar» task (owner decision N6). */retakeOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Elegí cuándo retomar.')}).strict(),
]);
/** Validated input. */
export type InputType=z.infer<typeof schema>;
/** Response: the business and its status after the decision. */
export type OutputType={accountId:string;status:BusinessStatus};

/** Confirms or rejects a sale (admin). */
export const decideSale=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/business/sale',schema.parse(body),{fallback:'No se pudo guardar la decisión sobre la venta.'});
