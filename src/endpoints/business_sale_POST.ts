import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from '../helpers/workAudit';
import {decideSale} from '../helpers/businessWorkflow';
import {assertAdmin,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema} from './business_sale_POST.schema';

/** POST /_api/business/sale. Admin only: confirm (→ Cliente) or reject with a reason (→ previous status). A decided sale is a 409. */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:'Solo un administrador puede confirmar o rechazar ventas.'});
  const input=schema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   return decideSale(trx,{saleId:input.saleId,action:input.action,reason:input.action==='reject'?input.reason:undefined,retakeOn:input.action==='reject'?input.retakeOn:undefined,actor:user});
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
