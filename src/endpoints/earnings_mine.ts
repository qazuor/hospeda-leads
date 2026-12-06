import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {myEarnings} from '../helpers/earningsRead';
import {mineQuery} from './earnings_mine.schema';

/**
 * GET /_api/earnings/mine?from=&to= (spec 113 «Mis ganancias»). Any signed-in user, always and only her own ledger: there is no parameter
 * to ask for someone else's (an admin sees all sellers in the admin summary).
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=mineQuery.parse(queryParams(request));
  return jsonResponse(await myEarnings(db,{sellerEmail:user.email,...(input.from?{from:input.from}:{}),...(input.to?{to:input.to}:{})}));
 }catch(error){return errorJson(error);}
}
