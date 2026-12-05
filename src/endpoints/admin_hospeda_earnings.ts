import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {assertAdmin,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {adminEarningsSummary} from '../helpers/earningsRead';
import {recalculateAllEarnings} from '../helpers/earningsLedger';
import {lockHospedaProcessor} from '../helpers/hospedaProcessor';
import {setWorkActor} from '../helpers/workAudit';
import {adminEarningsQuery,type RecalculateOutput} from './admin_hospeda_earnings.schema';

/** GET /_api/admin/hospeda/earnings?month= (spec 113). Admin only (403). Earnings of the month per seller, with the drill-down rows. */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:'Solo un administrador puede ver las ganancias de todos los vendedores.'});
  const input=adminEarningsQuery.parse(queryParams(request));
  return jsonResponse(await adminEarningsSummary(db,{...(input.month?{month:input.month}:{})}));
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/admin/hospeda/earnings/recalculate (spec 113). Admin only (403). «Recalcular ganancias»: reconciles every confirmed link and
 * every batch under the processor lock, inserting only the difference (idempotent). Fixes the ledger after a start date change or an
 * expired reimputation grace window.
 */
export async function recalculatePOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:'Solo un administrador puede recalcular las ganancias.'});
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   await lockHospedaProcessor(trx);
   return recalculateAllEarnings(trx);
  });
  return jsonResponse(result satisfies RecalculateOutput);
 }catch(error){return errorJson(error);}
}
