import {sql,type Transaction} from 'kysely';
import type {DB} from './schema';
import {CrmForbidden,lockAccounts} from './crmPermissions';
import {updateBusinessFields} from './updateBusinessFields';
import {businessCode,effectiveOwnerEmail} from './businessWorkflow';
import {createNotice} from './notices';
import {WorkflowError} from './workflowHttp';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';

/**
 * Spec 111 (D13, HU-08): «Pedir que me lo pasen» (`transfer`, the business has a responsible) and «Pedir que me lo asignen» (`assign`, no
 * responsible or archived). The admin approves (reassign respecting linked seller groups, automatic tasks follow) or rejects; the requester
 * gets `request_decided`. Every function runs in the caller's transaction with `crm.actor_email` set.
 */

type Trx=Transaction<DB>;
type Actor={email:string;displayName:string;role:'admin'|'user'};
/** Message when the request no longer applies (already the requester's, trashed or merged). */
export const REQUEST_NOT_APPLICABLE='El pedido ya no aplica';

/** The kind a request on this business must have: `assign` without responsible or when archived, otherwise `transfer`. */
export const expectedRequestKind=({account}:{account:{assignedUserEmail:string|null;archivedAt:unknown}}):'transfer'|'assign'=>!account.assignedUserEmail||account.archivedAt?'assign':'transfer';

/** Creates a pending request. Same `requestKey` → the original request. A pending request of the same user for the business → 409. */
export async function createBusinessRequest(trx:Trx,{actor,accountId,kind,requestKey}:{actor:Actor;accountId:string;kind:'transfer'|'assign';requestKey:string}):Promise<{id:string;status:string;created:boolean}> {
 if(actor.role==='admin')throw new WorkflowError('Un administrador no necesita pedir negocios: puede asignarlos desde la ficha.',400,'ADMIN_REQUEST');
 await lockAccounts(trx,[accountId]);
 const previous=await trx.selectFrom('crmBusinessRequests').select(['id','status','requesterEmail']).where('requestKey','=',requestKey).executeTakeFirst();
 if(previous){
  if(previous.requesterEmail!==actor.email)throw new WorkflowError('Ese intento ya se usó para otro pedido.',409,'REQUEST_KEY_REUSED');
  return {id:String(previous.id),status:previous.status,created:false};
 }
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirst();
 if(!account||account.deletedAt||account.mergedIntoId)throw new WorkflowError('Ese negocio ya no está disponible.',404);
 if(effectiveOwnerEmail(account)===actor.email&&!account.archivedAt)throw new WorkflowError('Este negocio ya es tuyo.',409,'ALREADY_OWNED');
 if(account.doNotContact)throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
 if(expectedRequestKind({account})!==kind)throw new WorkflowError('El negocio cambió de responsable. Volvé a buscarlo.',409,'REQUEST_KIND_CHANGED');
 const pending=await trx.selectFrom('crmBusinessRequests').select('id').where('accountId','=',accountId).where('requesterEmail','=',actor.email).where('status','=','pending').executeTakeFirst();
 if(pending)throw new WorkflowError('Ya pediste este negocio. Un admin lo está revisando.',409,'REQUEST_PENDING');
 const row=await trx.insertInto('crmBusinessRequests').values({accountId,requesterEmail:actor.email,kind,ownerAtRequest:account.assignedUserEmail,requestKey}).returning(['id','status']).executeTakeFirstOrThrow();
 return {id:String(row.id),status:row.status,created:true};
}

/** The requester cancels her own pending request. */
export async function cancelBusinessRequest(trx:Trx,{actor,requestId}:{actor:Actor;requestId:string}):Promise<void> {
 const request=await trx.selectFrom('crmBusinessRequests').selectAll().where('id','=',requestId).forUpdate().executeTakeFirst();
 if(!request)throw new WorkflowError('No encontramos ese pedido.',404);
 if(request.requesterEmail!==actor.email)throw new CrmForbidden('Solo quien hizo el pedido puede cancelarlo.');
 if(request.status!=='pending')throw new WorkflowError('Este pedido ya se decidió.',409,'REQUEST_ALREADY_DECIDED');
 await trx.updateTable('crmBusinessRequests').set({status:'cancelled',decidedAt:sql`now()`,decidedByEmail:actor.email}).where('id','=',requestId).execute();
}

