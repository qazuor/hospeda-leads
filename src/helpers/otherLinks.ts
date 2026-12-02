/** «Otros links» rows of a stored `verification_urls` value (spaces or lines separate them, the existing import format). */
export const splitOtherLinks=(value:string|null|undefined):string[]=>(value??'').split(/\s+/).filter(Boolean);
/** Stored value of «Otros links»: one URL per line, null when empty. */
export const joinOtherLinks=(links:readonly string[]):string|null=>links.map(link=>link.trim()).filter(Boolean).join('\n')||null;
/** Whether a link is a complete HTTP(S) address with a domain. */
export const isWebLink=(value:string):boolean=>{if(!/^https?:\/\//i.test(value))return false;try{return new URL(value).hostname.includes('.');}catch{return false;}};
/** Rows of «Otros links» the user typed or changed (B-3): stored values left as they were are not re-validated. */
export const editedOtherLinks=({links,original}:{links:readonly string[];original:readonly string[]}):string[]=>links.map(link=>link.trim()).filter(link=>link&&!original.includes(link));
