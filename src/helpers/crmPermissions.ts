import {sql, type Kysely, type Transaction} from 'kysely';
import type {DB} from './schema';
import {DO_NOT_CONTACT_READ_ONLY,DO_NOT_CONTACT_RECORD_DENIED,canRecordDoNotContact} from './doNotContactPermission';

type Actor = {email:string; role:'admin'|'user'};
type AccountAccess = {assignedUserEmail:string|null; referredToLeandro?:unknown; referredOriginalOwnerEmail?:string|null; archivedAt?:unknown; deletedAt?:unknown; mergedIntoId?:unknown; doNotContact?:unknown};
type Executor = Kysely<DB>|Transaction<DB>;

/** Permission failure; endpoints map it to HTTP 403 with its message. */
export class CrmForbidden extends Error {}

/**
 * Spec 111 permission matrix: a business is the seller's own when she is its responsible, or its original owner while it is referred to
 * Leandro (`effectiveSellerEmail`). Ownership never depends on tasks or communications.
 */
export function isOwnBusiness(user:Actor|undefined, account:AccountAccess|undefined):boolean {
  if(!user||!account||!user.email)return false;
  return account.assignedUserEmail===user.email || (!!account.referredToLeandro && account.referredOriginalOwnerEmail===user.email);
}

/** Decision 1C: a No contactar business is read-only for its responsible seller; only an admin modifies it (and lifts the block). */
export function canModifyBusiness(user:Actor|undefined, account:AccountAccess|undefined):boolean {
  return !!user && !!account && !account.deletedAt && !account.mergedIntoId &&
    (user.role==='admin' || (!account.archivedAt && !account.doNotContact && isOwnBusiness(user,account)));
}

/** Strict read guard used by every write path: trashed businesses are closed to everyone, archived ones to sellers. */
export function assertAccountReadable(user:Actor, account:AccountAccess):void {
  if(account.deletedAt)throw new CrmForbidden('Este negocio está en la papelera. Restauralo antes de consultar o modificar sus datos.');
  if(account.archivedAt && user.role!=='admin')throw new CrmForbidden('Solo un administrador puede consultar negocios archivados.');
}

/**
 * Read-only access for detail views (decision 1C): like assertAccountReadable, but the business's
 * responsible seller keeps viewing her archived / No contactar business. Never use it on a write path:
 * assertAccountReadable stays the strict guard that every mutation relies on.
 */
export function assertAccountViewable(user:Actor, account:AccountAccess):void {
  if(account.archivedAt && !account.deletedAt && user.role!=='admin'){
    if(!isOwnBusiness(user,account))throw new CrmForbidden('Este negocio está archivado. Solo su responsable o un administrador puede consultarlo.');
    return;
  }
  assertAccountReadable(user, account);
}

const archivedWriteMessage='Este negocio está archivado. Solo un administrador puede modificarlo.';

/** Write guard: archived and No contactar are admin-only, trashed and merged are closed, and only the owner or an admin modifies. */
export function assertAccountWritable(user:Actor, account:AccountAccess):void {
  if(account.archivedAt && !account.deletedAt && user.role!=='admin')throw new CrmForbidden(archivedWriteMessage);
  if(account.doNotContact && !account.deletedAt && user.role!=='admin')throw new CrmForbidden(DO_NOT_CONTACT_READ_ONLY);
  assertAccountReadable(user, account);
  if(!canModifyBusiness(user, account))throw new CrmForbidden('Solo el responsable del negocio o un administrador puede modificarlo.');
}

/** Spec 111 (D9): the contact data and persons of a business are edited by its owner or an admin; a seller never needs another link to it. */
export function canEditBusinessContactData(user:Actor|undefined, account:AccountAccess|undefined):boolean {
  return canModifyBusiness(user,account);
}

/** Write guard for the contact data of a business: exactly `assertAccountWritable` (archived, trashed, merged, No contactar and other sellers rejected). */
export function assertContactDataWritable(user:Actor, account:AccountAccess):void {
  assertAccountWritable(user,account);
}

/** Locks business rows FOR UPDATE in ascending id order so transactions locking several businesses cannot deadlock each other. */
export async function lockAccounts(executor:Executor, ids:readonly unknown[]):Promise<void> {
  const keys=[...new Set(ids.filter(v=>v!=null&&v!=='').map(String))];
  if(keys.length)await sql`SELECT id FROM crm_accounts WHERE id=ANY(${keys}::bigint[]) ORDER BY id FOR UPDATE`.execute(executor);
}

/** Read mode (write=false) uses assertAccountViewable, so the responsible seller passes on her archived business: a mutation calling it without write must reject archived itself. */
export async function assertBusinessAccess(executor:Executor, accountId:string, user:Actor, write=false, lock=write) {
  let query=executor.selectFrom('crmAccounts').selectAll().where('id','=',accountId);
  if(lock)query=query.forUpdate();
  const account=await query.executeTakeFirstOrThrow();
  if(write)assertAccountWritable(user,account);else assertAccountViewable(user,account);
  return account;
}

/**
 * Spec 111 (D9): recording «Pidió no ser contactado» (and, spec 104 D2, a channel restriction) needs an admin or the business owner.
 * Reading the business is not enough. Callers still apply the trash/merge guards of their write path.
 */
export function assertCanRecordDoNotContact(user:Actor, account:AccountAccess, denied:string=DO_NOT_CONTACT_RECORD_DENIED):void {
  if(!canRecordDoNotContact({admin:user.role==='admin',userEmail:user.email,businessOwnerEmail:account.assignedUserEmail,referredOriginalOwnerEmail:account.referredToLeandro?account.referredOriginalOwnerEmail:null}))throw new CrmForbidden(denied);
}

/** Spec 111 matrix («Ver ficha»): a seller opens only her own businesses (also archived / No contactar, read-only); admins open every live one. */
export function assertBusinessVisible(user:Actor, account:AccountAccess):void {
  assertAccountViewable(user,account);
  if(user.role!=='admin'&&!isOwnBusiness(user,account))throw new CrmForbidden('Este negocio está a cargo de otro vendedor.');
}
