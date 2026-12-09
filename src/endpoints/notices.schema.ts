import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import type {EffectiveNoticeChannels,Notice,NoticeKind} from '../helpers/notices';
import {noticeKinds} from '../helpers/workflowCatalogs';

/** Email switch keys (spec 115): the non-daily kinds plus the 08:00 summary. Mirrors `EMAIL_NOTICE_KEYS` without the server import. */
const emailKeys:readonly string[]=[...noticeKinds.filter(kind=>kind!=='tasks_today'&&kind!=='task_overdue'),'daily_summary'];

const id=z.string().regex(/^[1-9]\d*$/);
const noticeKind=z.enum(noticeKinds);

/**
 * POST /_api/notices (spec 111 §API): mark read, mark all read, or save the Configuración switches. `channel_preferences` (spec 115)
 * saves the «Notificación» (`push`: the 10 kinds) or «Mail» (`email`: the non-daily kinds and `daily_summary`) column.
 */
export const mutationSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('read'),ids:z.array(id).min(1).max(100)}).strict(),
 z.object({action:z.literal('read_all')}).strict(),
 z.object({action:z.literal('preferences'),preferences:z.record(noticeKind,z.boolean())}).strict(),
 z.object({action:z.literal('channel_preferences'),channel:z.enum(['push','email']),preferences:z.record(z.string(),z.boolean())}).strict(),
]).superRefine((value,ctx)=>{
 if(value.action!=='channel_preferences')return;
 const allowed:readonly string[]=value.channel==='push'?noticeKinds:emailKeys;
 for(const key of Object.keys(value.preferences))if(!allowed.includes(key))ctx.addIssue({code:'custom',path:['preferences',key],message:'Tipo de aviso desconocido para este canal.'});
});
/** Validated mutation. */
export type MutationInput=z.infer<typeof mutationSchema>;
/** GET response: unread notices (newest first), the effective in-CRM switches and the delivery switches per channel. */
export type OutputType={notices:Notice[];preferences:Record<NoticeKind,boolean>;channels:EffectiveNoticeChannels};
/** POST response. */
export type MutationOutput={updated:number;preferences?:Record<NoticeKind,boolean>;channels?:EffectiveNoticeChannels};

/** Loads the unread notices (creates today's daily notices when they apply). */
export const getNotices=(init:RequestInit={}):Promise<OutputType>=>apiJson<OutputType>('/_api/notices',init,{fallback:'No se pudieron cargar los avisos.'});
/** Marks notices as read or saves preferences. */
export const saveNotices=(body:MutationInput):Promise<MutationOutput>=>postJson<MutationOutput>('/_api/notices',mutationSchema.parse(body),{fallback:'No se pudo guardar.'});
