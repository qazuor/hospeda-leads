import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {queryParams,errorJson} from '../helpers/workflowHttp';
import {messageMediaCopyUrlFor} from '../helpers/messageMediaView';
import {messageMediaViewQuery} from './messageMediaView.schema';

/** GET /_api/message_media/view?id= (spec 114 §7.4). Auth: session. Permission: read access to the message's business. 302 to a signed 5-minute R2 URL; never the object key. */
export async function handle(request:Request):Promise<Response>{
 try{
  const {user}=await getServerUserSession(request);
  const query=messageMediaViewQuery.parse(queryParams(request));
  const location=await messageMediaCopyUrlFor(db,{id:query.id,user});
  return new Response(null,{status:302,headers:{Location:location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }catch(error){return errorJson(error);}
}
