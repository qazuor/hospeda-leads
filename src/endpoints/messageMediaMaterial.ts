import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setMessageMediaMaterial} from '../helpers/messageMediaMaterial';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import {messageMediaMaterialInput} from './messageMediaMaterial.schema';

/** POST /_api/message_media/material (spec 114 §7.5). Auth: session. Permission: write access to the message's business (checked on the server). */
export async function handle(request:Request):Promise<Response>{
 try{
  const {user}=await getServerUserSession(request);
  return jsonResponse(await setMessageMediaMaterial(db,{input:messageMediaMaterialInput.parse(await parseBody(request)),user}));
 }catch(error){return errorJson(error);}
}
