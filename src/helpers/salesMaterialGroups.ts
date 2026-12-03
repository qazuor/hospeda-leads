import type {SalesMaterial,SalesMaterialCategory} from '../endpoints/salesMaterials.schema';
import {salesMaterialFormat,type SalesMaterialFormat} from './salesMaterialTypes';
import {salesMaterialVerticalMatch} from './salesMaterialRelevance';
/** Status filter of «Material de venta» (spec 95): all active, only deliverables, only internal, only «Para tus redes» (spec 111 D18), or hidden (admins). */
export type SalesMaterialStatusFilter=''|'deliverable'|'internal'|'social'|'archived';
/** Kind filters: they go to the API as `kind`. */
const KIND_FILTERS=['deliverable','internal','social'] as const;
const kindFilter=(status:SalesMaterialStatusFilter):(typeof KIND_FILTERS)[number]|undefined=>(KIND_FILTERS as readonly string[]).includes(status)?status as (typeof KIND_FILTERS)[number]:undefined;
/** Filters of the screen. `search`, `categoryIds` and the kind go to the API; format and «archived only» are applied to the returned list. */
export type SalesMaterialFilters={search:string;categoryIds:string[];format:''|SalesMaterialFormat;status:SalesMaterialStatusFilter;/** Spec 102: a catalog vertical; «all verticals» material passes any of them. */vertical:string};
export const EMPTY_SALES_MATERIAL_FILTERS:SalesMaterialFilters={search:'',categoryIds:[],format:'',status:'',vertical:''};
/** True when any filter differs from the default (shows «Limpiar filtros»). */
export const hasSalesMaterialFilters=(f:SalesMaterialFilters):boolean=>!!(f.search.trim()||f.categoryIds.length||f.format||f.status||f.vertical);
/**
 * The API query for the filters. «Archivados» asks the server for archived material only (`status=archived`, admins), so the
 * 500-row limit is spent on them; sellers never send it.
 */
export function salesMaterialQuery({filters,search,admin}:{filters:SalesMaterialFilters;search:string;admin:boolean}){
 const archived=admin&&filters.status==='archived';
 return {search,categoryIds:filters.categoryIds.length?[...filters.categoryIds].sort():undefined,kind:kindFilter(filters.status),includeArchived:false,...(archived?{status:'archived' as const}:{})};
}
/**
 * Restates the filters on the client (all but the search text): active only unless «Archivados», the kind of Entregables/Internos, the categories, the format of the current version
 * and (spec 102) the vertical, which only lives here: a material for «all verticals» passes it.
 * While a new filter loads, the previous answer stays on screen (`keepPreviousData`); this keeps it from showing cards that do not match.
 */
export function filterSalesMaterials({materials,filters}:{materials:readonly SalesMaterial[];filters:SalesMaterialFilters}):SalesMaterial[]{
 return materials.filter(m=>(filters.status==='archived'?m.status==='archived':m.status==='active')
  &&(!kindFilter(filters.status)||m.kind===filters.status)
  &&(!filters.categoryIds.length||m.categories.some(c=>filters.categoryIds.includes(c.id)))
  &&(!filters.format||salesMaterialFormat({mimeType:m.currentVersion?.mimeType??null})===filters.format)
  &&(!filters.vertical||salesMaterialVerticalMatch({verticals:m.verticals??[],vertical:filters.vertical})!=='other'));
}
/** One section of the list. `key` is the category id or {@link UNCATEGORIZED_KEY}. */
export type SalesMaterialGroup={key:string;name:string;materials:SalesMaterial[]};
export const UNCATEGORIZED_KEY='none';
/**
 * Groups materials by category (spec 95): one section per category in the order of `categories` (categories the list does not know go after,
 * by name), «Sin categoría» last, empty sections left out. A material with several categories appears under each of them, so whoever
 * browses one category finds everything in it. With `onlyCategoryIds` (the category filter) only those sections are shown.
 */
export function groupSalesMaterials({materials,categories,onlyCategoryIds=[]}:{materials:readonly SalesMaterial[];categories:readonly SalesMaterialCategory[];onlyCategoryIds?:readonly string[]}):SalesMaterialGroup[]{
 const groups=new Map<string,SalesMaterialGroup>(),none:SalesMaterialGroup={key:UNCATEGORIZED_KEY,name:'Sin categoría',materials:[]};
 for(const m of materials){
  const own=onlyCategoryIds.length?m.categories.filter(c=>onlyCategoryIds.includes(c.id)):m.categories;
  if(!m.categories.length){if(!onlyCategoryIds.length)none.materials.push(m);continue;}
  for(const c of own){const group=groups.get(c.id)??{key:c.id,name:c.name,materials:[]};group.materials.push(m);groups.set(c.id,group);}
 }
 const order=new Map(categories.map((c,i)=>[c.id,i]));
 const sorted=[...groups.values()].sort((a,b)=>(order.get(a.key)??Infinity)-(order.get(b.key)??Infinity)||a.name.localeCompare(b.name,'es'));
 return none.materials.length?[...sorted,none]:sorted;
}
