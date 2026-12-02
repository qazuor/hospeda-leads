import {normalizeField} from './dataNormalization';

/**
 * Digits for a `wa.me` link, or null when the phone cannot be dialled. WhatsApp only runs on mobiles, and an Argentine mobile is dialled
 * from abroad as 54 9 + area + number: a national number typed locally («3447 600700», «03447 600700», «+54 3447 600700») gets the 9
 * that `normalizeField` deliberately does not infer for storage (spec 111 smoke M4). Other countries pass through unchanged.
 * `mobile:false` (B-2) is for the business landline used as a fallback: its digits as stored, never a 9 added.
 */
export function whatsappNumber({phone,mobile=true}:{phone:string|null|undefined;mobile?:boolean}):string|null{
 const normalized=normalizeField('telefono',phone);
 const digits=normalized.normalized?.replace(/\D/g,'')??'';
 if(normalized.validity!=='valid'||digits.length<10||digits.length>15)return null;
 return mobile&&/^54\d{10}$/.test(digits)?'549'+digits.slice(2):digits;
}

/**
 * B-2: the recipient is the business landline used as the WhatsApp fallback (no person, no business WhatsApp, same number as `telefono`).
 * Then it is dialled as stored, without the mobile 9.
 */
export function isLandlineRecipient({recipient,contactId,account}:{recipient:string|null|undefined;contactId:string|number|null|undefined;account:{whatsapp:string|null;telefono:string|null}}):boolean {
 if(contactId!=null||String(account.whatsapp??'').trim())return false;
 const digits=(value:string|null|undefined)=>String(value??'').replace(/\D/g,'');
 return !!digits(account.telefono)&&digits(account.telefono)===digits(recipient);
}
