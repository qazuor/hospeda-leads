// Spec 114 §7.1: the crm_message_media row of a WhatsApp message registered by the user script. Runs inside the message's savepoint.
import {randomUUID} from 'node:crypto';
import {sql} from 'kysely';
import {pickMaterial} from './messageMediaMatch';
import {assertBusinessAccess,CrmForbidden} from './crmPermissions';
import type {MediaCandidate,MediaKind,MediaShare,MatchSource} from './messageMediaMatch';
import type {Executor} from './communicationService';
import type {User} from './User';

/** Optional media details the script sends with a message (all validated by registerSchema). */
export type UserscriptMediaInfo={fileName?:string|null;durationSeconds?:number|null;transcribed?:boolean;transcriptionId?:string|null;dhash?:string|null;uploadId?:string|null;materialId?:string|null};
/** What the register response reports per message: the material that stayed associated, if any. */
export type UserscriptMediaResult={materialId:string|null;title:string|null;matchSource:MatchSource|null};
/** Per-batch cache: the material candidates are loaded once per batch, only when a message carries media. */
export type MediaBatchContext={candidates?:MediaCandidate[];canWrite?:boolean};

/** Current versions of active, non-deleted, non-internal sales materials: the only ones a message can be associated with. */
async function candidates(e:Executor,ctx:MediaBatchContext):Promise<MediaCandidate[]>{
 // Cached only after success: a failed load inside a rolled-back savepoint must not poison the rest of the batch.
 ctx.candidates??=(await sql<MediaCandidate>`SELECT m.id::text AS "materialId",v.version,v.file_name AS "fileName",m.title,v.dhash,m.kind,m.status,(m.deleted_at IS NOT NULL) AS deleted FROM crm_sales_materials m JOIN crm_sales_material_versions v ON v.material_id=m.id AND v.version=m.current_version WHERE m.status='active' AND m.deleted_at IS NULL AND m.kind<>'internal'`.execute(e)).rows;
 return ctx.candidates;
}

/** Spec 114 review: a manual choice is a write on the business, so it needs write access (inbound batches only check read). Cached per batch. */
async function canWrite(e:Executor,accountId:string,user:User,ctx:MediaBatchContext):Promise<boolean>{
 if(ctx.canWrite===undefined){try{await assertBusinessAccess(e,accountId,user,true,false);ctx.canWrite=true;}catch(error){if(!(error instanceof CrmForbidden))throw error;ctx.canWrite=false;}}
 return ctx.canWrite;
}

/** A transcription is only accepted with a proof issued by /transcribe to this user, business and WhatsApp id in the last 24 hours. */
export async function provenTranscription(e:Executor,{accountId,externalId,transcriptionId,user}:{accountId:string;externalId:string;transcriptionId:string;user:User}):Promise<boolean>{
 return (await sql`SELECT 1 FROM crm_message_transcriptions WHERE id=${transcriptionId}::uuid AND user_email=${user.email} AND account_id=${accountId}::bigint AND external_id=${externalId} AND status='succeeded' AND created_at>now()-interval '24 hours'`.execute(e)).rows.length>0;
}

/**
 * Creates the media row of a just-registered message. Idempotent: an existing row (another seller, a retry) is never duplicated
 * nor overwritten, so a manual association survives. An image copy is attached only from this user's pending, unexpired upload
 * for the same business and WhatsApp id, which becomes completed; any other uploadId is ignored. A manual choice from a user without write
 * access is ignored (the automatic rules run). Returns what it wrote, so an automatic registration can record it and a void can undo it.
 */
