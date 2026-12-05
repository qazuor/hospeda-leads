import {apiJson} from '../helpers/apiClient';
import type {EarningsCatalog} from '../helpers/earningsCatalog';

export type {EarningsCatalog};
/** Query key of the plans and prices catalog. */
export const EARNINGS_CATALOG_QUERY_KEY=['earnings-catalog'] as const;

/**
 * GET /_api/earnings/catalog (spec 113 P7): plans and prices for the simulator and the guide, from Hospeda or (`source: 'fallback'`) the
 * reference prices. No input.
 */
export const getEarningsCatalog=(init:RequestInit={}):Promise<EarningsCatalog>=>apiJson<EarningsCatalog>('/_api/earnings/catalog',init,{fallback:'No se pudieron cargar los planes y precios.'});
