// Spec 114 §7.3: image copies the user script sends through the CRM (the R2 bucket CORS only allows the CRM origin), and the sweep that cleans them up.
import {randomUUID} from 'node:crypto';
import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {r2Storage,R2Unavailable,type R2Storage} from './r2';

/** Biggest copy the CRM keeps (the `bytes` CHECK of crm_message_media_uploads). */
export const MEDIA_UPLOAD_MAX_BYTES=2*1024*1024;
/** Uploads per user per hour, counted in crm_message_media_uploads (every status). */
export const MEDIA_UPLOAD_HOURLY_LIMIT=120;
/** Uploads one user can have running at once (taken before the body is buffered). */
export const MEDIA_UPLOAD_MAX_IN_FLIGHT=2;
/** Upload bodies buffered at once by the whole process, whoever sends them (6 x 2 MB at most). */
export const MEDIA_UPLOAD_MAX_GLOBAL_IN_FLIGHT=6;
/** Grace after `expires_at` before the sweep deletes a pending upload, so a slow /register of a just-expired one never races the delete. */
export const MEDIA_UPLOAD_SWEEP_GRACE_MINUTES=15;

/**
 * In-process counter of running upload requests: at most `perUser` per user and `global` overall. `acquire` returns a release function (call it once, in a `finally`)
 * or null when over a cap. Taken BEFORE the body is buffered; the authoritative hourly limit is the one under the advisory lock.
 */
export function createInFlightCounter({perUser,global}:{perUser:number;global:number}):{acquire:(key:string)=>(()=>void)|null;total:()=>number}{
 const running=new Map<string,number>();let total=0;
 return {
  total:()=>total,
  acquire(key){
   if(total>=global||(running.get(key)??0)>=perUser)return null;
   running.set(key,(running.get(key)??0)+1);total++;
   let released=false;
   return ()=>{if(released)return;released=true;total--;const left=(running.get(key)??1)-1;if(left>0)running.set(key,left);else running.delete(key);};
  },
 };
}
/** How long an upload waits for /register to confirm it. */
export const MEDIA_UPLOAD_TTL_HOURS=1;

/** True when the bytes start with the JPEG signature (FF D8 FF); the declared MIME type is never trusted. */
export function isJpeg({bytes}:{bytes:Uint8Array}):boolean{return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;}

/** The upload could not be reserved: the user is over the hourly limit. */
export class MediaUploadRateLimited extends Error{constructor(){super('Llegaste al límite de copias de esta hora. Los mensajes se registran sin copia.');this.name='MediaUploadRateLimited';}}

/**
 * Reserves the slot under a per-user advisory lock (the hourly limit is exact even with concurrent requests), then PUTs the object. The row exists
 * before the PUT so a crash leaves something the sweep removes; a failed PUT removes the row again. Returns the upload id.
 */
export async function createMessageMediaUpload(db:Kysely<DB>,{accountId,externalId,email,body,storage=r2Storage()}:{accountId:string;externalId:string;email:string;body:Uint8Array<ArrayBuffer>;storage?:R2Storage}):Promise<{uploadId:string}>{
 const id=randomUUID(),key=`message-media/${accountId}/${randomUUID()}.jpg`;
 const reserved=await db.transaction().execute(async tx=>{
  await sql`SELECT pg_advisory_xact_lock(hashtext(${'media_upload:'+email}))`.execute(tx);
  const used=Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM crm_message_media_uploads WHERE actor_email=${email} AND created_at>now()-interval '1 hour'`.execute(tx)).rows[0]!.n);
  if(used>=MEDIA_UPLOAD_HOURLY_LIMIT)return false;
  await sql`INSERT INTO crm_message_media_uploads(id,object_key,account_id,external_id,actor_email,mime,bytes,expires_at) VALUES(${id}::uuid,${key},${accountId}::bigint,${externalId},${email},'image/jpeg',${body.byteLength}::integer,now()+make_interval(hours=>${MEDIA_UPLOAD_TTL_HOURS}::int))`.execute(tx);
  return true;
 });
 if(!reserved)throw new MediaUploadRateLimited();
 try{await storage.put({key,contentType:'image/jpeg',body});}
 catch(error){
  // The PUT may have landed before the failure (timeout): drop the object best-effort, then the row.
  try{await storage.remove({key});}catch{/* the row is deleted anyway; an orphan object is unreachable without its key */}
  await sql`DELETE FROM crm_message_media_uploads WHERE id=${id}::uuid AND status='pending'`.execute(db);throw error;
 }
 return {uploadId:id};
}

/**
 * Deletes from R2, then removes, the copies nobody claimed: pending uploads 15 minutes past their expiry and discarded ones (a void released the message; the
 * discarded row must be at least an hour old so it keeps counting for the hourly limit). Completed uploads are the copy of a message and are never touched.
 * Each row is handled in its own short transaction holding that row's lock (FOR UPDATE SKIP LOCKED), so a concurrent sweep skips it and /register
 * cannot confirm it meanwhile; an R2 failure leaves the row for the next sweep.
 */
export async function sweepMessageMediaUploads(db:Kysely<DB>,{storage,limit=200}:{storage?:R2Storage;limit?:number}={}):Promise<{removed:number;failed:number}>{
 const store=storage??r2Storage();
 const due=sql`((status='pending' AND expires_at<now()-make_interval(mins=>${MEDIA_UPLOAD_SWEEP_GRACE_MINUTES}::int)) OR (status='discarded' AND created_at<now()-interval '1 hour'))`;
 const ids=(await sql<{id:string}>`SELECT id::text AS id FROM crm_message_media_uploads WHERE ${due} ORDER BY expires_at LIMIT ${limit}`.execute(db)).rows;
 let removed=0,failed=0;
 for(const {id} of ids){
  try{
   const done=await db.transaction().execute(async tx=>{
    const row=(await sql<{objectKey:string}>`SELECT object_key AS "objectKey" FROM crm_message_media_uploads WHERE id=${id}::uuid AND ${due} AND NOT EXISTS(SELECT 1 FROM crm_message_media WHERE copy_object_key=crm_message_media_uploads.object_key) FOR UPDATE SKIP LOCKED`.execute(tx)).rows[0];
    if(!row)return false;
    await store.remove({key:row.objectKey});
    await sql`DELETE FROM crm_message_media_uploads WHERE id=${id}::uuid`.execute(tx);
    return true;
   });
   if(done)removed++;
  }catch(error){if(!(error instanceof R2Unavailable))throw error;failed++;}
 }
 return {removed,failed};
}
