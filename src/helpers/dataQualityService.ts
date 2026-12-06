import {plural} from '../content/vocabulary';
import type {BusinessStatus} from './businessStatus';
import {businessCode,setStateChangeOrigin} from './businessWorkflow';
import {createNotice} from './notices';
import {activeAssigneeOrNull,assertActiveAssignee} from './activeAssignee';
import {cancelRecontactTaskFor} from './recontactTask';
import {assertAccountWritable,lockAccounts} from './crmPermissions';
import {createHash,randomUUID} from 'node:crypto';
import {sql,type Transaction,type Kysely} from 'kysely';
import {z} from 'zod';
import type {DB} from './schema';
import {classificationErrors,classificationListErrors,normalizeClassifications,setAccountClassifications,type AccountClassification} from './accountClassification';
import {findNewDncBlocker,DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check';
import {businessImportFields,accountExtraFields,businessFields,normalizeField,matchAccounts,dataFieldLabels} from './dataNormalization';
import {qualityMutation,type QualityMutation,type ReviewRow,type ImportResult} from '../endpoints/dataQuality.schema';
import {setWorkActor} from './workAudit';
import type {User} from './User';
import {loadSellerGroups,effectiveSellerEmail,isGroupSellerMember} from './accountSellerGroups';
import {parseClassificationImport} from './classificationImport';
import {mergeSelectionsWithDefaults} from './mergeSelections';
import {lockHospedaProcessor} from './hospedaProcessor';
export class QualityForbidden extends Error{}
export class QualityConflict extends Error{}
export class QualityValidation extends Error{}
const json=(v:unknown)=>JSON.parse(JSON.stringify(v));
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function qualityConfig(database:Kysely<DB>){const row=await database.selectFrom('appSettings').select('value').where('key','=','crm_data_quality').executeTakeFirstOrThrow();return z.object({maxRows:z.number().int().min(1).max(250),maxFileBytes:z.number().int().min(100).max(2097152)}).parse(JSON.parse(row.value));}
const activeAccounts=(database:Kysely<DB>)=>database.selectFrom('crmAccounts').selectAll().where('mergedIntoId','is',null).where('deletedAt','is',null).orderBy('id').execute();
function validDate(value:string){
 const m=value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);const day=m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:value;
 return /^\d{4}-\d{2}-\d{2}$/.test(day)&&!Number.isNaN(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day?day:null;
}
export async function reviewRows(database:Kysely<DB>,values:Record<string,string>[],mode:'business'|'opportunity'='opportunity'):Promise<ReviewRow[]>{
 const accounts=await activeAccounts(database);
 const users=await database.selectFrom('users').select(['email','displayName']).execute();
 const rows=await Promise.all(values.map(async(row,index)=>{
  const errors:string[]=[],warnings:string[]=[];
  if(!row.nombre?.trim())errors.push('Nombre obligatorio');
  if(mode==='business'){
   const unsupported=Object.keys(row).filter(f=>row[f].trim()&&!(businessImportFields as readonly string[]).includes(f));
   if(unsupported.length)errors.push('Solo negocios: quitá las columnas que no son del negocio: '+unsupported.join(', '));
   if(row.tipo?.trim()&&row.verticales?.trim())errors.push('No combines tipo y verticales en la misma fila.');
   const pairs=normalizeClassifications({pairs:parseClassificationImport(row.verticales,row.tipo,row.subtipo)});
   if(pairs.length>8)errors.push('Un negocio puede tener como máximo 8 verticales.');else for(const pair of pairs)errors.push(...await classificationErrors(database,pair.tipo,pair.subtipo));
  }else if(accountExtraFields.some(f=>!['tipo','subtipo'].includes(f)&&row[f]?.trim()))errors.push('Los datos de relevamiento requieren el modo Solo negocios.');
  for(const [field,value] of Object.entries(row)){
   if(!value.trim())continue;
   const n=normalizeField(field,value);
   if(n.validity==='invalid')errors.push(dataFieldLabels[field]+': '+n.observations);
   if(n.validity==='ambiguous')warnings.push(dataFieldLabels[field]+': '+n.observations);
   if(field==='verifiedOn'&&(!validDate(value.trim())||value.trim()>new Date().toISOString().slice(0,10)))errors.push('Fecha de verificación inválida o futura: usar AAAA-MM-DD.');
   if(field==='verificationUrls'&&value.split(/\s+/).some(url=>!/^https?:\/\//.test(url)||!z.string().url().safeParse(url).success))errors.push('URLs de verificación: usar URLs HTTP(S) separadas por espacios o líneas.');
   if(field.startsWith('fecha')&&!validDate(value.trim()))errors.push(dataFieldLabels[field]+': usar AAAA-MM-DD o DD/MM/AAAA válido');
   if(field==='prioridad'&&!['alta','media','baja'].includes(value.trim()))errors.push('Prioridad inválida');
   if(field==='clientePotencialRecurrente'&&!['true','false','si','sí','no','1','0','yes'].includes(value.trim().toLowerCase()))errors.push('Booleano inválido');
   if(field==='asignadoA'&&!users.some(u=>u.email===value.trim())&&users.filter(u=>u.displayName===value.trim()).length!==1)errors.push('Responsable inexistente o ambiguo');
  }
  return {index,values:row,errors,warnings,matches:matchAccounts(row,accounts),withinBatch:[] as number[]};
 }));
 for(const row of rows)for(const other of rows){if(other.index>=row.index)break;const matches=matchAccounts(row.values,[{id:String(other.index),nombre:other.values.nombre??'',ciudad:other.values.ciudad??null,telefono:other.values.telefono??null,email:other.values.email??null,sitioWeb:other.values.sitioWeb??null,direccion:other.values.direccion??null,whatsapp:other.values.whatsapp??null,perfilInstagram:other.values.perfilInstagram??null,perfilFacebook:other.values.perfilFacebook??null,updatedAt:new Date(0)}]);if(matches.length){row.withinBatch.push(other.index);other.withinBatch.push(row.index);}}
 return rows;
}
async function evidence(trx:Transaction<DB>,accountId:string,fields:Record<string,string>,user:User,source:{source:string;sourceUrl?:string|null;obtainedAt?:string|null},batchId:string|null){
 for(const [field,value] of Object.entries(fields)){
  if(!value.trim())continue;const n=normalizeField(field,value);
  await trx.insertInto('crmDataEvidence').values({accountId,originalAccountId:accountId,field,originalValue:value,normalizedValue:n.normalized,source:source.source,sourceUrl:source.sourceUrl??null,obtainedAt:source.obtainedAt??null,verifiedAt:null,validity:n.validity,observations:n.observations,batchId,actorEmail:user.email}).execute();
 }
}
async function snapshot(database:Kysely<DB>,sourceId:string,destinationId:string){
 const accounts=await database.selectFrom('crmAccounts').selectAll().where('id','in',[sourceId,destinationId]).orderBy('id').execute();
 const relations:Record<string,unknown[] >={};
 relations.sellerGroupMembers=(await sql`SELECT m.group_id,m.account_id,m.added_at,m.added_by FROM crm_account_seller_group_members m WHERE m.group_id IN (SELECT group_id FROM crm_account_seller_group_members WHERE account_id IN (${sourceId}::bigint,${destinationId}::bigint)) ORDER BY m.group_id,m.account_id`.execute(database)).rows;
 relations.classifications=await database.selectFrom('crmAccountClassifications').selectAll().where('accountId','in',[sourceId,destinationId]).orderBy('accountId').orderBy('id').execute();
 for(const table of ['crmContacts','crmTasks','crmActivities','crmDataEvidence','crmCommercialJournal','crmWorkJournal','crmAccountNotes','crmAccountSales','crmAccountReports','crmBusinessRequests'] as const)relations[table]=await database.selectFrom(table).selectAll().where('accountId','in',[sourceId,destinationId]).orderBy('id').execute();
 // These tables are intentionally queried using SQL: generated schema predates phase 3.
 for(const table of ['crm_messages','crm_inbound_messages','crm_contact_restrictions','crm_communication_responses','crm_communication_response_corrections','crm_communication_interaction_corrections','crm_communication_journal','crm_documents','crm_document_links','crm_auto_registrations','crm_sales_material_shares','crm_message_media'])relations[table]=(await sql`SELECT * FROM ${sql.table(table)} WHERE account_id IN (${sourceId}::bigint,${destinationId}::bigint) ORDER BY id`.execute(database)).rows;
 const documentIds=(relations.crm_documents as Array<{id:string}>).map(d=>d.id);
 if(documentIds.length)relations.crmDocumentVersions=(await sql`SELECT to_jsonb(v)-'file_data' AS metadata FROM crm_document_versions v WHERE document_id IN (${sql.join(documentIds.map(id=>sql`${id}::uuid`))}) ORDER BY id`.execute(database)).rows;
 return {accounts,relations};
}
export async function mergePreview(database:Kysely<DB>,sourceId:string,destinationId:string){
 if(sourceId===destinationId)throw new QualityValidation('Elegí dos negocios distintos');
 const data=await snapshot(database,sourceId,destinationId);
 const source=data.accounts.find(a=>String(a.id)===sourceId),destination=data.accounts.find(a=>String(a.id)===destinationId);
 if(!source||!destination||source.mergedIntoId||destination.mergedIntoId||source.deletedAt||destination.deletedAt)throw new QualityConflict('El negocio ya fue fusionado o no existe.');
 const groups=await loadSellerGroups({trx:database,accountIds:[sourceId,destinationId]}), sourceGroup=groups.find(g=>g.members.some(m=>m.id===sourceId)), destinationGroup=groups.find(g=>g.members.some(m=>m.id===destinationId));
 if(sourceGroup&&destinationGroup&&sourceGroup.groupId!==destinationGroup.groupId)throw new QualityConflict('Estos negocios están vinculados con otros. Igualá el vendedor o desvinculalos antes de fusionar.');
 if(sourceGroup&&!destinationGroup){const active=sourceGroup.members.filter(isGroupSellerMember),sellers=[...new Set(active.map(effectiveSellerEmail))];if(sellers.length>1||(sellers.length===1&&destination.assignedUserEmail!==sellers[0]))throw new QualityConflict('Estos negocios están vinculados con otros. Igualá el vendedor o desvinculalos antes de fusionar.');}
 const resultingSellerGroup=sourceGroup?{groupId:sourceGroup.groupId,members:sourceGroup.members.filter(m=>!destinationGroup||m.id!==sourceId).map(m=>!destinationGroup&&m.id===sourceId?{...m,id:destinationId,nombre:destination.nombre}:m),destinationTakesSourcePlace:!destinationGroup}:null;
 const dates=[source.clientSince,destination.clientSince].filter((d):d is Date=>!!d).sort((a,b)=>a.getTime()-b.getTime());
 const classifications=data.relations.classifications as Array<{accountId:string;tipo:string;subtipo:string|null}>;const classified={source:classifications.filter(r=>r.accountId===sourceId).map(({tipo,subtipo})=>({tipo,subtipo})),destination:classifications.filter(r=>r.accountId===destinationId).map(({tipo,subtipo})=>({tipo,subtipo}))};const union=normalizeClassifications({pairs:[...classified.destination,...classified.source]});if(union.length>8)throw new QualityValidation('El negocio fusionado tendría más de 8 verticales. Quitá alguna antes de fusionar.');
 return {source,destination,classificationPairs:union,token:digest(data),counts:Object.fromEntries(Object.entries(data.relations).map(([k,v])=>[k,v.length])),policy:{doNotContact:source.doNotContact||destination.doNotContact,/** Spec 111: the status is the source of truth; a client on either side keeps the survivor a client, otherwise it keeps its own status. */status:(source.status==='client'||destination.status==='client'?'client':destination.status) as BusinessStatus,commercialStatus:source.status==='client'||destination.status==='client'?'client':'prospect',clientSince:dates[0]?.toISOString()??null},sellerGroup:resultingSellerGroup,snapshot:data};
}
export async function mutateQuality(database:Kysely<DB>,raw:QualityMutation,user:User,policy?:{businessCreateOnly:true}){
 const input=qualityMutation.parse(raw);
 if(!policy&&input.action.startsWith("import_")&&user.role!=="admin")throw new QualityForbidden("Solo un administrador puede importar negocios.");
 if(policy&&(input.action!=='import_preview'&&input.action!=='import_confirm'))throw new QualityForbidden('La clave solo permite importar negocios.');
 if(policy&&input.action==='import_preview'&&(input.mode!=='business'||input.rows.length>30||input.rows.some(r=>r.asignadoA?.trim())))throw new QualityForbidden('Solo negocios sin asignación, hasta 30 filas.');
 if(policy&&input.action==='import_confirm'&&input.decisions.some(d=>d.action==='update'))throw new QualityForbidden('La clave no permite actualizar negocios.');
 if(input.action.startsWith('merge')&&user.role!=='admin')throw new QualityForbidden('Solo admin puede fusionar negocios.');
 if(input.action==='merge_preview'){const {snapshot:_,...preview}=await mergePreview(database,input.sourceId,input.destinationId);return preview;}
 return database.transaction().execute(async trx=>{
  await setWorkActor(trx,user);
  if(input.action==='import_preview'){
   if(input.mode!=='business')throw new QualityConflict('La importación solo crea negocios. Volvé a importar el archivo en modo Solo negocios.');
   if(input.obtainedAt&&new Date(input.obtainedAt)>new Date())throw new QualityValidation('Fecha de obtención futura.');
   const config=await qualityConfig(trx);if(input.rows.length>config.maxRows||Buffer.byteLength(JSON.stringify(input.rows))>config.maxFileBytes)throw new QualityValidation('El lote supera los límites configurados.');
   if(user.role!=='admin'&&input.rows.some(r=>r.asignadoA?.trim()))throw new QualityForbidden('Solo admin importa responsables.');
   const values=input.rows.map(r=>({...r}));
   const canonical=values.map(r=>Object.fromEntries(Object.entries(r).filter(([,v])=>v.trim())));
   const fingerprint=digest(input.mode==='business'?{mode:input.mode,rows:canonical}:canonical);const batchId=randomUUID();
   await trx.insertInto('crmImportBatches').values({id:batchId,fingerprint,ownerEmail:user.email,mode:input.mode,source:input.source,sourceUrl:input.sourceUrl??null,obtainedAt:input.obtainedAt??null,rows:json(values)}).onConflict(oc=>oc.column('fingerprint').doNothing()).execute();
   const batch=await trx.selectFrom('crmImportBatches').selectAll().where('fingerprint','=',fingerprint).executeTakeFirstOrThrow();
   if(batch.ownerEmail!==user.email&&user.role!=='admin')throw new QualityConflict('Ese archivo ya tiene un lote. Pedí al administrador revisar el lote existente.');
   return {batchId:batch.id,status:batch.status,mode:batch.mode,source:batch.source,sourceUrl:batch.sourceUrl,rows:await reviewRows(trx,values,batch.mode),result:batch.result??undefined};
  }
  if(input.action==='import_confirm'){
   const batch=await trx.selectFrom('crmImportBatches').selectAll().where('id','=',input.batchId).forUpdate().executeTakeFirstOrThrow();
   if(policy&&(batch.mode!=='business'||batch.ownerEmail!==user.email))throw new QualityForbidden('Lote no autorizado para esta clave.');
   if(batch.ownerEmail!==user.email&&user.role!=='admin')throw new QualityForbidden('Lote de otro usuario.');
   if(batch.status==='completed')return batch.result;
   if(batch.mode!=='business')throw new QualityConflict('Este lote histórico usa un modo de importación que ya no existe. Volvé a importar el archivo en modo Solo negocios.');
   // Bounded manual imports serialize against writers to recheck duplicates and previews safely: duplicate detection must also block
   // concurrent INSERTs into crm_accounts, which row locks cannot do, so this path keeps the table lock.
   await sql`LOCK TABLE crm_accounts IN SHARE ROW EXCLUSIVE MODE`.execute(trx);
   const values=z.array(z.record(z.string())).parse(batch.rows);const review=await reviewRows(trx,values,batch.mode);
   if(policy&&(values.length>30||values.some(r=>r.asignadoA?.trim())))throw new QualityForbidden('Solo negocios sin asignación, hasta 30 filas.');
   if(input.decisions.length!==review.length||new Set(input.decisions.map(d=>d.index)).size!==review.length||input.decisions.some(d=>d.index>=review.length))throw new QualityValidation('Revisá todas las filas una sola vez.');
   const result:ImportResult={batchId:batch.id,imported:0,updated:0,skipped:0,errors:0,details:[]};
   const selectedTargets=new Set<string>();
   for(const row of review){
    const d=input.decisions.find(d=>d.index===row.index)!;
    if(d.action==='skip'){result.skipped++;result.details.push({index:row.index,action:'skip'});continue;}
    if(policy&&(row.matches.length||row.withinBatch.length))throw new QualityConflict(`Fila ${row.index+1}: coincidencia detectada; omití la fila.`);
    if(row.errors.length)throw new QualityValidation(`Fila ${row.index+1}: ${row.errors.join('; ')}`);
    if((row.warnings.length||row.matches.length||row.withinBatch.length)&&!d.acknowledge)throw new QualityValidation(`Fila ${row.index+1}: confirmá coincidencias y datos ambiguos.`);
    const fields=Object.fromEntries(Object.entries(row.values).filter(([,v])=>v.trim()));
    if(user.role!=='admin'&&fields.asignadoA)throw new QualityForbidden('Solo admin importa responsables.');
    if(d.action==='create'&&batch.mode==='business'){
     if(await findNewDncBlocker(trx,{after:fields}))throw new QualityConflict(`Fila ${row.index+1}: ${DNC_DUPLICATE_MESSAGE}`);
     const assigned=fields.asignadoA?await trx.selectFrom('users').select('email').where(eb=>eb.or([eb('email','=',fields.asignadoA.trim()),eb('displayName','=',fields.asignadoA.trim())])).executeTakeFirstOrThrow():null;
     const data=Object.fromEntries(Object.entries(fields).filter(([f])=>(businessFields as readonly string[]).includes(f)));
     const importedPairs:AccountClassification[]=parseClassificationImport(fields.verticales,fields.tipo,fields.subtipo);
     await assertActiveAssignee(trx,{next:assigned?.email,previous:null});
     const account=await trx.insertInto('crmAccounts').values({...data,nombre:fields.nombre,assignedUserEmail:assigned?.email??null}).returningAll().executeTakeFirstOrThrow();
     try{await setAccountClassifications({trx,accountId:String(account.id),pairs:importedPairs,actor:user,reason:'import'});}catch(error){throw new QualityValidation(error instanceof Error?error.message:'Clasificación inválida.');}
     await evidence(trx,String(account.id),Object.fromEntries(Object.entries(data).filter(([field])=>field!=='verticales')),user,{source:batch.source,sourceUrl:batch.sourceUrl,obtainedAt:batch.obtainedAt?.toISOString()},batch.id);
     await trx.insertInto('crmCommercialJournal').values({accountId:String(account.id),action:'account_created',actorEmail:user.email,actorName:user.displayName,metadata:json({after:account,batchId:batch.id,source:batch.source})}).execute();
     result.imported++;result.details.push({index:row.index,action:'create',id:String(account.id),accountId:String(account.id),entity:'business'});
    }else{
     if(!d.targetId||!d.revision)throw new QualityValidation('Elegí negocio destino para actualizar.');
     if(!row.matches.some(m=>m.id===d.targetId))throw new QualityConflict('El destino ya no coincide con la fila. Revisá el preview.');
     if(selectedTargets.has(d.targetId))throw new QualityValidation('Dos filas actualizan el mismo negocio: unificá las filas primero.');selectedTargets.add(d.targetId);
     const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',d.targetId).where('mergedIntoId','is',null).where('deletedAt','is',null).forUpdate().executeTakeFirstOrThrow();
     if(account.updatedAt.toISOString()!==d.revision)throw new QualityConflict(`Fila ${row.index+1}: el destino cambió. Generá el preview nuevamente.`);
     if(user.role!=='admin'&&account.assignedUserEmail!==user.email)throw new QualityForbidden('Solo podés actualizar tus negocios asignados.');
     if(await findNewDncBlocker(trx,{after:{...account,...fields},before:account,excludeId:d.targetId}))throw new QualityConflict(`Fila ${row.index+1}: ${DNC_DUPLICATE_MESSAGE}`);
     const unsupported=Object.keys(fields).filter(f=>!(businessFields as readonly string[]).includes(f)&&f!=='verticales');
     if(unsupported.length)throw new QualityValidation(`Fila ${row.index+1}: actualizar negocio solo acepta datos generales; quitá ${unsupported.map(f=>dataFieldLabels[f]||f).join(', ')} del mapeo o creá/omití la fila.`);
     const incoming:AccountClassification[]=parseClassificationImport(fields.verticales,fields.tipo,fields.subtipo);
     const existingPairs=await trx.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',d.targetId).execute();
     const pairErrors=await classificationListErrors({db:trx,pairs:[...existingPairs,...incoming],previous:existingPairs});if(pairErrors.length)throw new QualityValidation(pairErrors.join(' '));
     const cleanFields=Object.fromEntries(Object.entries(fields).filter(([f])=>!['tipo','subtipo','verticales'].includes(f)));
     await setStateChangeOrigin(trx,{origin:'system',cause:'merge'});
   const after=await trx.updateTable('crmAccounts').set({...cleanFields,updatedAt:new Date()}).where('id','=',d.targetId).returningAll().executeTakeFirstOrThrow();
     try{await setAccountClassifications({trx,accountId:d.targetId,pairs:[...existingPairs,...incoming],actor:user,reason:'import'});}catch(error){throw new QualityValidation(error instanceof Error?error.message:'Clasificación inválida.');}
     await evidence(trx,d.targetId,Object.fromEntries(Object.entries(fields).filter(([field])=>field!=='verticales')),user,{source:batch.source,sourceUrl:batch.sourceUrl,obtainedAt:batch.obtainedAt?.toISOString()},batch.id);
     await trx.insertInto('crmCommercialJournal').values({accountId:d.targetId,action:'import_updated',actorEmail:user.email,actorName:user.displayName,metadata:json({before:account,after,batchId:batch.id})}).execute();
     result.updated++;result.details.push({index:row.index,action:'update',id:d.targetId});
    }
   }
   await trx.updateTable('crmImportBatches').set({status:'completed',completedAt:new Date(),result:json(result),decisions:json(input.decisions)}).where('id','=',batch.id).execute();
   return result;
  }
  if(input.action==='merge_confirm'){
   // Spec 113: the Hospeda processor and link decisions lock businesses after its advisory lock; taking it first keeps one lock order
   // (no deadlock) and no live event lands on the source while its links move.
   await lockHospedaProcessor(trx);
   // Freeze all affected relationships, including legacy writers and JSON contact references.
   await sql`LOCK TABLE crm_accounts,crm_contacts,crm_tasks,crm_activities,crm_data_evidence,crm_commercial_journal,crm_work_journal,crm_account_notes,crm_account_sales,crm_account_reports,crm_business_requests,crm_task_postponements,crm_notices,crm_communication_reads,crm_inbound_messages,crm_messages,crm_contact_restrictions,crm_communication_responses,crm_communication_response_corrections,crm_communication_interaction_corrections,crm_communication_journal,crm_documents,crm_document_links,crm_document_versions,crm_sales_material_shares,crm_message_media IN SHARE ROW EXCLUSIVE MODE`.execute(trx);
   // Merges keep the table lock (it excludes communication/resource writers, which take ROW EXCLUSIVE first) and also take both business rows, like every per-account writer.
   const groupAccounts=await sql<{id:string}>`SELECT DISTINCT member.account_id::text id FROM crm_account_seller_group_members member WHERE member.group_id IN (SELECT group_id FROM crm_account_seller_group_members WHERE account_id IN (${input.sourceId}::bigint,${input.destinationId}::bigint))`.execute(trx);
   const lockedIds=[input.sourceId,input.destinationId,...groupAccounts.rows.map(r=>r.id)];
   await lockAccounts(trx,lockedIds);
   const latestIds=await sql<{id:string}>`SELECT DISTINCT member.account_id::text id FROM crm_account_seller_group_members member WHERE member.group_id IN (SELECT group_id FROM crm_account_seller_group_members WHERE account_id IN (${input.sourceId}::bigint,${input.destinationId}::bigint))`.execute(trx);
   if(latestIds.rows.some(r=>!lockedIds.includes(r.id)))throw new QualityConflict('Cambió el negocio o sus relaciones. Revisá un nuevo preview antes de fusionar.');
   const p=await mergePreview(trx,input.sourceId,input.destinationId);
   if(p.token!==input.token)throw new QualityConflict('Cambió el negocio o sus relaciones. Revisá un nuevo preview antes de fusionar.');
   const selections=mergeSelectionsWithDefaults({selections:input.selections});
   if(businessFields.some(f=>!['tipo','subtipo'].includes(f)&&!selections[f]))throw new QualityValidation('Elegí el valor de cada campo.');
   const fields=Object.fromEntries(businessFields.filter(f=>!['tipo','subtipo'].includes(f)).map(f=>[f,p[selections[f]!][f]]));
   const group=p.sellerGroup as {groupId:string;members:Array<{id:string}>;destinationTakesSourcePlace:boolean}|null;
   if(group){
    const memberIds=group.members.map(m=>m.id);
    if(group.destinationTakesSourcePlace)await trx.updateTable('crmAccountSellerGroupMembers').set({accountId:input.destinationId}).where('accountId','=',input.sourceId).execute();
    else {await trx.deleteFrom('crmAccountSellerGroupMembers').where('accountId','=',input.sourceId).execute();if(memberIds.length<=1){await trx.deleteFrom('crmAccountSellerGroupMembers').where('groupId','=',group.groupId).execute();await trx.deleteFrom('crmAccountSellerGroups').where('id','=',group.groupId).execute();}}
    const action=group.destinationTakesSourcePlace?'account_seller_group_linked':'account_seller_group_unlinked';
    for(const accountId of new Set([input.sourceId,input.destinationId,...memberIds]))await trx.insertInto('crmCommercialJournal').values({accountId,contactId:null,action,actorEmail:user.email,actorName:user.displayName,metadata:json({groupId:group.groupId,sourceId:input.sourceId,destinationId:input.destinationId,members:memberIds})}).execute();
   }
   if(!String(fields.nombre??'').trim())throw new QualityValidation('Nombre obligatorio');
   await sql`SET CONSTRAINTS ALL DEFERRED`.execute(trx);
   const sourceHasPrimary=await trx.selectFrom('crmContacts').select('id').where('accountId','=',input.sourceId).where('isPrimary','=',true).where('deletedAt','is',null).executeTakeFirst();
   const destHasPrimary=await trx.selectFrom('crmContacts').select('id').where('accountId','=',input.destinationId).where('isPrimary','=',true).where('deletedAt','is',null).executeTakeFirst();
   if(sourceHasPrimary&&destHasPrimary)await trx.updateTable('crmContacts').set({isPrimary:false,updatedAt:new Date()}).where('id','=',sourceHasPrimary.id).execute();
   await trx.updateTable('crmContacts').set({accountId:input.destinationId,updatedAt:new Date()}).where('accountId','=',input.sourceId).execute();
   // Spec 111: one pending sale per business. Two pending sales must be decided before merging; nothing else blocks.
   const pendingSales=await sql<{n:number}>`SELECT count(*)::int n FROM crm_account_sales WHERE account_id IN (${input.sourceId}::bigint,${input.destinationId}::bigint) AND status='pending'`.execute(trx);
   if((pendingSales.rows[0]?.n??0)>1)throw new QualityConflict('Los dos negocios tienen una venta pendiente. Decidí una antes de fusionar.');
   const sourcePendingTasks=(await trx.selectFrom('crmTasks').select('id').where('accountId','=',input.sourceId).where('status','=','pending').where('deletedAt','is',null).execute()).map(row=>String(row.id));
   for(const table of ['crmTasks','crmActivities','crmDataEvidence','crmAccountNotes','crmAccountSales','crmTaskPostponements','crmNotices'] as const)await trx.updateTable(table).set({accountId:input.destinationId}).where('accountId','=',input.sourceId).execute();
   // Smoke 3 m11 + review of bc0f83ee: the pending tasks the source's responsible held (and unassigned ones) go to the responsible of the
   // business that remains, or to the admin merging when it has none, so nothing stays on a business nobody can open. Tasks held by an
   // admin or by a third seller stay with them. The crm_task_audit trigger journals each change with this actor (setWorkActor above).
   const destinationResponsible=(await trx.selectFrom('crmAccounts').select('assignedUserEmail').where('id','=',input.destinationId).executeTakeFirstOrThrow()).assignedUserEmail;
   const receiver=(await activeAssigneeOrNull(trx,destinationResponsible))??user.email;
   const sourceResponsible=p.source.assignedUserEmail;
   if(sourcePendingTasks.length){
    const moved=await sql<{id:string;title:string}>`UPDATE crm_tasks t SET assigned_user_email=${receiver},updated_at=now() WHERE t.id IN (${sql.join(sourcePendingTasks.map(id=>sql`${id}::bigint`))})
     AND t.assigned_user_email IS DISTINCT FROM ${receiver}
     AND (t.assigned_user_email IS NULL OR lower(t.assigned_user_email)=lower(${sourceResponsible??''}))
     AND NOT EXISTS(SELECT 1 FROM users u WHERE lower(u.email)=lower(t.assigned_user_email) AND u.role='admin') RETURNING t.id::text id,t.title`.execute(trx);
    if(moved.rows.length&&receiver!==user.email)await createNotice(trx,{userEmail:receiver,kind:'task_assigned',accountId:input.destinationId,link:'/tasks',
     title:moved.rows.length===1?`Te pasamos una tarea: ${moved.rows[0]!.title}`:`Te pasamos ${plural(moved.rows.length,'tarea','tareas')}`,body:`Vienen de ${businessCode(input.sourceId)}, que se fusionó con ${businessCode(input.destinationId)}.`});
   }
   // Pending requests and reports are unique per person and business, and reads per user and business: a row that would collide stays on the merged source.
   await sql`UPDATE crm_business_requests r SET account_id=${input.destinationId}::bigint WHERE r.account_id=${input.sourceId}::bigint AND NOT (r.status='pending' AND EXISTS(SELECT 1 FROM crm_business_requests d WHERE d.account_id=${input.destinationId}::bigint AND d.requester_email=r.requester_email AND d.status='pending'))`.execute(trx);
   await sql`UPDATE crm_account_reports r SET account_id=${input.destinationId}::bigint WHERE r.account_id=${input.sourceId}::bigint AND NOT (r.status='pending' AND EXISTS(SELECT 1 FROM crm_account_reports d WHERE d.account_id=${input.destinationId}::bigint AND d.reporter_email=r.reporter_email AND d.status='pending'))`.execute(trx);
   await sql`UPDATE crm_communication_reads r SET account_id=${input.destinationId}::bigint WHERE r.account_id=${input.sourceId}::bigint AND NOT EXISTS(SELECT 1 FROM crm_communication_reads d WHERE d.account_id=${input.destinationId}::bigint AND d.user_id=r.user_id)`.execute(trx);
   for(const table of ['crm_messages','crm_inbound_messages','crm_contact_restrictions','crm_communication_responses','crm_communication_response_corrections','crm_communication_interaction_corrections','crm_communication_journal','crm_documents','crm_document_links','crm_auto_registrations','crm_sales_material_shares','crm_message_media'])await sql`UPDATE ${sql.table(table)} SET account_id=${input.destinationId}::bigint WHERE account_id=${input.sourceId}::bigint`.execute(trx);
   // Spec 113: Hospeda links (unique per user + vertical, never per business) follow the business that remains, so live events never land on a merged one.
   await trx.updateTable('hospedaLinks').set({accountId:input.destinationId,version:sql`version+1`,updatedAt:sql`now()`}).where('accountId','=',input.sourceId).execute();
   if(p.policy.doNotContact)await cancelRecontactTaskFor(trx,{accountId:input.destinationId,cause:'dnc'});
   try{await setAccountClassifications({trx,accountId:input.destinationId,pairs:p.classificationPairs as AccountClassification[],trustedPairs:(p.snapshot.relations.classifications as Array<{accountId:string;tipo:string;subtipo:string|null}>).filter(r=>r.accountId===input.sourceId).map(({tipo,subtipo})=>({tipo,subtipo})),actor:user,reason:'merge'});}catch(error){throw new QualityValidation(error instanceof Error?error.message:'Clasificación inválida.');}
   const after=await trx.updateTable('crmAccounts').set({...fields,doNotContact:p.policy.doNotContact,status:p.policy.status,clientSince:p.policy.clientSince,updatedAt:new Date()}).where('id','=',input.destinationId).returningAll().executeTakeFirstOrThrow();
   await trx.insertInto('crmAccountMerges').values({sourceId:input.sourceId,destinationId:input.destinationId,actorEmail:user.email,reason:input.reason,snapshot:json(p.snapshot),selections:json(input.selections)}).execute();
   await trx.insertInto('crmCommercialJournal').values({accountId:input.destinationId,action:'account_merged',actorEmail:user.email,actorName:user.displayName,metadata:json({sourceId:input.sourceId,reason:input.reason,before:p.destination,after})}).execute();
   await trx.updateTable('crmAccounts').set({mergedIntoId:input.destinationId,mergedAt:new Date(),updatedAt:new Date()}).where('id','=',input.sourceId).execute();
   await sql`SET CONSTRAINTS ALL IMMEDIATE`.execute(trx);
   return {id:input.destinationId};
  }
  const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).where('mergedIntoId','is',null).where('deletedAt','is',null).forUpdate().executeTakeFirstOrThrow();
  assertAccountWritable(user,account);
  const contact=input.contactId?await trx.selectFrom('crmContacts').selectAll().where('id','=',input.contactId).where('accountId','=',input.accountId).where('deletedAt','is',null).executeTakeFirstOrThrow():null;
  const entity=contact??account;
  const allowed=contact?['name','phone','email','position','preferredChannel']:businessFields;
  if(!(allowed as readonly string[]).includes(input.field))throw new QualityValidation('Ese dato no se puede verificar.');
  if(entity.updatedAt.toISOString()!==input.revision)throw new QualityConflict('El dato cambió. Actualizá y revisá nuevamente.');
  for(const date of [input.obtainedAt,input.verifiedAt])if(date&&new Date(date)>new Date())throw new QualityValidation('No se permite una fecha futura.');
  const value=String(entity[input.field as keyof typeof entity]??'')||null,n=normalizeField(input.field,value);
  await trx.insertInto('crmDataEvidence').values({accountId:input.accountId,originalAccountId:input.accountId,contactId:input.contactId??null,field:input.field,originalValue:value,normalizedValue:n.normalized,source:input.source,sourceUrl:input.sourceUrl??null,obtainedAt:input.obtainedAt??null,verifiedAt:input.verifiedAt??null,validity:input.validity,observations:input.observations,actorEmail:user.email}).execute();
  return {id:input.accountId};
 });
}
