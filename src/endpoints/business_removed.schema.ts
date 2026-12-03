import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';

/** GET /_api/business_removed (spec 111, admin): archived or trashed businesses, newest first, 50 per page. */
export const schema=z.object({kind:z.enum(['archived','deleted']),q:z.string().trim().max(120).default(''),page:z.coerce.number().int().min(1).max(10_000).default(1)}).strict();
/** Query of the list. */
export type InputType=z.input<typeof schema>;
/** One removed business. */
export type RemovedBusiness={id:string;code:string;nombre:string;ciudad:string|null;archivedAt:Date|null;deletedAt:Date|null;deletedByEmail:string|null;/** Smoke 3 C5: display name of who trashed it (the page shows it instead of the email). */deletedByName:string|null;deletionReason:string|null;contactCount:number};
/** GET response. */
export type OutputType={rows:RemovedBusiness[];total:number};
/** Page size of the list. */
export const REMOVED_PAGE_SIZE=50;
/** Loads archived (`kind: 'archived'`) or trashed (`kind: 'deleted'`) businesses. */
export const getRemovedBusinesses=(input:InputType,init:RequestInit={}):Promise<OutputType>=>{const p=schema.parse(input);return apiJson<OutputType>('/_api/business_removed?'+new URLSearchParams({kind:p.kind,q:p.q,page:String(p.page)}),init,{fallback:'No se pudo cargar la lista.'});};
