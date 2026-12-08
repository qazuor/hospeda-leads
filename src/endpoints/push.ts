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
 * only the last user who turned it on, and logging out deletes it through the session cascade (D10). The failure count starts over only
 * when the keys or the session change: the app calls this on every load, and an endpoint that keeps failing must still reach the limit.
 */
export async function subscribe(request:Request):Promise<Response> {
 try{
  const {user,session}=await getServerUserSession(request);
  const input=subscribeSchema.parse(await parseBody(request));
  // A browser holds one subscription per service worker: any other endpoint of this session is stale and goes away (also caps rows per session).
  await sql`WITH stale AS (DELETE FROM crm_push_subscriptions WHERE session_id=${session.id} AND endpoint<>${input.endpoint})
   INSERT INTO crm_push_subscriptions(user_email,session_id,endpoint,p256dh,auth,user_agent) VALUES(${user.email},${session.id},${input.endpoint},${input.keys.p256dh},${input.keys.auth},${input.userAgent??''})
   ON CONFLICT(endpoint) DO UPDATE SET user_email=EXCLUDED.user_email,session_id=EXCLUDED.session_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,user_agent=EXCLUDED.user_agent,
   failure_count=CASE WHEN crm_push_subscriptions.p256dh IS DISTINCT FROM EXCLUDED.p256dh OR crm_push_subscriptions.auth IS DISTINCT FROM EXCLUDED.auth
    OR crm_push_subscriptions.session_id IS DISTINCT FROM EXCLUDED.session_id THEN 0 ELSE crm_push_subscriptions.failure_count END`.execute(db);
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
