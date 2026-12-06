import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from '../helpers/workAudit';
import {WorkflowError,assertAdmin,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {decideHospedaDecision,listHospedaDecisions} from '../helpers/hospedaDecisions';
import {decisionSchema} from './admin_hospeda_decisions.schema';

const ADMIN_ONLY='Solo un administrador puede decidir devoluciones, complementos y subas de Hospeda.';
/** Event id of `/_api/admin/hospeda/decisions/:id` (404 when it is not a uuid). */
function eventIdOf(request:Request):string {
 const match=/\/_api\/admin\/hospeda\/decisions\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(new URL(request.url).pathname);
 if(!match)throw new WorkflowError('No encontramos ese caso de Hospeda.',404);
 return match[1]!.toLowerCase();
}

/** GET /_api/admin/hospeda/decisions (spec 113 «Para decidir»). Admin only (403). Waiting items and the decided ones. */
export async function listGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  return jsonResponse(await listHospedaDecisions(db));
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/admin/hospeda/decisions/:id. Admin only. Stores (or changes) the decision on a refund («¿Descontar al vendedor?») or a
 * complement / upgrade («¿Lo provocó el vendedor?») and recalculates the seller's earnings in the same transaction.
 */
export async function decidePOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const eventId=eventIdOf(request);
  const input=decisionSchema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   return decideHospedaDecision(trx,{eventId,input,actor:user});
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
