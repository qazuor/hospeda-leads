/** Why an outgoing contact happens (the server requires it on every prepared message). */
export type ContactPurpose='verification'|'first_contact'|'resume'|'relationship'|'care'|'operations'|'other';
const options:readonly (readonly [ContactPurpose,string])[]=[['verification','Verificar el negocio'],['first_contact','Presentación / primer contacto'],['resume','Retomar conversación'],['relationship','Relación y novedades'],['care','Acompañamiento / atención al cliente'],['operations','Coordinación operativa'],['other','Otro']];

/** Purposes a business can use: a new one is only verified, any other never is. */
export function contactPurposeOptions(businessStatus:string|null|undefined):{value:ContactPurpose;label:string}[]{return options.filter(([value])=>businessStatus==='new'?value==='verification':value!=='verification').map(([value,label])=>({value,label}));}
/**
 * First purpose offered for an outgoing contact (spec 111 §Integraciones): Nuevo only verifies (the server's purpose rule), Contactado,
 * Interesado and No le interesa resume the conversation, Vendido · por confirmar, En prueba and Cliente keep the relationship. Unknown: first contact.
 */
export function defaultContactPurpose(businessStatus:string|null|undefined):ContactPurpose{
 if(businessStatus==='new')return 'verification';
 if(businessStatus==='contacted'||businessStatus==='interested'||businessStatus==='not_interested')return 'resume';
 if(businessStatus==='sold_pending'||businessStatus==='trial'||businessStatus==='client')return 'relationship';
 return 'first_contact';
}
/** Why the chosen purpose cannot be used yet; empty when it can. */
export function contactPurposeBlockReason({purpose,otherPurpose,isClient,confirmedClient}:{purpose:ContactPurpose;otherPurpose:string;isClient:boolean;confirmedClient:boolean}):string{
 if(purpose==='other'&&!otherPurpose.trim())return 'Escribí la aclaración del propósito.';
 if(purpose==='care'&&!isClient&&!confirmedClient)return 'Confirmá que el negocio se marcará como Cliente cuando registres el contacto como realizado.';
 return '';
}
/** Purposes a template of the business composer may carry for this status (server rule: Nuevo only verifies, «care» only for clients, «Otro» needs a typed aclaración). */
export function composerTemplatePurposes(businessStatus:string|null|undefined):ContactPurpose[]{return contactPurposeOptions(businessStatus).map(o=>o.value).filter(value=>value!=='other'&&(value!=='care'||businessStatus==='client'));}
