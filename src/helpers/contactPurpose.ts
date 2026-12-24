/** Why an outgoing contact happens (the server requires it on every prepared message). */
/** Purposes a new message can carry. `verification` was retired on 2026-12-19; old rows keep it and `contactPurposeLabel` still names it. */
export type ContactPurpose='first_contact'|'resume'|'relationship'|'care'|'operations'|'other';
const options:readonly (readonly [ContactPurpose|'verification',string])[]=[['verification','Verificar el negocio'],['first_contact','Presentación / primer contacto'],['resume','Retomar conversación'],['relationship','Relación y novedades'],['care','Acompañamiento / atención al cliente'],['operations','Coordinación operativa'],['other','Otro']];

/** Purposes offered for a new message: every one but the retired `verification`, whatever the business status (2026-12-19). */
export function contactPurposeOptions(_businessStatus?:string|null):{value:ContactPurpose;label:string}[]{return options.flatMap(([value,label])=>value==='verification'?[]:[{value,label}]);}
/** Label of a purpose, including the retired `verification` that old messages keep. */
export function contactPurposeLabel(purpose:string):string|null{return options.find(([value])=>value===purpose)?.[1]??null;}
/**
 * First purpose offered for an outgoing contact (spec 111 §Integraciones): Nuevo starts with a first contact, Contactado,
 * En conversación, Interesado and No le interesa resume the conversation, Aceptó, En prueba and Cliente keep the relationship. Unknown: first contact.
 */
export function defaultContactPurpose(businessStatus:string|null|undefined):ContactPurpose{
 if(businessStatus==='contacted'||businessStatus==='in_conversation'||businessStatus==='interested'||businessStatus==='not_interested')return 'resume';
 if(businessStatus==='sold_pending'||businessStatus==='trial'||businessStatus==='client')return 'relationship';
 return 'first_contact';
}
/** Why the chosen purpose cannot be used yet; empty when it can. */
export function contactPurposeBlockReason({purpose,otherPurpose,isClient,confirmedClient}:{purpose:ContactPurpose;otherPurpose:string;isClient:boolean;confirmedClient:boolean}):string{
 if(purpose==='other'&&!otherPurpose.trim())return 'Escribí la aclaración del propósito.';
 if(purpose==='care'&&!isClient&&!confirmedClient)return 'Confirmá que el negocio se marcará como Cliente cuando registres el contacto como realizado.';
 return '';
}
/** Purposes a template of the business composer may carry for this status (server rule: «care» only for clients, «Otro» needs a typed aclaración). */
export function composerTemplatePurposes(businessStatus:string|null|undefined):ContactPurpose[]{return contactPurposeOptions(businessStatus).map(o=>o.value).filter(value=>value!=='other'&&(value!=='care'||businessStatus==='client'));}
