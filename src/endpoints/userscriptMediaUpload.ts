// Spec 114 §7.3: POST /_api/userscript/media_upload. Receives the compressed copy of a WhatsApp image through the CRM and stores it in R2.
import {z} from 'zod';
import {db} from '../helpers/db';
import {assertBusinessAccess,CrmForbidden} from '../helpers/crmPermissions';
import {isTransientDbError} from '../helpers/crmErrors';
import {createMessageMediaUpload,isJpeg,MediaUploadRateLimited,MEDIA_UPLOAD_MAX_BYTES,MEDIA_UPLOAD_MAX_IN_FLIGHT} from '../helpers/messageMediaUpload';
import {r2Storage,R2NotConfigured,R2Unavailable} from '../helpers/r2';
import {scriptAuth} from './userscript';

/** In-process per-user count of running requests, taken BEFORE the body is buffered. The authoritative hourly limit is the one under the advisory lock. */
const running=new Map<string,number>();
const fieldsSchema=z.object({accountId:z.string().regex(/^[1-9]\d*$/),externalId:z.string().min(1).max(300)});
const plain=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

/** Spec 114 §7.3. Read access to the business is enough (like transcribing, uploading a copy is not contacting). Answers `{uploadId}`; register confirms it. */
export async function mediaUpload(request:Request):Promise<Response>{
 let owner:string|null=null;
 try{
  const auth=await scriptAuth(request);if(auth.response)return auth.response;
  if((running.get(auth.user.email)??0)>=MEDIA_UPLOAD_MAX_IN_FLIGHT)return plain({error:'Demasiadas copias a la vez. Reintentá en unos segundos.',reason:'rate_limited'},429);
  owner=auth.user.email;running.set(owner,(running.get(owner)??0)+1);
  if(!/^multipart\/form-data\b/i.test(request.headers.get('Content-Type')??''))return plain({error:'Datos inválidos.'},400);
  const length=Number(request.headers.get('Content-Length'));
  if(Number.isFinite(length)&&length>MEDIA_UPLOAD_MAX_BYTES+64*1024)return plain({error:'La imagen es demasiado grande.',reason:'too_large'},413);
  let form:FormData;try{form=await request.formData();}catch{return plain({error:'Datos inválidos.'},400);}
  const fields=fieldsSchema.safeParse({accountId:form.get('accountId')??undefined,externalId:form.get('externalId')??undefined}),file=form.get('file');
  if(!fields.success||!(file instanceof Blob))return plain({error:'Datos inválidos.'},400);
  if(file.type.split(';')[0]!.trim().toLowerCase()!=='image/jpeg')return plain({error:'Solo se aceptan imágenes JPEG.',reason:'unsupported'},415);
  if(file.size===0)return plain({error:'Datos inválidos.'},400);
  if(file.size>MEDIA_UPLOAD_MAX_BYTES)return plain({error:'La imagen es demasiado grande.',reason:'too_large'},413);
  const body=new Uint8Array(await file.arrayBuffer());
  if(!isJpeg({bytes:body}))return plain({error:'Solo se aceptan imágenes JPEG.',reason:'unsupported'},415);
  try{await assertBusinessAccess(db,fields.data.accountId,auth.user,false,false);}catch(e){return plain({error:e instanceof CrmForbidden?e.message:'No se encontró el negocio.'},e instanceof CrmForbidden?403:404);}
  const storage=r2Storage();
  return plain(await createMessageMediaUpload(db,{accountId:fields.data.accountId,externalId:fields.data.externalId,email:auth.user.email,body,storage}));
 }catch(e){
  if(e instanceof MediaUploadRateLimited)return plain({error:e.message,reason:'rate_limited'},429);
  if(e instanceof R2NotConfigured||e instanceof R2Unavailable)return plain({error:e.message},503);
  console.error('userscript_media_upload_error',{name:e instanceof Error?e.name:'unknown',message:e instanceof Error?e.message.slice(0,200):''});
  if(isTransientDbError(e))return plain({error:'Servicio ocupado, reintentá en unos segundos.'},503);
  return plain({error:'No se pudo completar la operación.'},500);
 }finally{if(owner){const left=(running.get(owner)??1)-1;if(left>0)running.set(owner,left);else running.delete(owner);}}
}
