import {z} from 'zod';
import {postJson} from '../helpers/apiClient';

const id=z.string().regex(/^[1-9]\d*$/);

/** POST /_api/business/verification (spec 111 §API, D6): «Marcar como verificado» and «Avisar que no existe». */
export const schema=z.discriminatedUnion('action',[
 z.object({action:z.literal('verify'),accountId:id}).strict(),
 z.object({action:z.literal('report_not_exists'),accountId:id,note:z.string().trim().max(500).optional()}).strict(),
]);
/** Validated input. */
export type InputType=z.infer<typeof schema>;
/** Response: `verify` says whether it changed anything; `report_not_exists` returns the report. */
export type OutputType={action:'verify';verified:true;changed:boolean}|{action:'report_not_exists';reportId:string};

/** Verifies a business or reports that it does not exist. */
export const saveBusinessVerification=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/business/verification',schema.parse(body),{fallback:'No se pudo guardar.'});
