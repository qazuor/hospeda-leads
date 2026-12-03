import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';
import type {BusinessStatus} from '../helpers/businessStatus';

/**
 * GET /_api/search (spec 111 D14, §Ctrl+K): the «Tus negocios» / «Negocios» section of the palette. Sections and actions come from
 * `appNavigation.ts` and help from `user-guide.json` on the client; the server only searches businesses (name, code, phone, Instagram,
 * city, email, people and notes). Gestiones, management notes, tasks, files, messages and activities are no longer searched.
 */
export const searchQuery=z.object({q:z.string().trim().min(2).max(200)}).strict();
/** A business of the palette, with its code (D11), status chip and pending task summary. */
export type SearchBusiness={id:string;code:string;name:string;city:string|null;rubro:string|null;status:BusinessStatus;archived:boolean;doNotContact:boolean;
 pendingTasks:number;nextTaskDate:string|null;taskSummary:string;url:string};
/** Response: at most 8 businesses; a seller only finds her own, an admin every live one. */
export type SearchResponse={businesses:SearchBusiness[]};
export async function searchCrm(q:string,signal?:AbortSignal):Promise<SearchResponse>{
 return apiJson<SearchResponse>('/_api/search?'+new URLSearchParams({q}),{signal},{fallback:'No se pudo buscar en el CRM.'});
}
