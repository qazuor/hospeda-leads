import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import type {User} from './User';
import {assertBusinessAccess} from './crmPermissions';
import {WorkflowError} from './workflowHttp';
import type {MessageMediaMaterialInput,MessageMediaMaterialResult} from '../endpoints/messageMediaMaterial.schema';

/** The message media changed (another seller, a reload) since the screen read it. */
export const MEDIA_CHANGED_MESSAGE='Este mensaje cambió mientras lo mirabas. Actualizá la pantalla y volvé a elegir.';
/** The audit line («Material asociado al mensaje: Folleto 2027» / «… cambiado de A a B» / «… quitado»). */
export function mediaMaterialSummary({before,after}:{before:string|null;after:string|null}):string{
 if(after&&before)return `Material del mensaje cambiado de ${before} a ${after}`;
 if(after)return `Material asociado al mensaje: ${after}`;
 return `Material quitado del mensaje${before?`: ${before}`:''}`;
}

/**
 * Spec 114 §7.5: a seller (or admin) with WRITE access to the business chooses, changes or removes the material of a captured message.
 * The material must be active, not deleted and not internal; the association records `manual`, who and when, and the current version.
 * It writes the business audit, never `crm_sales_material_shares`: associating afterwards is not a send. `revision` guards against a
 * concurrent change. Choosing the material the row already has is a no-op.
 */
export async function setMessageMediaMaterial(db:Kysely<DB>,{input,user}:{input:MessageMediaMaterialInput;user:User}):Promise<MessageMediaMaterialResult>{
 return db.transaction().execute(async trx=>{
  // Lock order: the business first (void and merge lock it before the media), then the media row.
  const probe=(await sql<{accountId:string;kind:string}>`SELECT account_id::text AS "accountId",kind FROM crm_message_media WHERE id=${input.mediaId}::uuid`.execute(trx)).rows[0];
  if(!probe)throw new WorkflowError('No encontramos ese mensaje. Puede que lo hayan anulado.',404);
  if(probe.kind==='audio')throw new WorkflowError('Los audios no llevan material.',400,'MEDIA_AUDIO');
  await assertBusinessAccess(trx,probe.accountId,user,true);
  const row=(await sql<{accountId:string;materialId:string|null;title:string|null;revision:string}>`SELECT mm.account_id::text AS "accountId",mm.material_id::text AS "materialId",s.title,mm.updated_at::text AS revision FROM crm_message_media mm LEFT JOIN crm_sales_materials s ON s.id=mm.material_id WHERE mm.id=${input.mediaId}::uuid FOR UPDATE OF mm`.execute(trx)).rows[0];
  if(!row)throw new WorkflowError('No encontramos ese mensaje. Puede que lo hayan anulado.',404);
  if(row.accountId!==probe.accountId)throw new WorkflowError(MEDIA_CHANGED_MESSAGE,409,'MEDIA_CHANGED');
  if(row.revision!==input.revision)throw new WorkflowError(MEDIA_CHANGED_MESSAGE,409,'MEDIA_CHANGED');
  let next:{id:string;title:string;version:number}|null=null;
  if(input.materialId){
   next=(await sql<{id:string;title:string;version:number}>`SELECT id::text,title,current_version AS version FROM crm_sales_materials WHERE id=${input.materialId}::uuid AND status='active' AND deleted_at IS NULL AND kind<>'internal' AND current_version IS NOT NULL`.execute(trx)).rows[0]??null;
   if(!next)throw new WorkflowError('Ese material no está disponible: está archivado, eliminado o es solo interno.',400,'MATERIAL_UNAVAILABLE');
   if(next.id===row.materialId)return {revision:row.revision,material:{id:next.id,title:next.title}};
  }else if(!row.materialId)return {revision:row.revision,material:null};
  const updated=(await (next
   ?sql<{revision:string}>`UPDATE crm_message_media SET material_id=${next.id}::uuid,material_version=${next.version},match_source='manual',matched_by_email=${user.email},matched_at=now(),updated_at=now() WHERE id=${input.mediaId}::uuid RETURNING updated_at::text AS revision`
   :sql<{revision:string}>`UPDATE crm_message_media SET material_id=NULL,material_version=NULL,match_source=NULL,matched_by_email=NULL,matched_at=NULL,updated_at=now() WHERE id=${input.mediaId}::uuid RETURNING updated_at::text AS revision`).execute(trx)).rows[0]!;
  const summary=mediaMaterialSummary({before:row.title,after:next?.title??null});
  await trx.insertInto('crmCommercialJournal').values({accountId:row.accountId,action:'message_media_material',actorEmail:user.email,actorName:user.displayName,metadata:{mediaId:input.mediaId,summary,before:{materialId:row.materialId,title:row.title},after:{materialId:next?.id??null,title:next?.title??null}}}).execute();
  return {revision:updated.revision,material:next?{id:next.id,title:next.title}:null};
 });
}
