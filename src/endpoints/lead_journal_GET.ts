import {globalHistory} from '../helpers/globalHistoryServer';
import {CrmForbidden} from '../helpers/crmPermissions';
import superjson from "superjson";
import { getServerUserSession } from "../helpers/getServerUserSession";
import { schema } from "./lead_journal_GET.schema";
import {errorResponse} from '../helpers/errorResponse';

/** Team history: admins only. */
export async function handle(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    if(user.role!=="admin")throw new CrmForbidden("Solo administradores pueden ver el historial global.");
    const input=schema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return new Response(superjson.stringify(await globalHistory(input)),{headers:{"Content-Type":"application/json"}});
  }catch(error){
    return errorResponse(error,error instanceof CrmForbidden?403:400);
  }
}
