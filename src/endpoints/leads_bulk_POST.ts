import {CrmForbidden,assertBusinessAccess} from '../helpers/crmPermissions';
import {setWorkActor} from "../helpers/workAudit";
import {createHash} from "node:crypto";
import superjson from "superjson";
import { db } from "../helpers/db";
import { getServerUserSession } from "../helpers/getServerUserSession";
import { BusinessFieldsConflict, updateBusinessFields } from "../helpers/updateBusinessFields";
import { schema, type OutputType, type BulkPreview } from "./leads_bulk_POST.schema";
import {errorResponse} from '../helpers/errorResponse';
import {parseBody} from '../helpers/parseBody';
import {expandToSellerGroups,loadSellerGroups} from '../helpers/accountSellerGroups';

const byId=(a:string,b:string)=>BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0;

/** Spec 111: bulk change of businesses (responsible, city, vertical/subtype). Every target is authorized before any write; a mixed batch rolls back. */
export async function handle(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const input=schema.parse(await parseBody(request));
    if(input.changes.assignedUserEmail!==undefined&&user.role!=="admin")throw new CrmForbidden("Solo un administrador puede modificar el responsable.");
    const ids=[...new Set(input.ids.map(String))];
    const result=await db.transaction().execute(async trx=>{
      await setWorkActor(trx,user);
      let accountIds=ids,seeds:string[]=[];
      if(input.changes.assignedUserEmail!==undefined){
        seeds=(await trx.selectFrom('crmAccounts').select('id').where('id','in',ids).where('deletedAt','is',null).where('archivedAt','is',null).where('mergedIntoId','is',null).execute()).map(a=>String(a.id));
        accountIds=[...new Set([...ids,...await expandToSellerGroups({trx,accountIds:seeds})])].sort(byId);
      }
      const businesses=await trx.selectFrom("crmAccounts").selectAll().where("id","in",accountIds).orderBy("id").forUpdate().execute();
      for(const id of ids)await assertBusinessAccess(trx,id,user,true);
      if(input.changes.assignedUserEmail!==undefined){
        const fresh=[...new Set([...ids,...await expandToSellerGroups({trx,accountIds:seeds})])].sort(byId);
        if(fresh.length!==accountIds.length||fresh.some((id,index)=>id!==accountIds[index]))throw new BusinessFieldsConflict('Los datos cambiaron desde la revisión. Volvé a revisar antes de aplicar.');
      }
      const fingerprint=createHash('sha256').update(superjson.stringify({ids:[...ids].sort(),changes:input.changes,businesses})).digest('hex');
      if(input.expectedFingerprint&&input.expectedFingerprint!==fingerprint)throw new BusinessFieldsConflict('Los datos cambiaron desde la revisión. Volvé a revisar antes de aplicar.');
      if(input.preview){
        const selected=new Set(ids),linkedTo=new Map<string,string>();
        for(const group of await loadSellerGroups({trx,accountIds:ids})){const chosen=ids.find(id=>group.members.some(member=>member.id===id));if(chosen)for(const member of group.members)if(!selected.has(member.id))linkedTo.set(member.id,chosen);}
        return {fingerprint,businesses:businesses.map(a=>({id:String(a.id),nombre:a.nombre,ciudad:a.ciudad,assignedUserEmail:a.assignedUserEmail,linked:!selected.has(String(a.id)),linkedTo:linkedTo.get(String(a.id))??null}))} satisfies BulkPreview;
      }
      if(input.changes.ciudad!==undefined)await updateBusinessFields(trx,ids,{ciudad:input.changes.ciudad??null},user);
      if(input.changes.tipo!==undefined||input.changes.subtipo!==undefined)await updateBusinessFields(trx,ids,{...(input.changes.tipo!==undefined?{tipo:input.changes.tipo??null}:{}),...(input.changes.subtipo!==undefined?{subtipo:input.changes.subtipo??null}:{})},user);
      if(input.changes.assignedUserEmail!==undefined)await updateBusinessFields(trx,ids,{assignedUserEmail:input.changes.assignedUserEmail??null},user);
      return accountIds.length;
    });
    const out:OutputType=typeof result==="number"?{ok:true,updated:result}:{ok:true,updated:0,preview:result};
    return new Response(superjson.stringify(out),{headers:{"Content-Type":"application/json"}});
  }catch(error){
    return errorResponse(error,error instanceof CrmForbidden?403:error instanceof BusinessFieldsConflict?409:400);
  }
}
