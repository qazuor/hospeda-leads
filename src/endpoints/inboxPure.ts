import {z} from 'zod';
export const cursorShape=z.object({at:z.string().datetime(),id:z.string().min(1),kind:z.enum(['in','out','business'])}).refine(value=>value.kind==='business'?/^[1-9]\d*$/.test(value.id):/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id));
const encode=(value:string)=>btoa(unescape(encodeURIComponent(value))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const decode=(value:string)=>decodeURIComponent(escape(atob(value.replace(/-/g,'+').replace(/_/g,'/'))));
export function encodeInboxCursor(value:z.infer<typeof cursorShape>):string{return encode(JSON.stringify(cursorShape.parse(value)));}
export function decodeInboxCursor(value:string|undefined){if(!value)return undefined;try{return cursorShape.parse(JSON.parse(decode(value)));}catch{throw new Error('Cursor inválido.');}}