async function lockPendingRequest(trx:Trx,{requestId}:{requestId:string}) {
 const request=await trx.selectFrom('crmBusinessRequests').selectAll().where('id','=',requestId).forUpdate().executeTakeFirst();
 if(!request)throw new WorkflowError('No encontramos ese pedido.',404);
 if(request.status!=='pending')throw new WorkflowError('Este pedido ya se decidió.',409,'REQUEST_ALREADY_DECIDED');
 return request;
}

/**
 * Admin approval: the business (and its linked seller group) goes to the requester through `updateBusinessFields`, an archived business is
 * unarchived first, pending automatic tasks follow, other pending requests of the business are cancelled and the requester gets
 * `request_decided`. When it no longer applies (already the requester's, trashed or merged) the request is cancelled instead.
 */
export async function approveBusinessRequest(trx:Trx,{actor,requestId}:{actor:Actor;requestId:string}):Promise<{status:'approved'|'cancelled';message:string|null;accountIds:string[]}> {
 const request=await lockPendingRequest(trx,{requestId});
 await lockAccounts(trx,[request.accountId]);
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(request.accountId)).executeTakeFirstOrThrow();
 if(account.deletedAt||account.mergedIntoId||(effectiveOwnerEmail(account)===request.requesterEmail&&!account.archivedAt)){
  await trx.updateTable('crmBusinessRequests').set({status:'cancelled',decidedByEmail:actor.email,decidedAt:sql`now()`,decisionReason:REQUEST_NOT_APPLICABLE}).where('id','=',requestId).execute();
  return {status:'cancelled',message:REQUEST_NOT_APPLICABLE,accountIds:[]};
 }
 const requester=await trx.selectFrom('users').select(['deactivatedAt']).where('email','=',request.requesterEmail).executeTakeFirst();
 if(!requester||requester.deactivatedAt)throw new WorkflowError('Quien pidió el negocio ya no está activo.',409,'REQUESTER_INACTIVE');
 if(account.archivedAt){
  await trx.updateTable('crmAccounts').set({archivedAt:null,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
  await trx.insertInto('crmCommercialJournal').values({accountId:String(account.id),contactId:null,action:'account_unarchived',actorEmail:actor.email,actorName:actor.displayName,metadata:sql`${JSON.stringify({reason:'Pedido de negocio aprobado',requestId})}::text::jsonb`}).execute();
 }
 const moved=await updateBusinessFields(trx,[String(account.id)],{assignedUserEmail:request.requesterEmail},actor,undefined,{notifyAssignee:false});
 await trx.updateTable('crmBusinessRequests').set({status:'approved',decidedByEmail:actor.email,decidedAt:sql`now()`}).where('id','=',requestId).execute();
 await trx.updateTable('crmBusinessRequests').set({status:'cancelled',decidedByEmail:actor.email,decidedAt:sql`now()`,decisionReason:'Se aprobó otro pedido de este negocio'}).where('accountId','=',String(account.id)).where('status','=','pending').where('id','!=',requestId).execute();
 const codes=moved.map(row=>businessCode(row.id)).join(' + ');
 await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:`Te pasaron ${account.nombre}`,body:moved.length>1?`Se movieron juntos: ${codes}.`:`${businessCode(account.id)} ya está a tu nombre.`});
 return {status:'approved',message:null,accountIds:moved.map(row=>String(row.id))};
}

/** Admin rejection with an optional reason; the requester gets `request_decided`. Nothing changes responsible. */
export async function rejectBusinessRequest(trx:Trx,{actor,requestId,reason}:{actor:Actor;requestId:string;reason?:string|null}):Promise<void> {
 const request=await lockPendingRequest(trx,{requestId});
 const account=await trx.selectFrom('crmAccounts').select(['id','nombre']).where('id','=',String(request.accountId)).executeTakeFirstOrThrow();
 await trx.updateTable('crmBusinessRequests').set({status:'rejected',decidedByEmail:actor.email,decidedAt:sql`now()`,decisionReason:reason?.trim()||null}).where('id','=',requestId).execute();
 await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:String(account.id),link:null,title:`No te pasaron ${account.nombre}`,body:reason?.trim()?`Motivo: ${reason.trim()}`:'Un admin rechazó el pedido.'});
}
