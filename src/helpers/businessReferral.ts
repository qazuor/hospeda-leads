import {sql,type Transaction} from 'kysely';
import type {DB} from './schema';
import {activeAssigneeOrNull} from './activeAssignee';
import {acceptedInvitation} from './operationalUsersSql';
import {createNotice} from './notices';
import {businessCode,reassignPendingTasks,setStateChangeOrigin,type AccountRow} from './businessWorkflow';
import {referralModeOf,type ReferralMode} from './referralMode';
import {WorkflowError} from './workflowHttp';

/**
 * «Derivar al admin» (owner decision 2026-12-02, spec 111). Two modes, chosen by whoever refers the business:
 * - `help` («Pedir ayuda al admin»): the responsible does not change; the admin sees it in «Para revisar», may intervene and closes the help.
 * - `handover` («Pasárselo al admin»): the responsible becomes an admin and the pending tasks of the seller move with it; «Devolver al
 *   vendedor» gives both back to `referred_original_owner_email`.
 * The admin may switch the mode from «Para revisar» or the record. Every function runs in the caller's transaction with the business row
 * locked and the permission checks already done; the journal trigger records each change as `leandro_referral_changed`. The seller is
 * told (`referral_changed`) when the admin closes the help, gives the business back or switches the mode; the admin is never named.
 */

type Trx=Transaction<DB>;
type Actor={email:string;displayName:string};

/** The admin a seller's handover goes to: by role, never by name, the oldest active admin. Null when there is none. */
async function referralAdmin(trx:Trx):Promise<string|null> {
 return (await trx.selectFrom('users').select('email').where('role','=','admin').where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('id').limit(1).executeTakeFirst())?.email??null;
}

/** Journals a responsible change made by a referral (same `account_updated` shape the record edit writes, so the history shows it). */
async function journalResponsible(trx:Trx,{before,actor}:{before:AccountRow;actor:Actor}):Promise<void> {
 const after=await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(before.id)).executeTakeFirstOrThrow();
 if(after.assignedUserEmail===before.assignedUserEmail)return;
 await trx.insertInto('crmCommercialJournal').values({accountId:before.id,contactId:null,action:'account_updated',actorEmail:actor.email,actorName:actor.displayName,metadata:sql`${JSON.stringify({before,after})}::text::jsonb`}).execute();
}

/** Mode of a referred business, or a 409 when it is not referred. */
function currentMode({account}:{account:AccountRow}):ReferralMode {
 const mode=referralModeOf({account});
 if(!mode)throw new WorkflowError('El negocio no está derivado.',409,'NOT_REFERRED');
 return mode;
}

/**
 * Refers the business in `mode`. `help` keeps the responsible; `handover` moves it and the seller's pending tasks to an admin: the acting
 * admin when an admin hands it over, otherwise the oldest active admin.
 */
