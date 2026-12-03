/**
 * Client-safe permission predicates of the spec 111 matrix (no database imports, so the browser bundle can use them). The server guards
 * in `crmPermissions.ts` re-export these and stay the enforcement point.
 */

/** Who acts: email and role. */
export type PermissionActor = {email:string; role:'admin'|'user'};
/** Fields of a business the predicates read. */
export type PermissionAccount = {id?:string|number|bigint;assignedUserEmail:string|null; referredToLeandro?:unknown; referredOriginalOwnerEmail?:string|null; archivedAt?:unknown; deletedAt?:unknown; mergedIntoId?:unknown; doNotContact?:unknown};

/**
 * A business is the seller's own when she is its responsible (`assigned_user_email`). A referral never splits ownership (owner decision
 * 2026-12-02): «Pedir ayuda al admin» keeps the seller as responsible, «Pasárselo al admin» makes an admin the responsible, so the seller
 * who handed it over no longer owns it. Ownership never depends on tasks or communications.
 */
export function isOwnBusiness(user:PermissionActor|undefined, account:PermissionAccount|undefined):boolean {
  if(!user||!account||!user.email)return false;
  return account.assignedUserEmail===user.email;
}

/** Decision 1C: a No contactar business is read-only for its responsible seller; only an admin modifies it (and lifts the block). */
export function canModifyBusiness(user:PermissionActor|undefined, account:PermissionAccount|undefined):boolean {
  return !!user && !!account && !account.deletedAt && !account.mergedIntoId &&
    (user.role==='admin' || (!account.archivedAt && !account.doNotContact && isOwnBusiness(user,account)));
}

/**
 * Owner decision N15: a note is not a contact, so «Agregar nota» stays open on a No contactar business for whoever may modify it
 * otherwise (its owner or an admin). Archived, trashed and merged businesses stay closed as in `canModifyBusiness`.
 */
export function canAddBusinessNote(user:PermissionActor|undefined, account:PermissionAccount|undefined):boolean {
  return canModifyBusiness(user, account&&{...account,doNotContact:false});
}

/** Owner decision N14: refusal when a task about a business goes to someone who is not its responsible. */
export const BUSINESS_TASK_ASSIGNEE_MESSAGE='Una tarea de un negocio solo puede ser para su responsable. Para otra persona, creala como tarea general.';
/** Owner decision N14: refusal of «Todos los vendedores» on a task about a business. */
export const BUSINESS_TASK_ALL_SELLERS_MESSAGE='Una tarea de un negocio no puede ser para «Todos los vendedores»: es para su responsable. Para todos, creala como tarea general.';

/**
 * Owner decision N14: who may receive a task about this business. Its responsible (in both referral modes, see `isOwnBusiness`) and, when
 * the actor is an admin, the admin herself. General tasks (no business) have no such limit.
 */
export function businessTaskAssignees({account,actor}:{account:PermissionAccount;actor:PermissionActor}):string[] {
  const allowed=new Set<string>();
  if(account.assignedUserEmail)allowed.add(account.assignedUserEmail);
  if(actor.role==='admin')allowed.add(actor.email);
  return [...allowed];
}

/** Owner decision N14: the assignee «Nueva tarea» preselects for a business: its responsible, else the actor. */
export function businessTaskDefaultAssignee({account,actor}:{account:PermissionAccount;actor:PermissionActor}):string {
  return account.assignedUserEmail||actor.email;
}
