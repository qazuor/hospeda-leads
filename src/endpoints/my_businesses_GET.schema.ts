import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';
import type {MyBusinessChip,MyBusinessRow} from '../helpers/myBusinesses';
import {myBusinessChips,myBusinessRubros,myBusinessSorts} from '../helpers/workflowCatalogs';

/** GET /_api/my_businesses (spec 111 §API): «Mis negocios», basic mode. `responsible` is ignored for sellers. */
export const schema=z.object({
 chip:z.enum(myBusinessChips).default('all'),
 q:z.string().trim().max(120).optional(),city:z.string().max(200).optional(),rubro:z.enum(myBusinessRubros).optional(),
 sort:z.enum(myBusinessSorts).default('urgent'),
 responsible:z.union([z.string().email(),z.literal('none'),z.literal('all')]).optional(),
 page:z.coerce.number().int().min(1).default(1),
}).strict();
/** Query as the screen sends it. */
export type InputType=z.input<typeof schema>;
/** One row of the list. */
export type BusinessRow=MyBusinessRow;
/** Response: the page (50 rows), the total under the chip, the count of every chip and the cities of the seller's businesses. */
export type OutputType={rows:BusinessRow[];total:number;counts:Record<MyBusinessChip,number>;cities:string[]};

/** Loads «Mis negocios». */
export const getMyBusinesses=(input:InputType,init:RequestInit={}):Promise<OutputType>=>{
 const p=schema.parse(input);
 const qs=new URLSearchParams(Object.entries(p).filter(([,v])=>v!==undefined&&v!=='').map(([k,v])=>[k,String(v)]));
 return apiJson<OutputType>('/_api/my_businesses?'+qs,init,{fallback:'No se pudieron cargar tus negocios.'});
};
