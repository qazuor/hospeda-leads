import {sql,type RawBuilder} from 'kysely';
import type {MessageMediaView} from '../endpoints/messageMediaMaterial.schema';

/**
 * Spec 114 §7.6: SQL for the `media` of one message row, as `jsonb` (null when the message has no `crm_message_media` row). A correlated lookup on a
 * unique column, so a page of history stays one query. `owner` is the column of the message id the row hangs on (`i.id` inbound, `m.id` sent).
 */
export const messageMediaJsonSql=({direction,owner}:{direction:'in'|'out';owner:string}):RawBuilder<unknown>=>sql`(SELECT jsonb_build_object('id',mm.id::text,'kind',mm.kind,'fileName',mm.file_name,'durationSeconds',mm.duration_seconds,'transcribed',mm.transcribed,
 'hasCopy',mm.copy_object_key IS NOT NULL,'matchSource',mm.match_source,'revision',mm.updated_at::text,
 'material',CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id',s.id::text,'title',s.title,'kind',s.kind,'archived',(s.status<>'active' OR s.deleted_at IS NOT NULL),'versionId',cv.id::text) END)
 FROM crm_message_media mm LEFT JOIN crm_sales_materials s ON s.id=mm.material_id LEFT JOIN crm_sales_material_versions cv ON cv.material_id=s.id AND cv.version=s.current_version
 WHERE ${sql.ref(direction==='in'?'mm.inbound_message_id':'mm.message_id')}=${sql.ref(owner)})`;

/** Reads the `media` JSON a history query returned into the typed shape; null for none or anything malformed. */
export function messageMediaFrom({value}:{value:unknown}):MessageMediaView|null{
 const v=typeof value==='string'?safeParse(value):value;
 if(!v||typeof v!=='object')return null;
 const d=v as Record<string,unknown>,material=d.material as Record<string,unknown>|null|undefined;
 if(typeof d.id!=='string'||typeof d.kind!=='string'||typeof d.revision!=='string')return null;
 return {id:d.id,kind:d.kind as MessageMediaView['kind'],fileName:typeof d.fileName==='string'?d.fileName:null,durationSeconds:typeof d.durationSeconds==='number'?d.durationSeconds:null,transcribed:d.transcribed===true,hasCopy:d.hasCopy===true,matchSource:typeof d.matchSource==='string'?d.matchSource as MessageMediaView['matchSource']:null,revision:d.revision,
  material:material&&typeof material.id==='string'?{id:material.id,title:String(material.title??''),kind:material.kind as 'deliverable'|'internal'|'social',archived:material.archived===true,versionId:typeof material.versionId==='string'?material.versionId:null}:null};
}
const safeParse=(text:string):unknown=>{try{return JSON.parse(text)}catch{return null}};
