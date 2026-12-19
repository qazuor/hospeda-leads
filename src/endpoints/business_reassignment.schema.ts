import {z} from 'zod';
import {apiJson,postJson,LONG_TIMEOUT_MS} from '../helpers/apiClient';
import type {ReassignmentPlan,ReassignmentUser} from '../helpers/businessReassignment';

/** Selected recipient emails. Omitted means every candidate seller. */
export const recipientsSchema=z.array(z.string().trim().email()).min(1).max(200);
export const postSchema=z.object({fingerprint:z.string(),recipients:recipientsSchema.optional()});
export type BusinessReassignmentPreview=ReassignmentPlan&{candidates:ReassignmentUser[]};
export async function getBusinessReassignmentPreview(recipients?:readonly string[]){
 const query=recipients?`?recipients=${encodeURIComponent(recipients.join(','))}`:'';
 const result=await apiJson<BusinessReassignmentPreview>(`/_api/business_reassignment${query}`,{},{fallback:'No se pudo preparar la vista previa.'});
 if(!result||!Array.isArray(result.users)||!Array.isArray(result.moves)||!Array.isArray(result.candidates))throw new Error('El servidor no devolvió una vista previa válida. Reiniciá el backend y volvé a intentarlo.');
 return result;
}
export async function executeBusinessReassignment(fingerprint:string,recipients?:readonly string[]){
 const result=await postJson<{ok:boolean;moved:number;plan:BusinessReassignmentPreview}>('/_api/business_reassignment',{fingerprint,...(recipients?{recipients}:{})},{fallback:'No se pudo ejecutar la redistribución.',timeoutMs:LONG_TIMEOUT_MS});
 if(!result?.ok)throw new Error('El servidor no confirmó la redistribución. Actualizá la vista previa antes de volver a intentar.');
 return result;
}
