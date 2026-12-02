import type {Kysely,Transaction} from 'kysely';
import type {DB} from './schema';
import {localDay} from './workDates';
import {formatDate} from './crmDates';

/** Title of the task that a business "Recontactar" date schedules (owner decision 7A). */
export const RECONTACT_TASK_TITLE='Volver a contactar';
/** Title of the management task that a close with a recontact date schedules for the business responsible (owner decision 21/10). */
export const MANAGEMENT_RECONTACT_TASK_TITLE='Recontactar según lo acordado';
/** Who gets «Recontactar según lo acordado» when a management closes with a date: the business responsible, else the management assignee, else the actor (owner decision 21/10). */
export const managementRecontactOwner=({accountOwner,managementOwner,actorEmail}:{accountOwner?:string|null;managementOwner?:string|null;actorEmail:string})=>accountOwner??managementOwner??actorEmail;
/** Added to the close message when that reminder goes to someone other than the person closing. */
export const managementRecontactFor=(name:string)=>`La tarea «${MANAGEMENT_RECONTACT_TASK_TITLE}» quedó agendada para ${name}.`;
const forWhom=(name?:string|null)=>name?` · a cargo de ${name}`:'';
/** What the seller is told before saving a Recontactar date. `name` is the assignee, only when it is not the saver. */
export const recontactNotice=(day:string,name?:string|null)=>`Se va a agendar «${RECONTACT_TASK_TITLE}» para el ${formatDate(day)}${forWhom(name)}.`;
/** Same fact after the save. `title` is the task the save scheduled or moved (the management one when it is the business reminder). */
export const recontactScheduled=(day:string,name?:string|null,title:string=RECONTACT_TASK_TITLE)=>`Agendamos «${title}» para el ${formatDate(day)}${forWhom(name)}.`;
/** Shown when the chosen day is already behind us in Argentina (not blocking). */
export const RECONTACT_PAST_HINT='La fecha ya pasó: la tarea va a aparecer como vencida.';
/** True when the Argentina calendar day is before today. */
export const isPastDay=(day:string,now:Date=new Date())=>day<localDay(now);
/** Name to show when the task goes to someone other than the saver; null when the saver is the assignee or the responsible is unknown. */
export function scheduledForName({responsibleEmail,currentUserEmail,users}:{responsibleEmail?:string|null;currentUserEmail?:string|null;users?:readonly {email:string;displayName?:string|null}[]|null}):string|null {
 if(!responsibleEmail||responsibleEmail===currentUserEmail)return null;
 return users?.find(u=>u.email===responsibleEmail)?.displayName||responsibleEmail;
}
export type RecontactCancelCause='status'|'date'|'changed'|'management'|'dnc'|'archived';
/** Result written on a recontact task that the system cancels (factual, not a verdict about the business). */
export const recontactCancelReason=(why:RecontactCancelCause)=>({
 status:'Se canceló porque el estado del negocio dejó de ser Recontactar.',
 date:'Se canceló porque se quitó la fecha de recontacto del negocio.',
 changed:'Se canceló porque la fecha de recontacto del negocio cambió a otro día.',
 management:'Se canceló porque la gestión ya tiene su propia tarea de recontacto para ese día.',
 dnc:'Se canceló porque el negocio quedó marcado No contactar.',
 archived:'Se canceló porque el negocio se archivó.'
})[why];
/** Task created, moved or left by a business status save, with its title (business «Volver a contactar» or management «Recontactar según lo acordado»). */
export type RecontactTaskResult={id:string;dueDate:string;action:'created'|'moved'|'kept';title:string}|null;

type Db=Kysely<DB>|Transaction<DB>;

/**
 * Owner decision D3: when a business becomes No contactar, every pending task of it (business-level and management-level, any kind or assignee) is cancelled with a factual reason.
 * Completed, cancelled and deleted tasks and tasks of other businesses are untouched. Lifting the block later does not restore them.
 * Pending "Anotá cómo salió" items (contact outcomes) are not tasks and stay, so the seller can still record how a past contact went.
 * Runs in the caller's transaction, after its permission checks; the audit trigger records the acting user (`setWorkActor`). Returns how many tasks it cancelled.
 */
export async function cancelPendingTasksForDnc(trx:Db,{accountId}:{accountId:string|number}):Promise<number> {
 const rows=await trx.updateTable('crmTasks').set({status:'cancelled',result:recontactCancelReason('dnc'),completedAt:null,updatedAt:new Date()}).where('accountId','=',String(accountId) as never).where('status','=','pending').where('deletedAt','is',null).returning('id').execute();
 return rows.length;
}

/**
 * Spec 111: a business that stops being workable. No contactar cancels every pending task (D3); archiving cancels nothing, since
 * «Volver a contactar» is now a dated task the seller owns (D3 of spec 111), not a stored business date.
 * Call it BEFORE the account update, in the caller's transaction and after its permission checks.
 */
export async function cancelRecontactTaskFor(trx:Db,{accountId,cause}:{accountId:string|number;cause:'dnc'|'archived'}):Promise<void> {
 if(cause==='dnc')await cancelPendingTasksForDnc(trx,{accountId});
}
