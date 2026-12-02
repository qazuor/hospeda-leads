import type {DuplicateCandidate} from './businessDuplicates';

/**
 * Spec 111 §Agregar negocio: pure rules of the screen (what the search text is, when to search, what each candidate offers and the
 * texts of the block). The server repeats the duplicate check with the final data; this only decides what the screen shows.
 */

/** What the user typed in «Nombre, teléfono o Instagram». */
export type SearchKind='name'|'phone'|'instagram';

/** Classifies the search text like the server: ≥ 6 digits is a phone, `@…`, an instagram.com link or `user.name` is Instagram. */
export function searchKind({q}:{q:string}):SearchKind {
 const text=q.trim();
 if(text.replace(/\D/g,'').length>=6&&/^[\d\s()+\-./]+$/.test(text))return 'phone';
 if(text.startsWith('@')||/instagram\.com\//i.test(text)||(/^[a-z0-9._]{3,30}$/i.test(text)&&/[._]/.test(text)))return 'instagram';
 return 'name';
}

/** Searches from 3 characters, or 6 digits when it is a phone. */
export function canSearch({q}:{q:string}):boolean {
 const text=q.trim();
 return /^[\d\s()+\-./]+$/.test(text)?text.replace(/\D/g,'').length>=6:text.length>=3;
}

/** Instagram user without `@` nor the profile URL. */
export const instagramUser=(q:string):string=>q.trim().replace(/^@/,'').replace(/^https?:\/\/(www\.)?instagram\.com\//i,'').replace(/[/?#].*$/,'');

/** Step-2 prefill from the search: the name only when the text was a name; phone or Instagram in their own field. */
export function prefillFromSearch({q}:{q:string}):{nombre:string;telefono:string;instagram:string} {
 const kind=searchKind({q});
 return {nombre:kind==='name'?q.trim():'',telefono:kind==='phone'?q.trim():'',instagram:kind==='instagram'?instagramUser(q):''};
}

/** «ya es tuyo», «a cargo de otro vendedor», «sin responsable», «archivado». Admins read the responsible's name. */
export function relationLabel({candidate,admin}:{candidate:Pick<DuplicateCandidate,'relation'|'ownerName'>;admin:boolean}):string {
 if(admin&&candidate.ownerName&&candidate.relation!=='archived')return candidate.relation==='mine'?'ya es tuyo':`a cargo de ${candidate.ownerName}`;
 return {mine:'ya es tuyo',other:'a cargo de otro vendedor',unassigned:'sin responsable',archived:'archivado'}[candidate.relation];
}

/** «92% parecido», «Mismo teléfono», «Mismo Instagram». */
export const matchLabel=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'score'>}):string=>candidate.reason==='phone'?'Mismo teléfono':candidate.reason==='instagram'?'Mismo Instagram':`${candidate.score}% parecido`;

/** Action of a candidate: open it (yours, or any for an admin), ask for it (another seller's) or ask to be assigned (unassigned/archived). */
export function candidateAction({candidate,admin}:{candidate:Pick<DuplicateCandidate,'relation'|'doNotContact'|'reason'>;admin:boolean}):{kind:'open'}|{kind:'request';request:'transfer'|'assign';label:string}|{kind:'none'} {
 if(admin||candidate.relation==='mine')return {kind:'open'};
 if(candidate.doNotContact&&candidate.reason==='phone')return {kind:'none'};
 return candidate.relation==='other'?{kind:'request',request:'transfer',label:'Pedir que me lo pasen'}:{kind:'request',request:'assign',label:'Pedir que me lo asignen'};
}

/** A candidate that blocks creating: same phone or Instagram, or ≥ 85 %. The server decides with the city; this is for highlighting. */
export const isStrongMatch=({candidate}:{candidate:Pick<DuplicateCandidate,'reason'|'score'>}):boolean=>candidate.reason!=='name'||candidate.score>=85;

/** Label of the create button: «Crear “Hostería del…” nuevo» (the text is cut at 18 characters). */
export function createLabel({q}:{q:string}):string {
 const text=q.trim();
 return `Crear “${text.length>18?text.slice(0,17).trimEnd()+'…':text}” nuevo`;
}
