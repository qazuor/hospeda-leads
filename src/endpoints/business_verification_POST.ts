import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {assertAccountWritable,lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {setStateChangeOrigin} from '../helpers/businessWorkflow';
import {WorkflowError,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema,type OutputType} from './business_verification_POST.schema';

/** Message of a second pending «no existe» report by the same user (409). */
export const REPORT_PENDING_MESSAGE='Ya avisaste que este negocio no existe. Un admin lo está revisando.';

/**
 * POST /_api/business/verification. `verify`: owner or admin (`canModifyBusiness`), idempotent. `report_not_exists`: owner or admin; adds a
 * pending item to the admin's «Para revisar» and leaves the business unchanged; a pending report of the same user is a 409.
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   await lockAccounts(trx,[input.accountId]);
   const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
   if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
   assertAccountWritable(user,account);
   if(input.action==='verify'){
    if(account.verifiedAt)return {action:'verify',verified:true,changed:false} satisfies OutputType;
    await setStateChangeOrigin(trx,{origin:'manual'});
    await trx.updateTable('crmAccounts').set({verifiedAt:sql`now()`,verifiedByEmail:user.email,updatedAt:sql`now()`}).where('id','=',input.accountId).execute();
    return {action:'verify',verified:true,changed:true} satisfies OutputType;
   }
   const pending=await trx.selectFrom('crmAccountReports').select('id').where('accountId','=',input.accountId).where('reporterEmail','=',user.email).where('status','=','pending').executeTakeFirst();
   if(pending)throw new WorkflowError(REPORT_PENDING_MESSAGE,409,'REPORT_PENDING');
   const report=await trx.insertInto('crmAccountReports').values({accountId:input.accountId,reporterEmail:user.email,note:input.note||null}).returning('id').executeTakeFirstOrThrow();
   return {action:'report_not_exists',reportId:String(report.id)} satisfies OutputType;
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
