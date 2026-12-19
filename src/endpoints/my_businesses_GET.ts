import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {localDay} from '../helpers/workDates';
import {listMyBusinesses,type MyBusinessScope} from '../helpers/myBusinesses';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {schema} from './my_businesses_GET.schema';

/**
 * GET /_api/my_businesses. Auth: session. Without `responsible` a seller gets her own businesses (D10, HU-09); since the owner decision of
 * 2026-12-19 she may also pick «all», «none» (no responsible) or any responsible, like an admin (whose default stays «all»). The rows of
 * other people's businesses come with `canModify:false` and without «Te respondió» (the unread rule only counts her own).
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(queryParams(request));
  const fallback:MyBusinessScope=user.role==='admin'?{kind:'all'}:{kind:'own',email:user.email};
  const scope:MyBusinessScope=input.responsible==='none'?{kind:'none'}:input.responsible==='all'?{kind:'all'}:input.responsible?(input.responsible===user.email?{kind:'own',email:user.email}:{kind:'responsible',email:input.responsible}):fallback;
  return jsonResponse(await listMyBusinesses(db,{scope,viewer:user,chip:input.chip,q:input.q,city:input.city,rubro:input.rubro,sort:input.sort,page:input.page,today:localDay()}));
 }catch(error){return errorJson(error);}
}
