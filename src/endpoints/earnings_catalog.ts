import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import {readEarningsCatalog} from '../helpers/hospedaCatalog';

/**
 * GET /_api/earnings/catalog (spec 113 P7). Any signed-in user. The verticals the CRM sells with their plans (rank order), monthly price
 * and complements, `fetchedAt` and `source` (`hospeda`, or `fallback` = reference prices when no valid catalog was ever stored).
 */
export async function handle(request:Request):Promise<Response> {
 try{
  await getServerUserSession(request);
  return jsonResponse(await readEarningsCatalog(db));
 }catch(error){return errorJson(error);}
}
