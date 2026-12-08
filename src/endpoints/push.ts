import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {pushConfig,pushDeliveryEnabled} from '../helpers/noticePush';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import {subscribeSchema,unsubscribeSchema,type PushConfigOutput,type PushMutationOutput} from './push.schema';

/** GET /_api/push/config. Auth: session. `enabled` only where notices are actually delivered (D12) and VAPID is set. */
export async function config(request:Request):Promise<Response> {
 try{
  await getServerUserSession(request);
  const enabled=pushDeliveryEnabled();
  return jsonResponse({enabled,publicKey:enabled?pushConfig()?.publicKey??null:null} satisfies PushConfigOutput);
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/push/subscribe. Auth: session. Upsert by endpoint that moves the row to the current user and session: a shared device notifies
 * only the last user who turned it on, and logging out deletes it through the session cascade (D10). The browser still holds this
 * subscription, so its failure count starts over.
 */
export async function subscribe(request:Request):Promise<Response> {
 try{
  const {user,session}=await getServerUserSession(request);
  const input=subscribeSchema.parse(await parseBody(request));
  await sql`INSERT INTO crm_push_subscriptions(user_email,session_id,endpoint,p256dh,auth,user_agent) VALUES(${user.email},${session.id},${input.endpoint},${input.keys.p256dh},${input.keys.auth},${input.userAgent??''})
   ON CONFLICT(endpoint) DO UPDATE SET user_email=EXCLUDED.user_email,session_id=EXCLUDED.session_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,user_agent=EXCLUDED.user_agent,failure_count=0`.execute(db);
  return jsonResponse({ok:true} satisfies PushMutationOutput);
 }catch(error){return errorJson(error);}
}

/** POST /_api/push/unsubscribe. Auth: session. Deletes the subscription only when it belongs to the current user. */
export async function unsubscribe(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=unsubscribeSchema.parse(await parseBody(request));
  await db.deleteFrom('crmPushSubscriptions').where('endpoint','=',input.endpoint).where('userEmail','=',user.email).execute();
  return jsonResponse({ok:true} satisfies PushMutationOutput);
 }catch(error){return errorJson(error);}
}
