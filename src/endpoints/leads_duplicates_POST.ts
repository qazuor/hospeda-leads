import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {markNotDuplicates} from '../helpers/businessNotDuplicates';
import {WorkflowError,assertAdmin,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema,type OutputType} from './leads_duplicates_POST.schema';

/**
 * POST /_api/leads_duplicates. Admin only (403). «No son duplicados» for a pair shown in Duplicados, with an optional reason; journaled on
 * both businesses. Both must be live (not merged or trashed): Duplicados only compares live businesses. Repeating it is a no-op.
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:'Solo un administrador puede marcar negocios como no duplicados.'});
  const input=schema.parse(await parseBody(request));
  const created=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   await lockAccounts(trx,input.accountIds);
   const live=await trx.selectFrom('crmAccounts').select('id').where('id','in',[...input.accountIds]).where('deletedAt','is',null).where('mergedIntoId','is',null).execute();
   if(live.length!==2)throw new WorkflowError('Alguno de los negocios ya no está disponible. Actualizá Duplicados.',409);
   return markNotDuplicates(trx,{accountId:input.accountIds[0],otherIds:[input.accountIds[1]],reason:input.reason,source:'manual',actor:user});
  });
  return jsonResponse({ok:true,created:created>0} satisfies OutputType);
 }catch(error){return errorJson(error);}
}
