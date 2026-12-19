import {z} from 'zod';
import {apiJson,postJson} from '../helpers/apiClient';
import type {CrmTaskKind,CrmTaskOrigin} from '../helpers/schema';
import type {TaskBucket} from '../helpers/taskList';
import {postponeReasons} from '../helpers/workflowCatalogs';

/**
 * `/_api/work` (spec 111 §API, Cambiados; D15 «Mis tareas»): list and calendar of tasks, «Nueva tarea» (general tasks and admin
 * multi-assignment), «Hecha», «Posponer» with a mandatory reason. Communications are registered only through
 * `/_api/business/communication`; `activity_save`, `activity_delete`, `task_reschedule` and the outcome/continuation fields are gone.
 */

const id=z.string().regex(/^[1-9]\d*$/);
/** A calendar day `YYYY-MM-DD` that exists. */
export const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Fecha inválida');
const instant=z.string().datetime({offset:true});
const email=z.string().trim().email().max(320);

/** GET filters of «Mis tareas». `responsible` (another user or `all`) is admin-only; `accountId` lists the tasks of one business (Ficha → Tareas). */
export const workQuery=z.object({
 view:z.enum(['list','calendar']).default('list'),
 /** Calendar month `YYYY-MM` (default: the current Argentine month). */month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
 filter:z.enum(['pending','with_business','general','done']).default('pending'),
 accountId:id.optional(),
 responsible:z.union([email,z.literal('all')]).optional(),
 page:z.coerce.number().int().min(1).default(1),
}).strict();
/** Validated GET input. */
export type WorkQuery=z.infer<typeof workQuery>;

/** Who receives a new task: several users, or every active seller (`role='user'`). Admin only. */
const assignees=z.union([z.array(email).min(1).max(50),z.literal('all_sellers')]);

export const workMutation=z.discriminatedUnion('action',[
 /**
  * Create (no `id`): exactly one of `accountId` or `general: true`, and a `requestKey` (a retry returns the same tasks). With several
  * assignees one task is created per assignee, sharing `assignment_batch_id`. Edit (`id` + `expectedUpdatedAt`): title, description,
  * date and time of a pending task; the business, kind and origin never change.
  */
 z.object({action:z.literal('task_save'),id:id.optional(),accountId:id.nullable().optional(),general:z.boolean().default(false),
  title:z.string().trim().min(1).max(200),description:z.string().trim().max(10000).nullable().optional(),dueDate:day,dueAt:instant.nullable().optional(),
  assignees:assignees.optional(),requestKey:z.string().uuid().optional(),expectedUpdatedAt:instant.optional(),
  /** Create only, business tasks only: saved as a real business note in the same transaction (empty = none; same 4000 limit as «Agregar nota»). */note:z.string().trim().max(4000).optional()}).strict(),
 /** «Hecha» (`completed`) or cancel a pending task. */
 z.object({action:z.literal('task_status'),id,status:z.enum(['completed','cancelled']),expectedUpdatedAt:instant.optional(),result:z.string().trim().max(4000).optional()}).strict(),
 /** «Posponer»: a reason (text required with «Otro», 3–300 characters when written) and a later date. Recorded in the business history. */
 z.object({action:z.literal('task_postpone'),taskId:id,expectedUpdatedAt:instant,reasonCode:z.enum(postponeReasons),reasonText:z.string().trim().max(300).optional(),date:day}).strict(),
 z.object({action:z.literal('task_delete'),id}).strict(),
 z.object({action:z.literal('type_save'),id:z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/),name:z.string().trim().min(1).max(100),agenda:z.boolean(),active:z.boolean()}).strict(),
]).superRefine((value,ctx)=>{
 if(value.action!=='task_save')return;
 if(value.note&&(value.id||value.general))ctx.addIssue({code:'custom',path:['note'],message:'La nota solo se agrega al crear una tarea de un negocio.'});
 if(value.id)return;
 if(value.general===!!value.accountId)ctx.addIssue({code:'custom',path:['accountId'],message:'Elegí un negocio o marcá Tarea general.'});
 if(!value.requestKey)ctx.addIssue({code:'custom',path:['requestKey'],message:'Falta la clave del intento.'});
});
/** Validated mutation. */
export type WorkMutation=z.infer<typeof workMutation>;

/**
 * A task as «Mis tareas», the calendar and the Ficha show it. `fromAdmin` is the «Del admin» label (the admin is never named);
 * `automatic` is «Automática». `context` explains automatic tasks («no atendió 2 veces»). `bucket` only for pending tasks.
 */
export interface WorkTask {
 id:string;accountId:string|null;accountCode:string|null;accountName:string|null;city:string|null;
 title:string;description:string|null;typeId:string;dueDate:string;dueAt:Date|null;status:'pending'|'completed'|'cancelled';
 kind:CrmTaskKind;origin:CrmTaskOrigin;fromAdmin:boolean;automatic:boolean;context:string|null;bucket:TaskBucket|null;
 /**
  * Who has the task. A seller only reads her own email and name: for someone else's task both are null and `assigneeKind` says whether
  * an admin or another seller has it (the §Historia rule: names of other people never reach a seller). An admin reads everything.
  */
 assignedUserEmail:string|null;assigneeName:string|null;mine:boolean;assigneeKind:'mine'|'admin'|'seller'|'none';completedAt:Date|null;result:string|null;
 /** Version token sent back as `expectedUpdatedAt`. */updatedAt:Date;postponedCount:number;
 /** Smoke 3 m11: the viewer can open the task's business (a seller: every live, non-archived one, read-only if not hers; her own archived one). Optional for older payloads. */canOpenAccount?:boolean;
}
/** Counts of the header («N pendientes · N vencidas») and the list groups, always over the pending tasks of the scope. */
export type WorkCounts={pending:number;overdue:number;today:number;thisWeek:number;later:number;general:number;withBusiness:number};
/** GET response. */
export interface WorkData {
 view:'list'|'calendar';tasks:WorkTask[];counts:WorkCounts;total:number;page:number;pageSize:number;
 /** Calendar view: the month and its Monday–Sunday grid. */month?:string;from?:string;to?:string;truncated?:boolean;
 types:{id:string;name:string;agenda:boolean;active:boolean}[];
 /** Admins only: active users for «¿Para quién?» (empty for sellers). */assignableUsers:{email:string;displayName:string;role:'admin'|'user'}[];
}
/** POST response: `ids` are every task created by a `task_save` (one per assignee). */
export type WorkResult={id:string;ids?:string[];batchId?:string|null;dueDate?:string};

export async function getWork(params:Partial<Record<keyof WorkQuery,string>>={}):Promise<WorkData>{
 const search=new URLSearchParams(Object.entries(params).filter((x):x is [string,string]=>x[1]!==undefined));
 return apiJson<WorkData&{error?:string}>('/_api/work?'+search);
}
export async function postWork(body:z.input<typeof workMutation>){return postJson<WorkResult&{error?:string}>('/_api/work',workMutation.parse(body));}
