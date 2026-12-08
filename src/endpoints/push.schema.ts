import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import {isPushServiceEndpoint} from '../helpers/pushEndpoint';

const base64url=(max:number)=>z.string().min(16).max(max).regex(/^[A-Za-z0-9_-]+={0,2}$/);
/** Only https endpoints of known push services: the server POSTs to them (SSRF guard, see `pushEndpoint.ts`). */
const endpoint=z.string().trim().max(2000).url().refine(value=>isPushServiceEndpoint({endpoint:value}),{message:'El navegador devolvió un servicio de notificaciones desconocido.'});

/** POST /_api/push/subscribe (spec 115 §5.7): the browser's `PushSubscription.toJSON()` plus an optional user agent. */
export const subscribeSchema=z.object({
 endpoint,
 keys:z.object({p256dh:base64url(200),auth:base64url(64)}).strict(),
 userAgent:z.string().max(300).optional(),
}).strict();
/** POST /_api/push/unsubscribe. */
export const unsubscribeSchema=z.object({endpoint}).strict();
/** Validated subscription. */
export type SubscribeInput=z.infer<typeof subscribeSchema>;
/** Validated unsubscription. */
export type UnsubscribeInput=z.infer<typeof unsubscribeSchema>;
/** GET /_api/push/config: whether this server sends notifications, and the VAPID public key to subscribe with. */
export type PushConfigOutput={enabled:boolean;publicKey:string|null};
/** POST responses. */
export type PushMutationOutput={ok:true};

/** Loads the push configuration of the server. */
export const getPushConfig=(init:RequestInit={}):Promise<PushConfigOutput>=>apiJson<PushConfigOutput>('/_api/push/config',init,{fallback:'No se pudo cargar la configuración de notificaciones.'});
/** Registers (or moves to the current user and session) this device's subscription. */
export const subscribePush=(body:SubscribeInput):Promise<PushMutationOutput>=>postJson<PushMutationOutput>('/_api/push/subscribe',subscribeSchema.parse(body),{fallback:'No se pudieron activar las notificaciones.'});
/** Removes this device's subscription when it belongs to the current user. */
export const unsubscribePush=(body:UnsubscribeInput):Promise<PushMutationOutput>=>postJson<PushMutationOutput>('/_api/push/unsubscribe',unsubscribeSchema.parse(body),{fallback:'No se pudieron desactivar las notificaciones.'});
