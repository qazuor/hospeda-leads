import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {registerCommunication} from '../helpers/registerCommunication';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema} from './business_communication_POST.schema';

/** POST /_api/business/communication. Auth: session. Permission: owner or admin (`canModifyBusiness`), checked in the service. */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(await parseBody(request));
  return jsonResponse(await registerCommunication(db,{actor:user,input}));
 }catch(error){return errorJson(error);}
}
