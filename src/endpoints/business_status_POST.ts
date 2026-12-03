import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {CrmForbidden,assertAccountWritable,lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {localDay} from '../helpers/workDates';
import {SELLER_STATUS_LOCKED,canSetStatusManually,isSalePreviousStatus,type SalePreviousStatus} from '../helpers/businessStatus';
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import {PAST_DATE_MESSAGE,dueDateForChoice} from '../helpers/communicationOutcome';
import {createAutomaticTask,createPendingSale,decideSale,saleOwnerFor,setStateChangeOrigin,taskOwnerFor,cancelTasksOfKinds,businessCode,SALE_REVIEW_TASK_KINDS,SALE_CONFIRMED_TASK_RESULT,type CreatedTask} from '../helpers/businessWorkflow';
import {createNotice} from '../helpers/notices';
import {STATUS_CHANGED_MESSAGE,WorkflowError,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema,type OutputType} from './business_status_POST.schema';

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
   if(account.status!=='sold_pending'&&input.status==='not_interested'&&!input.retake)throw new WorkflowError('Elegí si lo retomamos más adelante.',400);
   if(account.status!=='sold_pending'&&input.retakeOn)throw new WorkflowError('«¿Cuándo retomar?» solo corresponde al rechazar una venta.',400);
   if(input.sale){// Owner decision N7: the admin records a sale that is born confirmed (counts in Ganancias like a confirmed one).
    if(user.role!=='admin')throw new CrmForbidden('Solo un admin puede registrar una venta.');
    if(!isSalePreviousStatus(account.status))throw new WorkflowError(account.status==='sold_pending'?'Este negocio ya tiene una venta por confirmar: confirmala desde «Para revisar».':'Este negocio ya tiene una venta o es cliente.',400,'SALE_NOT_ALLOWED');
    // An active seller, or the business's own responsible (a handed-over business sells for its admin, owner decision 2026-12-02).
    const seller=await trx.selectFrom('users').select(['email']).where('email','=',input.sale.sellerEmail).where(eb=>eb.or([eb('role','=','user'),eb('email','=',account.assignedUserEmail??'')])).where('deactivatedAt','is',null).where(acceptedInvitation('users')).executeTakeFirst();
    if(!seller)throw new WorkflowError('Elegí una vendedora activa.',400,'SELLER_NOT_FOUND');
   }
   if(account.status==='sold_pending'){// Only an admin reaches here (canSetStatusManually). M-B: the same decision as «Para revisar».
    const pending=await trx.selectFrom('crmAccountSales').select('id').where('accountId','=',String(account.id)).where('status','=','pending').executeTakeFirst();
    if(pending){
     const decided=input.status==='client'
      ?await decideSale(trx,{saleId:String(pending.id),action:'confirm',actor:user,today})
      :await decideSale(trx,{saleId:String(pending.id),action:'reject',reason:input.reason,retakeOn:input.retakeOn,status:input.status,actor:user,today});
     return {status:decided.status,createdTask:decided.retakeTask??null,saleId:String(pending.id)} satisfies OutputType;
    }
   }
   await setStateChangeOrigin(trx,{origin:'manual',cause:input.reason||(input.status==='client'?input.sale?'El admin lo marcó como Cliente y registró la venta':'El admin lo marcó como Cliente sin registrar venta':null)});
   const owner=taskOwnerFor({account,actorEmail:user.email});
   let createdTask:CreatedTask|null=null,saleId:string|null=null;
   // M-A: becoming Cliente always cancels the contact tasks, as a confirmed sale does.
   if(input.status==='client')await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:SALE_REVIEW_TASK_KINDS,result:SALE_CONFIRMED_TASK_RESULT});
   if(input.status==='sold_pending'){
    const sale=await createPendingSale(trx,{account,previousStatus:account.status,sellerEmail:await saleOwnerFor(trx,{account,actorEmail:user.email}),actorEmail:user.email,today});
    saleId=sale.saleId;createdTask=sale.task;
   }
   if(input.sale){
    const sale=await trx.insertInto('crmAccountSales').values({accountId:String(account.id),sellerEmail:input.sale.sellerEmail,previousStatus:account.status as SalePreviousStatus,status:'confirmed',decidedByEmail:user.email,decidedAt:sql`now()`}).returning('id').executeTakeFirstOrThrow();
    saleId=String(sale.id);
    await createNotice(trx,{userEmail:input.sale.sellerEmail,kind:'sale_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:`El admin registró tu venta de ${account.nombre}`,body:`${businessCode(account.id)} ya es Cliente.`});
   }
   await trx.updateTable('crmAccounts').set({status:input.status,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
   if(input.status==='not_interested'&&retakeDue)createdTask=await createAutomaticTask(trx,{accountId:String(account.id),title:'Retomar',kind:'retake',dueDate:retakeDue,assigneeEmail:owner,actorEmail:user.email});
   return {status:input.status,createdTask,saleId} satisfies OutputType;
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