export async function referBusiness(trx:Trx,{account,mode,note,actor}:{account:AccountRow;mode:ReferralMode;note?:string|null;actor:Actor&{role:'admin'|'user'}}):Promise<void> {
 if(account.referredToLeandro)throw new WorkflowError('Este negocio ya está derivado al admin.',409,'ALREADY_REFERRED');
 await setStateChangeOrigin(trx,{origin:'manual',cause:note?.trim()||null});
 const seller=account.assignedUserEmail;
 if(mode==='help'){
  await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='help',referred_original_owner_email=assigned_user_email,updated_at=now() WHERE id=${account.id}`.execute(trx);
  return;
 }
 // Without an active admin the business waits with no responsible; every admin sees it in «Para revisar».
 const admin=actor.role==='admin'?actor.email:await referralAdmin(trx);
 await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='handover',referred_original_owner_email=assigned_user_email,assigned_user_email=${admin},updated_at=now() WHERE id=${account.id}`.execute(trx);
 await reassignPendingTasks(trx,{accountId:account.id,fromEmail:seller,toEmail:admin});
 await journalResponsible(trx,{before:account,actor});
}

/**
 * Admin: ends the referral. `help` → «Cerrar ayuda» (nothing moves); `handover` → «Devolver al vendedor»: the original seller, when still
 * active, is the responsible again and the admin's pending tasks on the business go back with it, except the ones she created for herself
 * (otherwise it stays without responsible).
 */
export async function endReferral(trx:Trx,{account,actor}:{account:AccountRow;actor:Actor}):Promise<{mode:ReferralMode}> {
 const mode=currentMode({account});
 await setStateChangeOrigin(trx,{origin:'manual'});
 const name=account.nombre,code=businessCode(account.id),link=`/accounts/${account.id}`;
 if(mode==='help'){
  await sql`UPDATE crm_accounts SET referred_to_leandro=false,referral_mode=NULL,referred_original_owner_email=NULL,updated_at=now() WHERE id=${account.id}`.execute(trx);
  await createNotice(trx,{userEmail:account.assignedUserEmail,kind:'referral_changed',accountId:String(account.id),link,title:`El admin cerró la ayuda en ${name}`,body:`${code} · Seguís a cargo y todo sigue como antes.`});
  return {mode};
 }
 const restored=await activeAssigneeOrNull(trx,account.referredOriginalOwnerEmail);
 await sql`UPDATE crm_accounts SET referred_to_leandro=false,referral_mode=NULL,referred_original_owner_email=NULL,assigned_user_email=${restored},updated_at=now() WHERE id=${account.id}`.execute(trx);
 await reassignPendingTasks(trx,{accountId:account.id,fromEmail:account.assignedUserEmail,toEmail:restored,keepOwnTasks:true});
 await journalResponsible(trx,{before:account,actor});
 await createNotice(trx,{userEmail:restored,kind:'referral_changed',accountId:String(account.id),link,title:`El admin te devolvió ${name}`,body:`${code} · Vuelve a tu lista con sus tareas pendientes.`});
 return {mode};
}

/**
 * Admin: switches a referred business to `mode`. help → handover: the acting admin becomes the responsible and the seller's pending tasks
 * move to her. handover → help: the original seller is the responsible again with the admin's pending tasks, except the ones the admin
 * created for herself (409 when the seller is no longer active).
 * Same mode: no-op.
 */
export async function switchReferralMode(trx:Trx,{account,mode,actor}:{account:AccountRow;mode:ReferralMode;actor:Actor}):Promise<void> {
 const current=currentMode({account});
 if(current===mode)return;
 await setStateChangeOrigin(trx,{origin:'manual'});
 const name=account.nombre,code=businessCode(account.id);
 if(mode==='handover'){
  const seller=account.assignedUserEmail;
  await sql`UPDATE crm_accounts SET referral_mode='handover',referred_original_owner_email=coalesce(referred_original_owner_email,assigned_user_email),assigned_user_email=${actor.email},updated_at=now() WHERE id=${account.id}`.execute(trx);
  await reassignPendingTasks(trx,{accountId:account.id,fromEmail:seller,toEmail:actor.email});
  await journalResponsible(trx,{before:account,actor});
  if(seller!==actor.email)await createNotice(trx,{userEmail:seller,kind:'referral_changed',accountId:String(account.id),title:`El admin se quedó con ${name}`,body:`${code} · Ya no está en tu lista: lo sigue el admin con sus tareas pendientes.`});
  return;
 }
 const seller=await activeAssigneeOrNull(trx,account.referredOriginalOwnerEmail);
 if(!seller)throw new WorkflowError('Quien lo derivó ya no está activo. Devolvelo o asignale otro responsable.',409,'REFERRAL_SELLER_INACTIVE');
 await sql`UPDATE crm_accounts SET referral_mode='help',referred_original_owner_email=${seller},assigned_user_email=${seller},updated_at=now() WHERE id=${account.id}`.execute(trx);
 await reassignPendingTasks(trx,{accountId:account.id,fromEmail:account.assignedUserEmail,toEmail:seller,keepOwnTasks:true});
 await journalResponsible(trx,{before:account,actor});
 await createNotice(trx,{userEmail:seller,kind:'referral_changed',accountId:String(account.id),link:`/accounts/${account.id}`,title:`${name} volvió a tu lista`,body:`${code} · El admin lo cambió a «Pedir ayuda»: seguís a cargo con sus tareas pendientes y el admin te ayuda.`});
}
