import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {assertBusinessVisible} from '../helpers/crmPermissions';
import {accountFamily,resolveAccount} from '../helpers/accountIdentity';
import {businessTimeline} from '../helpers/businessHistoryServer';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {schema} from './business_timeline_GET.schema';

/** GET /_api/business/timeline. Auth: session. Permission: `assertBusinessVisible` (the owner keeps reading her archived / No contactar business). */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(queryParams(request));
  const accountId=await resolveAccount(db,input.accountId);
  const account=await db.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirstOrThrow();
  assertBusinessVisible(user,account);
  return jsonResponse(await businessTimeline(db,{family:await accountFamily(db,accountId),filter:input.filter,cursor:input.cursor,limit:input.limit,viewer:user}));
 }catch(error){return errorJson(error);}
}
