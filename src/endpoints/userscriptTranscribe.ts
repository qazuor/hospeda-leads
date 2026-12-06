// Spec 114 §7.2: POST /_api/userscript/transcribe. Transcribes one voice note before it is registered; the audio is never stored.
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {sql} from 'kysely';
import {db} from '../helpers/db';
import {assertBusinessAccess,CrmForbidden} from '../helpers/crmPermissions';
import {isTransientDbError} from '../helpers/crmErrors';
import {transcribeAudio,transcriptionConfig,TRANSCRIPTION_MAX_BYTES} from '../helpers/transcription';
import type {TranscriptionFailure} from '../helpers/transcription';
import {scriptAuth} from './userscript';

/** Transcriptions per user per hour, counted in crm_message_transcriptions (successful ones only). */
export const TRANSCRIBE_HOURLY_LIMIT=60;
/** Audio types the route accepts (parameters such as `; codecs=opus` are ignored). */
export const TRANSCRIBE_AUDIO_TYPES:readonly string[]=['audio/ogg','audio/mpeg','audio/mp4','audio/webm','audio/wav'];
/** The file name sent to OpenAI decides how it sniffs the format, so it is derived from the checked MIME type, never from the client. */
const EXTENSIONS:Readonly<Record<string,string>>={'audio/ogg':'ogg','audio/mpeg':'mp3','audio/mp4':'m4a','audio/webm':'webm','audio/wav':'wav'};
const fieldsSchema=z.object({accountId:z.string().regex(/^[1-9]\d*$/),externalId:z.string().min(1).max(300),durationSeconds:z.coerce.number().int().min(0).max(600).optional()});
const STATUS:Readonly<Record<TranscriptionFailure,number>>={disabled:200,too_large:413,unsupported:415,rate_limited:429,provider_error:200,timeout:200,empty:200};

const plain=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(reason:TranscriptionFailure)=>plain({ok:false,reason},STATUS[reason]);

/** Spec 114 §7.2. Read access to the business is enough: transcribing is not contacting. A failed attempt is not recorded nor counted. */
export async function transcribe(request:Request):Promise<Response>{
 try{
  const auth=await scriptAuth(request);if(auth.response)return auth.response;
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
  const used=Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_transcriptions WHERE user_email=${auth.user.email} AND created_at>now()-interval '1 hour'`.execute(db)).rows[0]?.n??0);
  if(used>=TRANSCRIBE_HOURLY_LIMIT)return fail('rate_limited');
  const config=transcriptionConfig();if(!config)return fail('disabled');
  const result=await transcribeAudio({audio:file,fileName:`voice.${EXTENSIONS[type]}`,language:'es',apiKey:config.apiKey,model:config.model,baseUrl:config.baseUrl});
  if(!result.ok)return fail(result.reason);
  const id=randomUUID();
  await sql`INSERT INTO crm_message_transcriptions(id,user_email,account_id,external_id,duration_seconds) VALUES(${id}::uuid,${auth.user.email},${fields.data.accountId}::bigint,${fields.data.externalId},${fields.data.durationSeconds??null}::integer)`.execute(db);
  return plain({ok:true,text:result.text,transcriptionId:id});
 }catch(e){
  if(isTransientDbError(e))return plain({error:'Servicio ocupado, reintentá en unos segundos.'},503);
  return plain({error:'No se pudo completar la operación.'},500);
 }
}
