import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import type {User} from './User';
import {assertBusinessAccess} from './crmPermissions';
import {r2Storage,type R2Storage} from './r2';
import {WorkflowError} from './workflowHttp';

/** Seconds a signed copy URL stays valid (spec 114 §7.4). */
export const MEDIA_VIEW_URL_SECONDS=300;

/**
 * Spec 114 §7.4: the signed URL of an image copy, for a user who can READ its business. The row, the copy and a live (not deleted) business must
 * exist, else 404; no read access is a 403 (`assertAccess` throws CrmForbidden). The key appears in no body, JSON or history; it is only inside the signed URL returned here (a presigned R2 GET path), which the endpoint sends as the `Location` of a 302. `load`, `assertAccess` and
 * `storage` are injectable for tests.
 */
export async function messageMediaCopyUrl({id,user,load,assertAccess,storage}:{id:string;user:User;load:(id:string)=>Promise<{accountId:string;objectKey:string}|null>;assertAccess:(accountId:string,user:User)=>Promise<unknown>;storage:()=>R2Storage}):Promise<string>{
 const row=await load(id);
 if(!row)throw new WorkflowError('No encontramos esa imagen.',404);
 await assertAccess(row.accountId,user);
 return storage().presignGet({key:row.objectKey,expiresIn:MEDIA_VIEW_URL_SECONDS,contentType:'image/jpeg',disposition:'inline'});
}

/** The real wiring: a copy of a message whose business is not in the trash. */
export function messageMediaCopyUrlFor(db:Kysely<DB>,{id,user}:{id:string;user:User}):Promise<string>{
 return messageMediaCopyUrl({id,user,storage:r2Storage,assertAccess:(accountId,viewer)=>assertBusinessAccess(db,accountId,viewer,false,false),
  load:async value=>(await sql<{accountId:string;objectKey:string}>`SELECT mm.account_id::text AS "accountId",mm.copy_object_key AS "objectKey" FROM crm_message_media mm JOIN crm_accounts a ON a.id=mm.account_id WHERE mm.id=${value}::uuid AND mm.copy_object_key IS NOT NULL AND a.deleted_at IS NULL`.execute(db)).rows[0]??null});
}
