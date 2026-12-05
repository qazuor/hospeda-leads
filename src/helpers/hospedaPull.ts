import {sql} from 'kysely';
import {db} from './db';
import {hospedaPullConfig} from './hospedaConfig';
import {hospedaEnvelopeSchema,hospedaFeedSchema} from './hospedaContract';
import {storeHospedaEvent} from './hospedaProcessor';

/**
 * Spec 113 §Recepción de eventos, pull de recuperación: reads Hospeda's feed (`GET {HOSPEDA_API_URL}/api/v1/integrations/events`,
 * header `x-hospeda-integration-key`) from `max(0, last_seq - 500)` — the window re-reads events that committed late — page by page
 * until `hasMore=false`. Events are deduplicated on insert (event id, seq, natural key) and stored with `received_via='pull'`.
 * `hospeda_sync_state` keeps the cursor, the last run and the last error (never a secret or a payload).
 */

/** How far back each pull re-reads (spec: «cada pull relee desde last_seq - 500»). */
export const HOSPEDA_PULL_WINDOW=500;
/** Page size asked to the feed (contract maximum). */
export const HOSPEDA_PULL_PAGE_SIZE=500;
/** Interval of the server timer. */
export const HOSPEDA_PULL_INTERVAL_MS=5*60*1000;
const REQUEST_TIMEOUT_MS=15000;
const MAX_PAGES=2000;

/** Result of one pull run. */
export type HospedaPullResult={ok:true;fetched:number;inserted:number;invalid:number;lastSeq:number}|{ok:false;error:string};

/** Cursor the next pull starts from. */
export const pullStartSeq=({lastSeq}:{lastSeq:number}):number=>Math.max(0,lastSeq-HOSPEDA_PULL_WINDOW);

let pulling=false;
/** One pull run; a no-op (`null`) when the pull is not configured or another run is in progress. */
export async function pullHospedaEvents({fetchImpl=fetch}:{fetchImpl?:typeof fetch}={}):Promise<HospedaPullResult|null> {
 const config=hospedaPullConfig();
 if(!config||pulling)return null;
 pulling=true;
 try{
  const state=await db.selectFrom('hospedaSyncState').select('lastSeq').where('id','=',true).executeTakeFirst();
  let lastSeq=Number(state?.lastSeq??0),after=pullStartSeq({lastSeq}),fetched=0,inserted=0,invalid=0;
  for(let page=0;page<MAX_PAGES;page++){
   const url=`${config.apiUrl}/api/v1/integrations/events?after=${after}&limit=${HOSPEDA_PULL_PAGE_SIZE}`;
   const response=await fetchImpl(url,{headers:{'x-hospeda-integration-key':config.integrationKey,Accept:'application/json'},signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
   if(!response.ok)throw new Error(`El feed de Hospeda respondió ${response.status}`);
   let body:unknown;
   try{body=await response.json();}
   catch(error){if(error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError'))throw error;throw new Error('El feed de Hospeda devolvió JSON inválido');}
   const feed=hospedaFeedSchema.safeParse(body);
   if(!feed.success)throw new Error('El feed de Hospeda devolvió una respuesta inválida');
   for(const item of feed.data.events){
    fetched++;
    const envelope=hospedaEnvelopeSchema.safeParse(item);
    if(!envelope.success){invalid++;continue;}
    if(await storeHospedaEvent({envelope:envelope.data,via:'pull'}))inserted++;
   }
   lastSeq=Math.max(lastSeq,feed.data.nextAfter);
   if(!feed.data.hasMore||feed.data.nextAfter<=after)break;
   after=feed.data.nextAfter;
  }
  const note=invalid?`${invalid} eventos del feed con sobre inválido (ignorados)`:null;
  await db.updateTable('hospedaSyncState').set({lastSeq,lastPullAt:sql`now()`,lastSuccessAt:sql`now()`,lastError:note,updatedAt:sql`now()`}).where('id','=',true).execute();
  if(invalid)console.warn(`[hospeda] pull ignored ${invalid} invalid envelopes`);
  return {ok:true,fetched,inserted,invalid,lastSeq};
 }catch(error){
  const message=error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError')?'El feed de Hospeda no respondió a tiempo':error instanceof Error?error.message.slice(0,500):'Error desconocido';
  await db.updateTable('hospedaSyncState').set({lastPullAt:sql`now()`,lastError:message,updatedAt:sql`now()`}).where('id','=',true).execute().catch(()=>undefined);
  console.error('[hospeda] pull failed:',message);
  return {ok:false,error:message};
 }finally{pulling=false;}
}
