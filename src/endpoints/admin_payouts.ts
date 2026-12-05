import {z} from 'zod';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from '../helpers/workAudit';
import {WorkflowError,assertAdmin,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {adminPayoutsSummary,recordPayout,voidPayout} from '../helpers/sellerPayouts';
import {payoutInput,voidPayoutInput} from './admin_payouts.schema';

const ADMIN_ONLY='Solo un administrador puede ver y anotar los pagos a vendedores.';
/** Payout id of `/_api/admin/payouts/:id/void` (404 when it is not a number). Read after the session check. */
function payoutIdOf(request:Request):string {
 const match=/\/_api\/admin\/payouts\/(\d{1,18})\/void\/?$/.exec(new URL(request.url).pathname);
 if(!match)throw new WorkflowError('No encontramos ese pago.',404);
 return match[1]!;
}

/** GET /_api/admin/payouts (spec 113 §Liquidación). Admin only (403). Every seller's ledger by month, payouts and balance. */
export async function listGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  z.object({}).strict().parse(queryParams(request));
  return jsonResponse(await adminPayoutsSummary(db));
 }catch(error){return errorJson(error);}
}

/** POST /_api/admin/payouts. Admin only. Records a payout to an active seller (never an admin) and notifies her. */
export async function createPOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const input=payoutInput.parse(await parseBody(request));
  const payout=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   return recordPayout(trx,{input,actor:user});
  });
  return jsonResponse({payout},201);
 }catch(error){return errorJson(error);}
}

/** POST /_api/admin/payouts/:id/void. Admin only. Voids a payout with a reason (409 when it was already voided); the row stays. */
export async function voidPOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const id=payoutIdOf(request);
  const input=voidPayoutInput.parse(await parseBody(request));
  const payout=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   return voidPayout(trx,{id,reason:input.reason,actor:user});
  });
  return jsonResponse({payout});
 }catch(error){return errorJson(error);}
}
