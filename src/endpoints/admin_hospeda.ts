import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {hospedaIntegrationEnabled,hospedaPullConfig,hospedaWebhookSecret} from '../helpers/hospedaConfig';
import {HOSPEDA_MAX_ATTEMPTS,kickHospedaProcessor,lockHospedaProcessor} from '../helpers/hospedaProcessor';
import {WorkflowError,assertAdmin,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {reprocessSchema,skipSchema,type EventActionOutput,type SyncOutput} from './admin_hospeda.schema';

const ADMIN_ONLY='Solo un administrador puede ver y operar la integración con Hospeda.';
const NOT_PENDING='Ese evento ya está procesado o no existe.';

/**
 * GET /_api/admin/hospeda/sync (spec 113, diagnostics). Admin only (403). Which parts are configured (never the values), the pull
 * cursor and last error, event counts, the failing events with type, subject, error and attempts, and the latest processed events with a
 * phase 1b note (never their data).
 */
export async function syncGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const [state,counts,failed,notes]=await Promise.all([
   db.selectFrom('hospedaSyncState').select(['lastSeq','lastPullAt','lastSuccessAt','lastError']).where('id','=',true).executeTakeFirst(),
   sql<SyncOutput['counts']>`SELECT count(*) FILTER (WHERE processed_at IS NULL)::int AS pending,
     count(*) FILTER (WHERE processed_at IS NULL AND process_error IS NOT NULL AND attempts<${HOSPEDA_MAX_ATTEMPTS})::int AS failing,
     count(*) FILTER (WHERE processed_at IS NULL AND attempts>=${HOSPEDA_MAX_ATTEMPTS})::int AS given_up,
     count(*) FILTER (WHERE processed_at IS NOT NULL AND skipped_at IS NULL)::int AS processed,count(*) FILTER (WHERE skipped_at IS NOT NULL)::int AS skipped
     FROM hospeda_events`.execute(db),
   db.selectFrom('hospedaEvents').select(['eventId','seq','type','occurredAt','subjectUserId','subjectVertical','processError','attempts','nextAttemptAt'])
    .where('processedAt','is',null).where('processError','is not',null).orderBy('seq').limit(200).execute(),
   db.selectFrom('hospedaEvents').select(['eventId','seq','type','occurredAt','subjectUserId','subjectVertical','processNote'])
    .where('processedAt','is not',null).where('processNote','is not',null).orderBy('seq','desc').limit(50).execute(),
  ]);
  return jsonResponse({
   config:{enabled:hospedaIntegrationEnabled(),pushConfigured:!!hospedaWebhookSecret(),pullConfigured:!!hospedaPullConfig()},
   state:{lastSeq:String(state?.lastSeq??0),lastPullAt:state?.lastPullAt??null,lastSuccessAt:state?.lastSuccessAt??null,lastError:state?.lastError??null},
   counts:counts.rows[0]!,
   failed:failed.map(row=>({eventId:row.eventId,seq:String(row.seq),type:row.type,occurredAt:row.occurredAt,subjectUserId:row.subjectUserId,subjectVertical:row.subjectVertical,
    error:row.processError??'',attempts:row.attempts,nextAttemptAt:row.nextAttemptAt,givenUp:row.attempts>=HOSPEDA_MAX_ATTEMPTS})),
   notes:notes.map(row=>({eventId:row.eventId,seq:String(row.seq),type:row.type,occurredAt:row.occurredAt,subjectUserId:row.subjectUserId,subjectVertical:row.subjectVertical,note:row.processNote??''})),
  } satisfies SyncOutput);
 }catch(error){return errorJson(error);}
}

/** POST /_api/admin/hospeda/events/reprocess. Admin only. A pending or failed event retries now from attempt zero (409 if already processed). */
export async function reprocessPOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const input=reprocessSchema.parse(await parseBody(request));
  // Under the processor lock: never while that event is being processed.
  const row=await db.transaction().execute(async trx=>{
   await lockHospedaProcessor(trx);
   return trx.updateTable('hospedaEvents').set({attempts:0,processError:null,nextAttemptAt:null}).where('eventId','=',input.eventId).where('processedAt','is',null).returning('eventId').executeTakeFirst();
  });
  if(!row)throw new WorkflowError(NOT_PENDING,409,'NOT_PENDING');
  void kickHospedaProcessor();
  return jsonResponse({eventId:row.eventId} satisfies EventActionOutput);
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/admin/hospeda/events/skip. Admin only. Marks a pending or failed event as processed without applying it, recording who
 * and why, so the later events of its subject can run (409 if already processed).
 */
export async function skipPOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const input=skipSchema.parse(await parseBody(request));
  const row=await db.transaction().execute(async trx=>{
   await lockHospedaProcessor(trx);
   return trx.updateTable('hospedaEvents').set({processedAt:sql`now()`,skippedAt:sql`now()`,skippedByEmail:user.email,skipReason:input.reason,nextAttemptAt:null})
    .where('eventId','=',input.eventId).where('processedAt','is',null).returning('eventId').executeTakeFirst();
  });
  if(!row)throw new WorkflowError(NOT_PENDING,409,'NOT_PENDING');
  void kickHospedaProcessor();
  return jsonResponse({eventId:row.eventId} satisfies EventActionOutput);
 }catch(error){return errorJson(error);}
}
