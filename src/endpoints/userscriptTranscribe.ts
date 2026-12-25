// Spec 114 §7.2: POST /_api/userscript/transcribe. Transcribes one voice note before it is registered; the audio is never stored.
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {sql} from 'kysely';
import {db} from '../helpers/db';
import {assertBusinessAccess,CrmForbidden} from '../helpers/crmPermissions';
import {isTransientDbError} from '../helpers/crmErrors';
import {lockCommunication} from '../helpers/communicationService';
import {applyTranscript,needsTranscript} from '../helpers/messageTranscript';
import {transcribeAudio,transcriptionConfig,TRANSCRIPTION_MAX_BYTES} from '../helpers/transcription';
import type {TranscriptionFailure} from '../helpers/transcription';
import {scriptAuth} from './userscript';

/** Transcription attempts per user per hour, counted in crm_message_transcriptions (failed ones included). */
export const TRANSCRIBE_HOURLY_LIMIT=60;
/** Transcriptions one user can have running at once. */
export const TRANSCRIBE_MAX_IN_FLIGHT=2;
/** In-process per-user count of running requests, taken BEFORE the body is buffered so one token cannot hold N concurrent 26 MB uploads. The authoritative limit is the one under the advisory lock. */
const running=new Map<string,number>();
/** Audio types the route accepts (parameters such as `; codecs=opus` are ignored). */
export const TRANSCRIBE_AUDIO_TYPES:readonly string[]=['audio/ogg','audio/mpeg','audio/mp4','audio/webm','audio/wav'];
/** The file name sent to OpenAI decides how it sniffs the format, so it is derived from the checked MIME type, never from the client. */
const EXTENSIONS:Readonly<Record<string,string>>={'audio/ogg':'ogg','audio/mpeg':'mp3','audio/mp4':'m4a','audio/webm':'webm','audio/wav':'wav'};
const fieldsSchema=z.object({accountId:z.string().regex(/^[1-9]\d*$/),externalId:z.string().min(1).max(300),durationSeconds:z.coerce.number().int().min(0).max(600).optional()});
const STATUS:Readonly<Record<TranscriptionFailure,number>>={disabled:200,too_large:413,unsupported:415,rate_limited:429,provider_busy:200,provider_error:200,timeout:200,empty:200};

const plain=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(reason:TranscriptionFailure)=>plain({ok:false,reason},STATUS[reason]);

