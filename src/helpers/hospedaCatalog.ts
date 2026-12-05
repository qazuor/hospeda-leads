import {sql,type Kysely} from 'kysely';
import {db} from './db';
import type {DB,JsonValue} from './schema';
import {hospedaPullConfig} from './hospedaConfig';
import {hospedaCatalogSchema} from './hospedaContract';
import {earningsCatalogFromHospeda,fallbackEarningsCatalog,type EarningsCatalog} from './earningsCatalog';

/**
 * Spec 113 P7 (§Catálogo de planes y precios): reads Hospeda's plans and prices (`GET {HOSPEDA_API_URL}/api/v1/integrations/catalog`,
 * header `x-hospeda-integration-key`, `If-None-Match` with the stored ETag) on server start, every 6 h and after a live `catalog.changed`
 * event, and keeps only the latest valid version in `hospeda_catalog`. A 304 only touches `fetched_at`. A failure (HTTP error, timeout,
 * invalid JSON or shape) is logged without secrets or payloads and the last valid version stays. Only while the integration is enabled.
 */

/** Interval of the server timer. */
export const HOSPEDA_CATALOG_INTERVAL_MS=6*60*60*1000;
const REQUEST_TIMEOUT_MS=15000;

/** Result of one read: `stored` = a new valid version was saved, `not_modified` = 304. */
export type CatalogFetchResult={ok:true;status:'stored'|'not_modified'}|{ok:false;error:string};

/** One read of the catalog; null when the integration or its API settings are off. Never rejects. */
export async function fetchHospedaCatalog({fetchImpl=fetch,database=db}:{fetchImpl?:typeof fetch;database?:Kysely<DB>}={}):Promise<CatalogFetchResult|null> {
 const config=hospedaPullConfig();
 if(!config)return null;
 try{
  // The ETag is sent only for a stored version that still validates with the current schema; otherwise a full read replaces it.
  const stored=await database.selectFrom('hospedaCatalog').select(['etag',sql<string>`catalog::text`.as('raw')]).where('id','=',true).executeTakeFirst();
  const storedValid=!!stored&&hospedaCatalogSchema.safeParse(JSON.parse(stored.raw)).success;
  const request=(etag:string|null)=>fetchImpl(`${config.apiUrl}/api/v1/integrations/catalog`,{signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS),
   headers:{'x-hospeda-integration-key':config.integrationKey,Accept:'application/json',...(etag?{'If-None-Match':etag}:{})}});
  const etag=storedValid?stored.etag:null;
  const response=await request(etag);
  if(response.status===304&&etag){
   await database.updateTable('hospedaCatalog').set({fetchedAt:sql`now()`}).where('id','=',true).execute();
   return {ok:true,status:'not_modified'};
  }
  // A 304 although no ETag was sent (nothing valid stored): a harmless no-op, the next read tries again.
  if(response.status===304)return {ok:true,status:'not_modified'};
  if(!response.ok)throw new Error(`El catálogo de Hospeda respondió ${response.status}`);
  let body:unknown;
  try{body=await response.json();}
  catch(error){if(error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError'))throw error;throw new Error('El catálogo de Hospeda devolvió JSON inválido');}
  const parsed=hospedaCatalogSchema.safeParse(body);
  if(!parsed.success)throw new Error('El catálogo de Hospeda devolvió una respuesta inválida');
  const newEtag=response.headers.get('etag')?.slice(0,500)||null;
  const catalog=sql<JsonValue>`${JSON.stringify(parsed.data)}::text::jsonb`;
  await database.insertInto('hospedaCatalog').values({id:true,catalog,etag:newEtag,fetchedAt:sql`now()`,updatedAt:sql`now()`})
   .onConflict(oc=>oc.column('id').doUpdateSet({catalog,etag:newEtag,fetchedAt:sql`now()`,updatedAt:sql`now()`})).execute();
  return {ok:true,status:'stored'};
 }catch(error){
  const message=error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError')?'El catálogo de Hospeda no respondió a tiempo':error instanceof Error?error.message.slice(0,300):'Error desconocido';
  console.error('[hospeda] catalog fetch failed:',message);
  return {ok:false,error:message};
 }
}

let running:Promise<void>|null=null,again=false;
/**
 * Reads the catalog in the background. Calls while a read is in flight coalesce into one more read. Returns the in-flight run (never
 * rejects) so tests and the timer can await it.
 */
export function refreshHospedaCatalog({fetchImpl}:{fetchImpl?:typeof fetch}={}):Promise<void> {
 if(running){again=true;return running;}
 running=(async()=>{
  try{do{again=false;await fetchHospedaCatalog(fetchImpl?{fetchImpl}:{});}while(again);}
  finally{running=null;}
 })();
 return running;
}

let requested=false;
/** Marks that a live `catalog.changed` was processed; the processor reads the catalog once after its run (coalesced, after commit). */
export const requestHospedaCatalogRefresh=():void=>{requested=true;};
/** Runs the requested read, if any (called by the processor kick when its run ends). */
export async function runRequestedCatalogRefresh():Promise<void> {
 if(!requested)return;
 requested=false;
 await refreshHospedaCatalog();
}

/**
 * Catalog for the simulator and the guide: the stored version, re-validated, or the reference prices when none valid was ever stored.
 * Read as text: the camel-case plugin would rewrite the keys of the jsonb object.
 */
export async function readEarningsCatalog(database:Kysely<DB>=db):Promise<EarningsCatalog> {
 const row=await database.selectFrom('hospedaCatalog').select([sql<string>`catalog::text`.as('raw'),'fetchedAt']).where('id','=',true).executeTakeFirst();
 if(!row)return fallbackEarningsCatalog();
 const parsed=hospedaCatalogSchema.safeParse(JSON.parse(row.raw));
 if(!parsed.success)return fallbackEarningsCatalog();
 const catalog=earningsCatalogFromHospeda({catalog:parsed.data,fetchedAt:new Date(row.fetchedAt)});
 return catalog.verticals.length?catalog:fallbackEarningsCatalog();
}
