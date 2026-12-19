/** Values «Agregar negocio» opens with: the phone or Instagram of a chat without a business (query params of `/accounts/new`). */
export type BusinessPrefill={telefono?:string;instagram?:string};
import {normalizeInstagramUsername} from './instagramChat';

/** Query params of «Buscar o crear en el CRM» (spec 98 §17): `q` is the search, `createPhone` / `createInstagram` the creation prefill. */
export const SEARCH_OR_CREATE_PARAMS=['q','createPhone','createInstagram'] as const;
/** What the Negocios list does with them: apply `query`, and offer creating a business with `prefill` when nothing is found. */
export type SearchOrCreate={query:string;prefill:BusinessPrefill|null};

/** Shown instead of «Crear negocio con este…» when filters are active: the business may exist but be hidden by them. */
export const SEARCH_OR_CREATE_FILTERS_HINT='Hay filtros activos que pueden ocultar el negocio. Buscá en todos los negocios antes de crearlo.';
const PHONE=/^\+?\d{6,20}$/;
/**
 * Reads the params the user script panels put in the Negocios link. Null without a usable `q`. A prefill is kept only when it is a plain phone
 * (6–20 digits, optionally with a leading `+`) or a valid Instagram username; anything else is ignored (the search still applies). Never creates anything.
 */
export function readSearchOrCreate(params:URLSearchParams):SearchOrCreate|null{
 const query=(params.get('q')??'').trim().slice(0,200);
 if(!query)return null;
 const phone=(params.get('createPhone')??'').trim(),instagram=normalizeInstagramUsername(params.get('createInstagram'));
 const prefill:BusinessPrefill|null=instagram?{instagram:'@'+instagram}:PHONE.test(phone)?{telefono:phone}:null;
 return {query,prefill};
}

/** What «Agregar negocio» opens with (`/accounts/new?nombre=…&telefono=…`): the search text of step 1 and the business name for the form. */
export type AddBusinessParams={q:string;nombre:string};
const stripControl=(value:string)=>value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
/**
 * Reads the params the user script «Crear negocio» button (and «Buscar o crear») put in `/accounts/new`. A phone or Instagram is what step 1 searches
 * (the strongest duplicate check); with only a name, the name is searched. `nombre` always prefills the form. Lengths are capped and control
 * characters removed; nothing is ever submitted by the params.
 */
export function readAddBusinessParams(params:URLSearchParams):AddBusinessParams{
 const nombre=stripControl(params.get('nombre')??'').slice(0,300);
 const contact=stripControl(params.get('telefono')??params.get('instagram')??'').slice(0,120);
 return {q:contact||nombre.slice(0,120),nombre};
}
