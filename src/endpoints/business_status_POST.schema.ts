import {z} from 'zod';
import {postJson} from '../helpers/apiClient';
import {businessStatuses,type BusinessStatus} from '../helpers/businessStatus';
import type {CreatedTask} from '../helpers/businessWorkflow';

const id=z.string().regex(/^[1-9]\d*$/);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const statusEnum=z.enum(businessStatuses);

/** POST /_api/business/status (spec 111 §API): manual status change from the status chip (tablero 6). */
export const schema=z.object({
 accountId:id,status:statusEnum,expectedStatus:statusEnum,
 retake:z.union([z.object({kind:z.literal('date'),date:day}).strict(),z.object({kind:z.literal('preset'),choice:z.enum(['in_3_months','in_6_months'])}).strict(),z.literal('never')]).optional(),
 reason:z.string().trim().max(500).optional(),
 /** Owner decision N7: optional «Registrar la venta» when the admin sets Cliente; a confirmed sale for that seller. */
 /** Leaving Vendido · por confirmar to a status other than Cliente rejects the sale (M-B): the day of the seller's «Retomar» step. */
 retakeOn:day.optional(),
 sale:z.object({sellerEmail:z.string().trim().email('Elegí quién hizo la venta.')}).strict().optional(),
}).strict().superRefine((value,ctx)=>{
 if(value.status==='not_interested'&&!value.retake&&!value.retakeOn)ctx.addIssue({code:'custom',path:['retake'],message:'Elegí si lo retomamos más adelante.'});
 if(value.sale&&value.status!=='client')ctx.addIssue({code:'custom',path:['sale'],message:'«Registrar la venta» solo corresponde a Cliente.'});
 if(value.status!=='not_interested'&&value.retake)ctx.addIssue({code:'custom',path:['retake'],message:'«Retomar» solo corresponde a No le interesa.'});
});
/** Validated input. */
export type InputType=z.infer<typeof schema>;
/** Response: the new status, the task the change created (Retomar or Preguntarle cómo le va) and the pending sale. */
export type OutputType={status:BusinessStatus;createdTask:CreatedTask|null;saleId:string|null};

/** Changes the status by hand. */
export const changeBusinessStatus=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/business/status',schema.parse(body),{fallback:'No se pudo cambiar el estado.'});
