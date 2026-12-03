import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {localDay} from '../helpers/workDates';
import {listMyBusinesses,type MyBusinessScope} from '../helpers/myBusinesses';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {schema} from './my_businesses_GET.schema';

/** GET /_api/my_businesses. Auth: session. A seller always gets her own businesses (D10, HU-09); an admin may pick a responsible, «none» or «all» (default). */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(queryParams(request));
  const scope:MyBusinessScope=user.role!=='admin'?{kind:'own',email:user.email}:input.responsible==='none'?{kind:'none'}:input.responsible&&input.responsible!=='all'?{kind:'responsible',email:input.responsible}:{kind:'all'};
  return jsonResponse(await listMyBusinesses(db,{scope,viewer:user,chip:input.chip,q:input.q,city:input.city,rubro:input.rubro,sort:input.sort,page:input.page,today:localDay()}));
 }catch(error){return errorJson(error);}
}
