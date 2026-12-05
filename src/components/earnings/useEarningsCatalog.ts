import {useQuery} from '@tanstack/react-query';
import {EARNINGS_CATALOG_QUERY_KEY,getEarningsCatalog} from '../../endpoints/earnings_catalog.schema';
import {catalogNotice,fallbackEarningsCatalog,type EarningsCatalog} from '../../helpers/earningsCatalog';

/** What the simulator and the guide need from the catalog: null while loading; on error the reference prices (`failed`). */
export type EarningsCatalogState={catalog:EarningsCatalog|null;failed:boolean;notice:string|null};
const CATALOG_STALE_TIME_MS=10*60*1000;

/**
 * Spec 113 P7: plans and prices for the simulator and the guide. A failing request falls back to the reference prices of
 * `earningsPolicy.ts` so both pages keep working; the notice says which prices are shown.
 */
export function useEarningsCatalog():EarningsCatalogState {
 const query=useQuery({queryKey:EARNINGS_CATALOG_QUERY_KEY,queryFn:({signal})=>getEarningsCatalog({signal}),staleTime:CATALOG_STALE_TIME_MS});
 if(query.data)return {catalog:query.data,failed:false,notice:catalogNotice({catalog:query.data})};
 if(query.isError){
  const catalog=fallbackEarningsCatalog();
  return {catalog,failed:true,notice:`No pudimos cargar los precios de Hospeda. ${catalogNotice({catalog})}`};
 }
 return {catalog:null,failed:false,notice:null};
}