export async function writeMessageMedia(e:Executor,{accountId,direction,externalId,kind,info,targetId,user,ctx}:{accountId:string;direction:'in'|'out';externalId:string;kind:MediaKind;info:UserscriptMediaInfo|undefined;targetId:string;user:User;ctx:MediaBatchContext}):Promise<{id:string;uploadId:string|null}|null>{
 const i=info??{};
 const shares=direction==='out'?(await sql<MediaShare>`SELECT material_id::text AS "materialId",attach,attached_version AS "attachedVersion",sent_version AS "sentVersion" FROM crm_sales_material_shares WHERE message_id=${targetId}::uuid`.execute(e)).rows:[];
 const dhash=kind==='image'?i.dhash??null:null,fileName=i.fileName??null;
 const {match}=pickMaterial({kind,shares,fileName,dhash,candidates:await candidates(e,ctx),manualMaterialId:i.materialId&&await canWrite(e,accountId,user,ctx)?i.materialId:null});
 const transcribed=kind==='audio'&&i.transcribed===true&&!!i.transcriptionId&&await provenTranscription(e,{accountId,externalId,transcriptionId:i.transcriptionId,user});
 const id=randomUUID();
 const inserted=await sql<{id:string}>`INSERT INTO crm_message_media(id,inbound_message_id,message_id,account_id,kind,file_name,duration_seconds,transcribed,dhash,material_id,material_version,match_source,matched_by_email,matched_at) VALUES(${id}::uuid,${direction==='in'?targetId:null}::uuid,${direction==='out'?targetId:null}::uuid,${accountId}::bigint,${kind},${fileName},${i.durationSeconds??null}::integer,${transcribed},${dhash},${match?.materialId??null}::uuid,${match?.version??null}::integer,${match?.source??null},${match?.source==='manual'?user.email:null},${match?sql`now()`:sql`NULL`}) ON CONFLICT DO NOTHING RETURNING id::text AS id`.execute(e);
 if(!inserted.rows[0])return null;
 if(kind!=='image'||!i.uploadId)return {id,uploadId:null};
 const upload=(await sql<{objectKey:string;mime:string;bytes:number}>`UPDATE crm_message_media_uploads SET status='completed' WHERE id=${i.uploadId}::uuid AND status='pending' AND actor_email=${user.email} AND account_id=${accountId}::bigint AND external_id=${externalId} AND expires_at>now() RETURNING object_key AS "objectKey",mime,bytes`.execute(e)).rows[0];
 if(!upload)return {id,uploadId:null};
 await sql`UPDATE crm_message_media SET copy_object_key=${upload.objectKey},copy_mime=${upload.mime},copy_bytes=${upload.bytes},updated_at=now() WHERE id=${id}::uuid`.execute(e);
 return {id,uploadId:i.uploadId};
}

/**
 * Undoes the media row an automatic registration wrote, once the void released the message's WhatsApp id, so a later completion of
 * the same CRM message gets its own row. A claimed image copy goes to 'discarded' (never back to 'pending').
 */
export async function voidMessageMedia(e:Executor,{media}:{media:unknown}):Promise<void>{
 const m=media as {id?:unknown;uploadId?:unknown}|null|undefined;if(!m||typeof m.id!=='string')return;
 await sql`DELETE FROM crm_message_media WHERE id=${m.id}::uuid`.execute(e);
 if(typeof m.uploadId==='string')await sql`UPDATE crm_message_media_uploads SET status='discarded' WHERE id=${m.uploadId}::uuid AND status='completed'`.execute(e);
}

/** The association a registered message ended with (null when it has no media row). */
export async function readMessageMedia(e:Executor,{direction,targetId}:{direction:'in'|'out';targetId:string}):Promise<UserscriptMediaResult|null>{
 const column=direction==='in'?sql.ref('mm.inbound_message_id'):sql.ref('mm.message_id');
 const row=(await sql<UserscriptMediaResult>`SELECT mm.material_id::text AS "materialId",s.title,mm.match_source AS "matchSource" FROM crm_message_media mm LEFT JOIN crm_sales_materials s ON s.id=mm.material_id WHERE ${column}=${targetId}::uuid`.execute(e)).rows[0];
 return row?{materialId:row.materialId,title:row.title,matchSource:row.matchSource}:null;
}
