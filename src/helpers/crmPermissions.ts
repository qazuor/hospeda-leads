import {sql, type Kysely, type Transaction} from 'kysely';
import type {DB} from './schema';
import {canAddBusinessNote,canModifyBusiness,isOwnBusiness,type PermissionAccount,type PermissionActor} from './businessPermissions';
import {DO_NOT_CONTACT_READ_ONLY,DO_NOT_CONTACT_RECORD_DENIED,canRecordDoNotContact} from './doNotContactPermission';

type Actor = PermissionActor;
type AccountAccess = PermissionAccount;
type Executor = Kysely<DB>|Transaction<DB>;

/** Permission failure; endpoints map it to HTTP 403 with its message (and `code` when the client acts on it). */
/** 403. `details` travel in the error body next to `error` and `code` (e.g. the `requestKind` a seller may ask for). */
export class CrmForbidden extends Error {constructor(message?:string,readonly code?:string,readonly details?:Readonly<Record<string,unknown>>){super(message);}}

/** The request a seller can make for a business that is not hers: `assign` when it has no responsible or is archived, `transfer` otherwise. */
export const expectedRequestKind=({account}:{account:{assignedUserEmail:string|null;archivedAt?:unknown}}):'transfer'|'assign'=>!account.assignedUserEmail||account.archivedAt?'assign':'transfer';

/** Smoke 2: a seller opening a business with no responsible is told so (it is not «a cargo de otro vendedor») and may ask for it. */
export const BUSINESS_UNASSIGNED_MESSAGE='Este negocio no tiene responsable. Podés pedir que te lo asignen.';
/** A seller opening another seller's business (the other seller is never named). */
export const BUSINESS_OTHER_SELLER_MESSAGE='Este negocio está a cargo de otro vendedor.';

export {isOwnBusiness,canModifyBusiness,canAddBusinessNote};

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

/** Owner decision N15: like `assertAccountWritable` for notes, without the No contactar block (a note is not a contact). */
export function assertAccountNoteWritable(user:Actor, account:AccountAccess):void {
  if(account.archivedAt && !account.deletedAt && user.role!=='admin')throw new CrmForbidden(archivedWriteMessage);
  assertAccountReadable(user, account);
  if(!canAddBusinessNote(user, account))throw new CrmForbidden('Solo el responsable del negocio o un administrador puede agregarle notas.');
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
  if(!canRecordDoNotContact({admin:user.role==='admin',userEmail:user.email,businessOwnerEmail:account.assignedUserEmail}))throw new CrmForbidden(denied);
}

/**
 * Owner decision 2026-12-19 (supersedes the spec 111 «Ver ficha» matrix for foreign live businesses): a seller READS every live,
 * non-archived business, also the ones of another seller, unassigned or No contactar, but only her own are writable (the write guards are
 * untouched). Her archived business stays readable (`assertAccountViewable`); an archived or merged business of someone else still answers
 * with its access code and the request the server expects (`requestKind`, null for merged ones, which cannot be requested), plus the facts
 * for the no-access screen and the business it is about (`accountId`: the merge target when the record resolved one).
 */
export function assertBusinessVisible(user:Actor, account:AccountAccess, /** Smoke 3 m4/m7: extra facts for the seller's no-access screen (who has it, a pending request). */extra:Record<string,unknown>={}):void {
  if(user.role!=='admin'&&!account.deletedAt&&!isOwnBusiness(user,account)&&(account.archivedAt||account.mergedIntoId)){
    const requestKind=account.doNotContact||account.mergedIntoId?null:expectedRequestKind({account});
    const details={...extra,requestKind,...(account.id!=null?{accountId:String(account.id)}:{})};
    if(!account.assignedUserEmail)throw new CrmForbidden(BUSINESS_UNASSIGNED_MESSAGE,'BUSINESS_UNASSIGNED',details);
    throw new CrmForbidden(BUSINESS_OTHER_SELLER_MESSAGE,'BUSINESS_OTHER_SELLER',details);
  }
  assertAccountViewable(user,account);
}

/** True when a seller opens a live business that is not hers: she reads it, someone else writes it (`assertBusinessVisible`). */
export const isForeignReadOnly=(user:Actor, account:AccountAccess):boolean=>user.role!=='admin'&&!account.deletedAt&&!isOwnBusiness(user,account);
