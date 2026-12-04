import {setAccountClassifications,type AccountClassification} from './accountClassification';
import {assertAccountWritable} from './crmPermissions';
import {reassignPendingTasks,businessCode} from './businessWorkflow';
import {createNotice} from './notices';
import {assertActiveAssignee} from './activeAssignee';
import { sql, type Selectable, type Transaction } from "kysely";
import type { CrmAccounts, DB } from "./schema";
import {expandToSellerGroups} from './accountSellerGroups';

export class BusinessFieldsConflict extends Error {}

/** Options of a responsible change. `notifyAssignee=false` skips `business_assigned` when the caller sends its own notice (approved request). */
export type ResponsibleChangeOptions={notifyAssignee?:boolean};

/** Who changes the businesses. `via:'mcp'` (spec 112 D8) is copied into the journal metadata. */
export type BusinessFieldsActor={email:string;displayName:string;role:"admin"|"user";via?:'mcp'};

/**
 * Spec 111 (§Casos borde, Reasignación; §Avisos): after a responsible change every pending task the previous responsible held on the business
 * moves to the new one (owner decision 2026-12-02: manual and admin-created tasks too; other people's tasks stay) and, when someone else made
 * the change, the new responsible gets `business_assigned`.
 */
async function afterResponsibleChange(trx:Transaction<DB>,{before,account,actorEmail,notify}:{before:Selectable<CrmAccounts>;account:Selectable<CrmAccounts>;actorEmail:string;notify:boolean}):Promise<void>{
  await reassignPendingTasks(trx,{accountId:String(account.id),fromEmail:before.assignedUserEmail,toEmail:account.assignedUserEmail});
  const toEmail=account.assignedUserEmail;
  if(notify&&toEmail&&toEmail!==actorEmail)await createNotice(trx,{userEmail:toEmail,kind:'business_assigned',accountId:String(account.id),title:`Te asignaron ${account.nombre}`,body:`${businessCode(account.id)}${account.ciudad?` · ${account.ciudad}`:''}`,link:`/accounts/${account.id}`});
}

/**
 * Columns written by a responsible change. A business in «Pedir ayuda» keeps its help with the new seller; a handed-over business
 * («Pasárselo al admin») stops being referred: the admin has decided who works it, and «Devolver al vendedor» no longer applies.
 */
export const responsibleFields=({before,assignedUserEmail}:{before:Selectable<CrmAccounts>;assignedUserEmail:string|null})=>
  !before.referredToLeandro?{assignedUserEmail}
  :before.referralMode==='handover'?{assignedUserEmail,referredToLeandro:false,referralMode:null,referredOriginalOwnerEmail:null}
  :{assignedUserEmail,referredOriginalOwnerEmail:assignedUserEmail};

export async function updateBusinessResponsibleForLockedAccounts(trx:Transaction<DB>,accounts:readonly Selectable<CrmAccounts>[],assignedUserEmail:string|null,actor:BusinessFieldsActor,options:ResponsibleChangeOptions={}):Promise<void>{
  for(const before of accounts){if(before.assignedUserEmail===assignedUserEmail)continue;
    assertAccountWritable(actor,before);
    const after=await trx.updateTable("crmAccounts").set({...responsibleFields({before,assignedUserEmail}),updatedAt:new Date()}).where("id","=",String(before.id)).returningAll().executeTakeFirstOrThrow();
    await trx.insertInto("crmCommercialJournal").values({accountId:before.id,contactId:null,action:"account_updated",actorEmail:actor.email,actorName:actor.displayName,metadata:sql`${JSON.stringify({before,after,...(actor.via?{via:actor.via}:{})})}::text::jsonb`}).execute();
    await afterResponsibleChange(trx,{before,account:after,actorEmail:actor.email,notify:options.notifyAssignee!==false});
  }
}

