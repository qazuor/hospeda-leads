import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {CrmForbidden,assertAccountWritable,lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {localDay} from '../helpers/workDates';
import {SELLER_STATUS_LOCKED,canSetStatusManually} from '../helpers/businessStatus';
import {PAST_DATE_MESSAGE,dueDateForChoice} from '../helpers/communicationOutcome';
import {createAutomaticTask,createPendingSale,setStateChangeOrigin,taskOwnerFor,cancelTasksOfKinds,businessCode,type CreatedTask} from '../helpers/businessWorkflow';
import {createNotice} from '../helpers/notices';
import {STATUS_CHANGED_MESSAGE,WorkflowError,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema,type OutputType} from './business_status_POST.schema';

/** Default reason recorded on a pending sale the admin closes with a manual status change. */
const ADMIN_MANUAL_SALE_REASON='El admin corrigió el estado a mano';

/**
 * POST /_api/business/status. Seller (owner): any status but Cliente and never out of Vendido · por confirmar / Cliente (403). Admin: any
 * transition; leaving Vendido · por confirmar closes the pending sale (confirmed to Cliente, rejected otherwise). No le interesa needs
 * «Retomar» (a date creates the retake task); Vendido creates the pending sale and its follow-up task. Origin `manual`.
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(await parseBody(request));
  const today=localDay();
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   await lockAccounts(trx,[input.accountId]);
   const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
   if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
   assertAccountWritable(user,account);
   if(account.status!==input.expectedStatus)throw new WorkflowError(STATUS_CHANGED_MESSAGE,409,'STATUS_CHANGED');
   if(account.status===input.status)throw new WorkflowError('El negocio ya está en ese estado.',400,'SAME_STATUS');
   if(!canSetStatusManually({role:user.role,from:account.status,to:input.status}))throw new CrmForbidden(input.status==='client'?'Solo un admin puede marcar un negocio como Cliente.':SELLER_STATUS_LOCKED);
   const retakeDue=input.retake&&input.retake!=='never'?input.retake.kind==='date'?input.retake.date:dueDateForChoice({choice:input.retake.choice,today}):null;
   if(retakeDue&&retakeDue<today)throw new WorkflowError(PAST_DATE_MESSAGE,400,'PAST_DATE');
   await setStateChangeOrigin(trx,{origin:'manual',cause:input.reason||null});
   const owner=taskOwnerFor({account,actorEmail:user.email});
   let createdTask:CreatedTask|null=null,saleId:string|null=null;
   if(account.status==='sold_pending'){// Only an admin reaches here (canSetStatusManually).
    const confirm=input.status==='client';
    const sale=await trx.updateTable('crmAccountSales').set({status:confirm?'confirmed':'rejected',decidedByEmail:user.email,decidedAt:sql`now()`,rejectReason:confirm?null:(input.reason&&input.reason.length>=3?input.reason:ADMIN_MANUAL_SALE_REASON)}).where('accountId','=',String(account.id)).where('status','=','pending').returning(['sellerEmail']).executeTakeFirst();
    if(!confirm)await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:['sold_followup'],result:'Se canceló porque el admin cambió el estado'});
    if(sale)await createNotice(trx,{userEmail:sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:confirm?`El admin confirmó la venta de ${account.nombre}`:`El admin rechazó la venta de ${account.nombre}`,body:confirm?`${businessCode(account.id)} ya es Cliente.`:`Motivo: ${input.reason&&input.reason.length>=3?input.reason:ADMIN_MANUAL_SALE_REASON}.`});
   }
   if(input.status==='sold_pending'){
    const sale=await createPendingSale(trx,{account,previousStatus:account.status,sellerEmail:user.email,actorEmail:user.email,today});
    saleId=sale.saleId;createdTask=sale.task;
   }
   await trx.updateTable('crmAccounts').set({status:input.status,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
   if(input.status==='not_interested'&&retakeDue)createdTask=await createAutomaticTask(trx,{accountId:String(account.id),title:'Retomar',kind:'retake',dueDate:retakeDue,assigneeEmail:owner,actorEmail:user.email});
   return {status:input.status,createdTask,saleId} satisfies OutputType;
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
