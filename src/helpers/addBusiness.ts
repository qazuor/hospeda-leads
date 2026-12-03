import {classifyDuplicateQuery,isDncPhoneMatch,type DuplicateCandidate} from './businessDuplicateMatch';

/**
 * Spec 111 §Agregar negocio: pure rules of the screen (what the search text is, when to search, what each candidate offers and the
 * texts of the block). The server repeats the duplicate check with the final data; this only decides what the screen shows.
 */

/** What the user typed in «Nombre, teléfono o Instagram». */
export type SearchKind=ReturnType<typeof classifyDuplicateQuery>['mode'];

/** Classifies the search text with the server rule (`classifyDuplicateQuery`): phone, email, Instagram or name. */
export const searchKind=({q}:{q:string}):SearchKind=>classifyDuplicateQuery({q}).mode;

/** Searches from 3 characters, or 6 digits when it is a phone. */
export function canSearch({q}:{q:string}):boolean {
 const text=q.trim();
 return /^[\d\s()+\-./]+$/.test(text)?text.replace(/\D/g,'').length>=6:text.length>=3;
}

/** Instagram user without `@` nor the profile URL. */
export const instagramUser=(q:string):string=>q.trim().replace(/^@/,'').replace(/^https?:\/\/(www\.)?instagram\.com\//i,'').replace(/[/?#].*$/,'');

/** Step-2 prefill from the search: the name only when the text was a name; a phone goes to «WhatsApp o celular», Instagram to its own field. */
export function prefillFromSearch({q}:{q:string}):{nombre:string;whatsapp:string;instagram:string} {
 const kind=searchKind({q});
 return {nombre:kind==='name'?q.trim():'',whatsapp:kind==='phone'?q.trim():'',instagram:kind==='instagram'?instagramUser(q):''};
}

/** «ya es tuyo», «a cargo de otro vendedor», «sin responsable», «archivado». Admins read the responsible's name. */
export function relationLabel({candidate,admin}:{candidate:Pick<DuplicateCandidate,'relation'|'ownerName'>;admin:boolean}):string {
 if(admin&&candidate.ownerName&&candidate.relation!=='archived')return candidate.relation==='mine'?'ya es tuyo':`a cargo de ${candidate.ownerName}`;
 return {mine:'ya es tuyo',other:'a cargo de otro vendedor',unassigned:'sin responsable',archived:'archivado'}[candidate.relation];
}

const exactLabels={phone:'Mismo teléfono',whatsapp:'Mismo WhatsApp',instagram:'Mismo Instagram',email:'Mismo email'} as const;
/** «Mismo teléfono / WhatsApp / Instagram / email» or, for a name, its `nameSimilarityScore` as «88% parecido». */
export const matchLabel=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'score'>}):string=>candidate.reason!=='name'?exactLabels[candidate.reason]:`${candidate.score}% parecido`;

/** Action of a candidate: open it (yours, or any for an admin), ask for it (another seller's) or ask to be assigned (unassigned/archived). */
export function candidateAction({candidate,admin}:{candidate:Pick<DuplicateCandidate,'relation'|'doNotContact'|'reason'>;admin:boolean}):{kind:'open'}|{kind:'request';request:'transfer'|'assign';label:string}|{kind:'none'} {
 if(admin||candidate.relation==='mine')return {kind:'open'};
 if(isDncPhoneMatch({candidate}))return {kind:'none'};
 return candidate.relation==='other'?{kind:'request',request:'transfer',label:'Pedir que me lo pasen'}:{kind:'request',request:'assign',label:'Pedir que me lo asignen'};
}

/** Smoke N1: «Al pedirlo, un admin decide» only when some match can actually be requested (not when it is already hers or «No contactar»). */
export const showRequestHint=({candidates,admin}:{candidates:readonly Pick<DuplicateCandidate,'relation'|'doNotContact'|'reason'>[];admin:boolean}):boolean=>!admin&&candidates.some(candidate=>candidateAction({candidate,admin}).kind==='request');

/** Smoke N2: request failures that are a state, not a fault: retrying cannot help, so the row shows the state instead of «Reintentar». */
export const REQUEST_STATE_CODES:readonly string[]=['REQUEST_PENDING','ALREADY_OWNED'];

/** A candidate that may block creating: an exact match or a «casi igual» name. The server decides with the city; this is for highlighting. */
export const isStrongMatch=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'nameMatch'>}):boolean=>candidate.reason!=='name'||candidate.nameMatch;

/** Label of the create button: «Crear “Hostería del…” nuevo» (the text is cut at 18 characters). */
export function createLabel({q}:{q:string}):string {
 const text=q.trim();
 if(searchKind({q:text})==='phone')return 'Crear negocio nuevo';// Smoke cosmetic: a phone is not a name.
 return `Crear “${text.length>18?text.slice(0,17).trimEnd()+'…':text}” nuevo`;
}

/** Form values a «Crear igual» is tied to. */
type ConfirmedValues={telefono:string;whatsapp:string;instagram:string;nombre:string;ciudad:string};
/** Review of 334c7880: the contact data a step-1 «Crear igual» confirmed; changing the phone, WhatsApp or Instagram on the form drops it. */
export const confirmedContact=(d:Pick<ConfirmedValues,'telefono'|'whatsapp'|'instagram'>):string=>JSON.stringify([d.telefono.trim(),d.whatsapp.trim(),d.instagram.trim()]);
/** The sent form values a 409 «Crear igual» covers (contact data, name and city); changing any of them drops the confirmation. */
export const confirmedDraft=(d:ConfirmedValues):string=>JSON.stringify([d.telefono.trim(),d.whatsapp.trim(),d.instagram.trim(),d.nombre.trim(),d.ciudad.trim()]);
