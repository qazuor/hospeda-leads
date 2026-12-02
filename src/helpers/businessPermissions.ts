/**
 * Client-safe permission predicates of the spec 111 matrix (no database imports, so the browser bundle can use them). The server guards
 * in `crmPermissions.ts` re-export these and stay the enforcement point.
 */

/** Who acts: email and role. */
export type PermissionActor = {email:string; role:'admin'|'user'};
/** Fields of a business the predicates read. */
export type PermissionAccount = {assignedUserEmail:string|null; referredToLeandro?:unknown; referredOriginalOwnerEmail?:string|null; archivedAt?:unknown; deletedAt?:unknown; mergedIntoId?:unknown; doNotContact?:unknown};

/**
 * A business is the seller's own when she is its responsible, or its original owner while it is referred to Leandro
 * (`effectiveSellerEmail`). Ownership never depends on tasks or communications.
 */
export function isOwnBusiness(user:PermissionActor|undefined, account:PermissionAccount|undefined):boolean {
  if(!user||!account||!user.email)return false;
  return account.assignedUserEmail===user.email || (!!account.referredToLeandro && account.referredOriginalOwnerEmail===user.email);
}

/** Decision 1C: a No contactar business is read-only for its responsible seller; only an admin modifies it (and lifts the block). */
export function canModifyBusiness(user:PermissionActor|undefined, account:PermissionAccount|undefined):boolean {
  return !!user && !!account && !account.deletedAt && !account.mergedIntoId &&
    (user.role==='admin' || (!account.archivedAt && !account.doNotContact && isOwnBusiness(user,account)));
}
