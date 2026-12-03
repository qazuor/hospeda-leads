import {z} from 'zod';
import {postJson} from '../helpers/apiClient';

const id=z.string().regex(/^[1-9]\d*$/);

/** POST /_api/business/notes (spec 111 §API): add a note (`action` may be omitted) or delete one (author or admin). */
export const schema=z.preprocess(value=>value&&typeof value==='object'&&!Array.isArray(value)&&!('action' in value)?{...value,action:'create'}:value,z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),accountId:id,body:z.string().trim().min(1).max(4000),requestKey:z.string().uuid()}).strict(),
 z.object({action:z.literal('delete'),noteId:id}).strict(),
]));
/** Input as the screen sends it. */
export type InputType=z.input<typeof schema>;
/** Response: the created note, or the deleted one. */
export type OutputType={id:string;createdAt:Date}|{id:string;deleted:true};

/** Adds or deletes a business note. */
export const saveBusinessNote=(body:InputType):Promise<OutputType>=>postJson<OutputType>('/_api/business/notes',schema.parse(body),{fallback:'No se pudo guardar la nota.'});
