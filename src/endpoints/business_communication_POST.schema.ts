import {z} from 'zod';
import {postJson} from '../helpers/apiClient';
import {businessStatuses,communicationHows,communicationOutcomes} from '../helpers/businessStatus';
import {nextChoices,nextStepOptions} from '../helpers/communicationOutcome';
import type {RegisterCommunicationResult} from '../helpers/registerCommunication';

const id=z.string().regex(/^[1-9]\d*$/);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** POST /_api/business/communication (spec 111 §API): «Registrar comunicación». */
export const schema=z.object({
 accountId:id,requestKey:z.string().uuid(),
 how:z.enum(communicationHows),outcome:z.enum(communicationOutcomes),
 next:z.discriminatedUnion('kind',[
  z.object({kind:z.literal('preset'),choice:z.enum(nextChoices)}).strict(),
  z.object({kind:z.literal('date'),date:day}).strict(),
  z.object({kind:z.literal('never')}).strict(),
  z.object({kind:z.literal('none')}).strict(),
 ]),
 note:z.string().trim().max(4000).optional(),
 fromTaskId:id.optional(),expectedStatus:z.enum(businessStatuses).optional(),
}).strict().superRefine((value,ctx)=>{
 // Cross validation of step 3 per outcome; the past-date rule and the status rule are checked on the server with the Argentine day.
 const options=nextStepOptions[value.outcome],next=value.next;
 const fail=(message:string)=>ctx.addIssue({code:'custom',path:['next'],message});
 if(next.kind==='preset'&&!options.presets.includes(next.choice))fail('Esa opción no corresponde a lo que pasó.');
 if(next.kind==='never'&&value.outcome!=='not_interested')fail('«Nunca» solo corresponde a No le interesa.');
 if(next.kind==='none'&&value.outcome!=='sold')fail('Elegí cuándo seguís.');
 if(value.outcome==='sold'&&next.kind!=='none')fail('Vendido no lleva fecha: la tarea de seguimiento se agenda sola.');
 if(next.kind==='date'&&!options.pick)fail('Esa opción no corresponde a lo que pasó.');
});
/** Validated input. */
export type InputType=z.infer<typeof schema>;
/** Response: new and previous status, verified mark, streak, the created task, the closed tasks and the pending sale. */
export type OutputType=RegisterCommunicationResult;

/** Registers a communication. Reuse the same `requestKey` when retrying after an error. */
export const registerCommunication=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/business/communication',schema.parse(body),{fallback:'No se pudo guardar. Revisá la conexión y reintentá.'});