/** Spec 114 §7.2. Read access to the business is enough: transcribing is not contacting. Every attempt is recorded before calling the provider; only a succeeded row is proof for /register. `applied` says the text is already in the registered message. */
export async function transcribe(request:Request,deps:{transcribeImpl?:typeof transcribeAudio;updateStatus?:(id:string,status:'succeeded'|'failed')=>Promise<unknown>}={}):Promise<Response>{
 let owner:string|null=null;
 try{
  const auth=await scriptAuth(request);if(auth.response)return auth.response;
  if((running.get(auth.user.email)??0)>=TRANSCRIBE_MAX_IN_FLIGHT)return fail('rate_limited');
  owner=auth.user.email;running.set(owner,(running.get(owner)??0)+1);
  if(!/^multipart\/form-data\b/i.test(request.headers.get('Content-Type')??''))return plain({error:'Datos inválidos.'},400);
  const length=Number(request.headers.get('Content-Length'));
  if(Number.isFinite(length)&&length>TRANSCRIPTION_MAX_BYTES+1024*1024)return fail('too_large');
  let form:FormData;try{form=await request.formData();}catch{return plain({error:'Datos inválidos.'},400);}
  const fields=fieldsSchema.safeParse({accountId:form.get('accountId')??undefined,externalId:form.get('externalId')??undefined,durationSeconds:form.get('durationSeconds')||undefined}),file=form.get('file');
  if(!fields.success||!(file instanceof Blob))return plain({error:'Datos inválidos.'},400);
  const type=file.type.split(';')[0]!.trim().toLowerCase();
  if(!TRANSCRIBE_AUDIO_TYPES.includes(type))return fail('unsupported');
  if(file.size===0)return fail('unsupported');
  if(file.size>TRANSCRIPTION_MAX_BYTES)return fail('too_large');
  try{await assertBusinessAccess(db,fields.data.accountId,auth.user,false,false);}catch(e){return plain({error:e instanceof CrmForbidden?e.message:'No se encontró el negocio.'},e instanceof CrmForbidden?403:404);}
  // A note played with the automatic registration on: nothing is paid when its message is already complete, was voided or is not this user's to complete.
  if(form.get('automatic')==='1'&&!await needsTranscript(db,{accountId:fields.data.accountId,externalId:fields.data.externalId,user:auth.user}))return plain({ok:false,reason:'not_needed'});
  const config=transcriptionConfig();if(!config)return fail('disabled');
  // The slot is reserved before the provider is called: the advisory lock serializes concurrent requests of one user, every attempt counts
  // (failed ones included, they cost too) and at most TRANSCRIBE_MAX_IN_FLIGHT run at once. A pending row older than 2 minutes is a crashed request.
  const id=randomUUID();
  const reserved=await db.transaction().execute(async tx=>{
   await sql`SELECT pg_advisory_xact_lock(hashtext(${'transcribe:'+auth.user.email}))`.execute(tx);
   const counts=(await sql<{used:string;inFlight:string}>`SELECT count(*)::text AS used,count(*) FILTER (WHERE status='pending' AND created_at>now()-interval '2 minutes')::text AS "inFlight" FROM crm_message_transcriptions WHERE user_email=${auth.user.email} AND created_at>now()-interval '1 hour'`.execute(tx)).rows[0]!;
   if(Number(counts.used)>=TRANSCRIBE_HOURLY_LIMIT||Number(counts.inFlight)>=TRANSCRIBE_MAX_IN_FLIGHT)return false;
   await sql`INSERT INTO crm_message_transcriptions(id,user_email,account_id,external_id,duration_seconds,status) VALUES(${id}::uuid,${auth.user.email},${fields.data.accountId}::bigint,${fields.data.externalId},${fields.data.durationSeconds??null}::integer,'pending')`.execute(tx);
   return true;
  });
  if(!reserved)return fail('rate_limited');
  const updateStatus=deps.updateStatus??((rowId:string,status:'succeeded'|'failed')=>sql`UPDATE crm_message_transcriptions SET status=${status} WHERE id=${rowId}::uuid`.execute(db));
  // Retried once: a row left pending is never proof, so a transient DB error here would waste a paid transcription. Never throws for a failed settle.
  const settle=async(status:'succeeded'|'failed')=>{for(let attempt=0;attempt<2;attempt++){try{await updateStatus(id,status);return true;}catch(e){if(attempt===1)console.error('userscript_transcribe_settle_error',{status,name:e instanceof Error?e.name:'unknown'});}}return false;};
  let result:Awaited<ReturnType<typeof transcribeAudio>>;
  try{result=await (deps.transcribeImpl??transcribeAudio)({audio:file,fileName:`voice.${EXTENSIONS[type]}`,language:'es',apiKey:config.apiKey,model:config.model,baseUrl:config.baseUrl});}
  catch(e){await settle('failed');throw e;}
  const settled=await settle(result.ok?'succeeded':'failed');
  if(result.ok&&!settled)return fail('provider_error');
  if(!result.ok)return fail(result.reason);
  // A note the automatic registration already saved as «[audio 0:12]» gets its text now. A failure here never loses the paid transcript: the
  // script keeps it and registers the message again with this proof.
  const {accountId,externalId}=fields.data,{user}=auth,{text}=result;let applied=false;
  try{applied=await db.transaction().execute(async tx=>{await lockCommunication(tx,async()=>({accountIds:[accountId]}));return applyTranscript(tx,{accountId,externalId,text,user});});}
  catch(e){console.error('userscript_transcribe_apply_error',{name:e instanceof Error?e.name:'unknown'});}
  return plain({ok:true,text,transcriptionId:id,applied});
 }catch(e){
  console.error('userscript_transcribe_error',{name:e instanceof Error?e.name:'unknown',message:e instanceof Error?e.message.slice(0,200):''});
  if(isTransientDbError(e))return plain({error:'Servicio ocupado, reintentá en unos segundos.'},503);
  return plain({error:'No se pudo completar la operación.'},500);
 }finally{if(owner){const left=(running.get(owner)??1)-1;if(left>0)running.set(owner,left);else running.delete(owner);}}
}
