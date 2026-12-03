import {z} from 'zod';
import {postJson} from '../helpers/apiClient';

const id=z.string().regex(/^[1-9]\d*$/);
/** POST /_api/leads_duplicates (owner decision 2026-12-02): admin only, «No son duplicados» for one pair of Duplicados, optional reason. */
export const schema=z.object({accountIds:z.tuple([id,id]).refine(([a,b])=>a!==b,'Elegí dos negocios distintos.'),reason:z.string().trim().max(1000).optional()}).strict();
/** Validated input. */
export type InputType=z.infer<typeof schema>;
/** `created`: false when the pair was already reviewed. */
export type OutputType={ok:true;created:boolean};
/** Marks a pair of Duplicados as not duplicates. */
export const postNotDuplicates=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/leads_duplicates',schema.parse(body),{fallback:'No se pudo guardar.'});