export async function updateBusinessFields(trx:Transaction<DB>,ids:string[],changes:{ciudad?:string|null;assignedUserEmail?:string|null;tipo?:string|null;subtipo?:string|null},actor:BusinessFieldsActor,expectedAssignedUserEmail?:string|null,options:ResponsibleChangeOptions={}){
  const seeds=changes.assignedUserEmail!==undefined?await trx.selectFrom("crmAccounts").selectAll().where("id","in",ids).execute():[];
  const activeSeeds=seeds.filter(a=>!a.deletedAt&&!a.archivedAt&&!a.mergedIntoId).map(a=>String(a.id));
  const expand=changes.assignedUserEmail!==undefined&&activeSeeds.length>0;
  const expanded=expand?[...new Set([...ids,...await expandToSellerGroups({trx,accountIds:activeSeeds})])].sort((a,b)=>BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0):ids;
  const accounts=await trx.selectFrom("crmAccounts").selectAll().where("id","in",expanded).orderBy("id").forUpdate().execute();
  if(expand){const fresh=[...new Set([...ids,...await expandToSellerGroups({trx,accountIds:activeSeeds})])].sort((a,b)=>BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0);if(fresh.length!==expanded.length||fresh.some((id,index)=>id!==expanded[index]))throw new BusinessFieldsConflict("Los datos cambiaron desde la revisión. Volvé a revisar antes de aplicar.");}
  if(accounts.length!==new Set(expanded).size)throw new Error("Uno de los negocios ya no existe.");
  if(expectedAssignedUserEmail!==undefined){const seed=accounts.find(a=>ids.includes(String(a.id)));if(seed?.assignedUserEmail!==expectedAssignedUserEmail)throw new BusinessFieldsConflict('Este dato cambió mientras lo editabas. Recargá los datos y revisá el nuevo valor.');}
  for(const before of accounts)assertAccountWritable(actor,before);
  if(changes.assignedUserEmail!==undefined)for(const before of accounts)await assertActiveAssignee(trx,{next:changes.assignedUserEmail,previous:before.assignedUserEmail});
  for(const before of accounts){
    if(changes.tipo!==undefined||changes.subtipo!==undefined){
      const rows=await trx.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',String(before.id)).orderBy('id').execute();
      const current=rows.length?rows:[...(before.tipo?[{tipo:before.tipo,subtipo:before.subtipo}]:[])];
      const nextTipo=changes.tipo===undefined?before.tipo:changes.tipo,nextSubtipo=changes.subtipo===undefined?(nextTipo===before.tipo?before.subtipo:null):changes.subtipo;
      const pairs:AccountClassification[]=[...current.filter(pair=>pair.tipo!==before.tipo||pair.subtipo!==before.subtipo),...(nextTipo?[{tipo:nextTipo,subtipo:nextSubtipo}]:[])];
      await setAccountClassifications({trx,accountId:String(before.id),pairs,actor,reason:'inline_badge'});
    }
    const changed=Object.keys(changes).some(key=>key==="assignedUserEmail"?before.assignedUserEmail!==changes.assignedUserEmail:key==='tipo'||key==='subtipo'?false:before[key as keyof typeof changes]!==changes[key as keyof typeof changes]);
    if(!changed)continue;
    const {tipo:_tipo,subtipo:_subtipo,...nonClassificationChanges}=changes;
    const fields={...nonClassificationChanges,...(changes.assignedUserEmail!==undefined?responsibleFields({before,assignedUserEmail:changes.assignedUserEmail}):{}),updatedAt:new Date()};
    const after=await trx.updateTable("crmAccounts").set(fields).where("id","=",String(before.id)).returningAll().executeTakeFirstOrThrow();
    await trx.insertInto("crmCommercialJournal").values({accountId:before.id,contactId:null,action:"account_updated",actorEmail:actor.email,actorName:actor.displayName,metadata:sql`${JSON.stringify({before,after,...(actor.via?{via:actor.via}:{})})}::text::jsonb`}).execute();
    if(changes.assignedUserEmail!==undefined)await afterResponsibleChange(trx,{before,account:after,actorEmail:actor.email,notify:options.notifyAssignee!==false});
  }
  return accounts;
}
