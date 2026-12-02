import {ZodError} from 'zod';
import {crmError} from './crmErrors';

/**
 * Client only: a `ZodError` thrown by a client-side `schema.parse` (endpoint fetch functions) reaches dialogs through `error.message`,
 * which zod builds as the raw JSON of its issues. This replaces that message with the friendly Spanish text of `crmError`, so no screen
 * ever shows Zod JSON. Idempotent. The server keeps zod's own message (its responses already go through `crmError`).
 */
export function installFriendlyZodMessages():void{
 Object.defineProperty(ZodError.prototype,'message',{configurable:true,get(this:ZodError){return crmError(this);}});
}
