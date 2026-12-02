import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import type {Notice,NoticeKind} from '../helpers/notices';
import {noticeKinds} from '../helpers/workflowCatalogs';

const id=z.string().regex(/^[1-9]\d*$/);
const noticeKind=z.enum(noticeKinds);

/** POST /_api/notices (spec 111 §API): mark read, mark all read, or save the Configuración switches. */
export const mutationSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('read'),ids:z.array(id).min(1).max(100)}).strict(),
 z.object({action:z.literal('read_all')}).strict(),
 z.object({action:z.literal('preferences'),preferences:z.record(noticeKind,z.boolean())}).strict(),
]);
/** Validated mutation. */
export type MutationInput=z.infer<typeof mutationSchema>;
/** GET response: unread notices (newest first) and the effective switches. */
export type OutputType={notices:Notice[];preferences:Record<NoticeKind,boolean>};
/** POST response. */
export type MutationOutput={updated:number;preferences?:Record<NoticeKind,boolean>};

/** Loads the unread notices (creates today's daily notices when they apply). */
export const getNotices=(init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/notices',init,{fallback:'No se pudieron cargar los avisos.'});
/** Marks notices as read or saves preferences. */
export const saveNotices=(body:MutationInput):Promise<MutationOutput>=>postJson<MutationOutput>('/_api/notices',mutationSchema.parse(body),{fallback:'No se pudo guardar.'});
