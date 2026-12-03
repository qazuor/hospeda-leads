import {z} from 'zod';

/** Session key of the place to come back to in «Mis negocios» (smoke 3 M3). */
export const LIST_RETURN_KEY='hospeda-list-return-v1';
/** Router state the record's «volver» links send, so the list knows it should restore its scroll. */
export const LIST_RETURN_STATE={listReturn:true} as const;

const listReturnSchema=z.object({search:z.string().max(4000).regex(/^(\?.*)?$/),scrollY:z.number().min(0)});
/** Where «Mis negocios» was left: the basic list's URL query (its filters) and the window scroll. */
export type ListReturn=z.infer<typeof listReturnSchema>;

/** Remembers where the list was left. Storage failures are ignored: returning to the top is the fallback. */
export function saveListReturn({search,scrollY}:ListReturn):void{
 try{window.sessionStorage.setItem(LIST_RETURN_KEY,JSON.stringify({search,scrollY:Math.max(0,Math.round(scrollY))}));}catch{/* storage unavailable */}
}

/** The remembered place, or null when there is none or it cannot be read. */
export function readListReturn():ListReturn|null{
 try{const raw=window.sessionStorage.getItem(LIST_RETURN_KEY);if(!raw)return null;const parsed=listReturnSchema.safeParse(JSON.parse(raw));return parsed.success?parsed.data:null;}catch{return null;}
}

/** Target of the «volver a Mis negocios» links: `/accounts` with the remembered filters of the basic list. */
export function listReturnPath():string{
 return '/accounts'+(readListReturn()?.search??'');
}

/** True when the router state says the user came back through a «volver» link. */
export function isListReturnState(state:unknown):boolean{
 return !!state&&typeof state==='object'&&(state as {listReturn?:unknown}).listReturn===true;
}
