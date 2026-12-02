import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';
import {canModifyBusiness} from './crmPermissions';
import {businessStatusLabels,isBusinessStatus,type BusinessStatus} from './businessStatus';

type Executor=Kysely<DB>|Transaction<DB>;
type Actor={email:string;role:'admin'|'user'};

/** Spec 111 (contract v2): the first pending task of a business, as the user script panels and badges show it. */
export type ScriptNextTask={title:string;dueDate:string};

/** The business fields every v2 match, badge and Instagram thread shares: status key and label, the «Verificado» mark and whether the user can contact it. */
export type ScriptBusinessState={status:BusinessStatus|null;statusLabel:string|null;verified:boolean;canContact:boolean};

/** Label of a stored status; null for an unknown or missing value (never guessed). */
export const scriptStatusLabel=({status}:{status:string|null|undefined}):string|null=>isBusinessStatus(status)?businessStatusLabels[status]:null;

/**
 * Status, «Verificado» and «can contact» of a business for the user script (contract v2). `canContact` is `canModifyBusiness`: the seller's own
 * business (or any for an admin) that is not archived for a seller, not in No contactar, trashed or merged. The contact paths check it again.
 */
export function scriptBusinessState({account,user}:{account:{status:string|null;verifiedAt:Date|string|null;assignedUserEmail:string|null;referredToLeandro?:unknown;referredOriginalOwnerEmail?:string|null;archivedAt:unknown;doNotContact:unknown;deletedAt?:unknown;mergedIntoId?:unknown};user:Actor}):ScriptBusinessState{
 const status=isBusinessStatus(account.status)?account.status:null;
 return {status,statusLabel:scriptStatusLabel({status}),verified:!!account.verifiedAt,canContact:canModifyBusiness(user,account)};
}

/**
 * The first pending task of each business (overdue first: due date, time, id), any assignee, like the «Próxima tarea» banner of the business page.
 * Businesses without one are absent from the map.
 */
export async function scriptNextTasks(e:Executor,{accountIds}:{accountIds:readonly string[]}):Promise<Map<string,ScriptNextTask>>{
 const out=new Map<string,ScriptNextTask>();if(!accountIds.length)return out;
 const rows=(await sql<{accountId:string;title:string;dueDate:string}>`SELECT DISTINCT ON (t.account_id) t.account_id::text AS "accountId",t.title,t.due_date::text AS "dueDate" FROM crm_tasks t WHERE t.account_id=ANY(${[...accountIds]}::bigint[]) AND t.status='pending' AND t.deleted_at IS NULL ORDER BY t.account_id,t.due_date,t.due_at NULLS LAST,t.id`.execute(e)).rows;
 for(const row of rows)out.set(row.accountId,{title:row.title,dueDate:row.dueDate});
 return out;
}
