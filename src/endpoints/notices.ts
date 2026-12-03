import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {localDay} from '../helpers/workDates';
import {effectiveNoticePreferences,ensureDailyNotices,listUnreadNotices,loadNoticePreferences} from '../helpers/notices';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import {mutationSchema,type MutationOutput,type OutputType} from './notices.schema';

/** GET /_api/notices. Auth: session. Only the caller's notices. */
export async function get(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  await ensureDailyNotices(db,{userEmail:user.email,today:localDay()});
  const [notices,preferences]=await Promise.all([listUnreadNotices(db,{userEmail:user.email}),loadNoticePreferences(db,{userEmail:user.email})]);
  return jsonResponse({notices,preferences:effectiveNoticePreferences({preferences})} satisfies OutputType);
 }catch(error){return errorJson(error);}
}

/** POST /_api/notices. Auth: session. `read` / `read_all` only touch the caller's notices; `preferences` merges into `users.notice_preferences`. */
export async function post(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=mutationSchema.parse(await parseBody(request));
  if(input.action==='preferences'){
   const row=await db.updateTable('users').set({noticePreferences:sql`notice_preferences || ${JSON.stringify(input.preferences)}::text::jsonb`}).where('email','=',user.email).returning('noticePreferences').executeTakeFirstOrThrow();
   const preferences=await loadNoticePreferences(db,{userEmail:user.email});
   return jsonResponse({updated:row?1:0,preferences:effectiveNoticePreferences({preferences})} satisfies MutationOutput);
  }
  let query=db.updateTable('crmNotices').set({readAt:sql`now()`}).where('userEmail','=',user.email).where('readAt','is',null);
  if(input.action==='read')query=query.where('id','in',input.ids);
  const result=await query.executeTakeFirst();
  return jsonResponse({updated:Number(result.numUpdatedRows)} satisfies MutationOutput);
 }catch(error){return errorJson(error);}
}
