import {sql,type Transaction} from 'kysely';
import type {DB} from './schema';
import {CrmForbidden,expectedRequestKind,lockAccounts} from './crmPermissions';
import {updateBusinessFields} from './updateBusinessFields';
import {businessCode,effectiveOwnerEmail} from './businessWorkflow';
import {createNotice} from './notices';
import {WorkflowError} from './workflowHttp';
import {DNC_DUPLICATE_MESSAGE} from '../endpoints/business_duplicate_check.schema';
import {storedNewBusinessSchema,type NewBusinessDraft} from '../endpoints/business_requests.schema';
import {createAccount} from '../endpoints/commercial';
import {findSimilarBusinesses} from './businessDuplicates';
import {isBlockingDuplicate} from './businessDuplicateMatch';
import {markNotDuplicates} from './businessNotDuplicates';

/**
 * Spec 111 (D13, HU-08): «Pedir que me lo pasen» (`transfer`, the business has a responsible) and «Pedir que me lo asignen» (`assign`, no
 * responsible or archived). The admin approves (reassign respecting linked seller groups, automatic tasks follow) or rejects; the requester
 * gets `request_decided`. «Es otro negocio, pedirle al admin» (`new_business`, owner decision 2026-12-02): a seller blocked by the
 * duplicate check asks the admin to create the business anyway; the request points at the business that blocked her and keeps the draft,
 * which the admin creates for her on approval. Every function runs in the caller's transaction with `crm.actor_email` set.
 */

type Trx=Transaction<DB>;
type Actor={email:string;displayName:string;role:'admin'|'user'};
/** Message when a `new_business` request is sent but nothing blocks the business any more. */
export const NEW_BUSINESS_NOT_BLOCKED='Ya no hay un negocio igual que lo bloquee: podés crearlo vos.';
/** Message when the same seller already asked the admin about a business blocked by the same one. */
export const NEW_BUSINESS_PENDING='Ya le pediste al admin que revise un negocio parecido a este. Te avisamos en Inicio cuando responda.';
/** Message when the request no longer applies (already the requester's, trashed or merged). */
export const REQUEST_NOT_APPLICABLE='El pedido ya no aplica';

/** The kind a request on this business must have: `assign` without responsible or when archived, otherwise `transfer`. */
export {expectedRequestKind};

/** Creates a pending request. Same `requestKey` → the original request. A pending request of the same user for the business → 409. */
export async function createBusinessRequest(trx:Trx,{actor,accountId,kind,requestKey}:{actor:Actor;accountId:string;kind:'transfer'|'assign';requestKey:string}):Promise<{id:string;status:string;created:boolean}> {
 if(actor.role==='admin')throw new WorkflowError('Un administrador no necesita pedir negocios: puede asignarlos desde la ficha.',400,'ADMIN_REQUEST');
 await lockAccounts(trx,[accountId]);
 const previous=await previousRequest(trx,{actor,requestKey});
 if(previous)return previous;
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirst();
 if(!account||account.deletedAt||account.mergedIntoId)throw new WorkflowError('Ese negocio ya no está disponible.',404);
 if(effectiveOwnerEmail(account)===actor.email&&!account.archivedAt)throw new WorkflowError('Este negocio ya es tuyo.',409,'ALREADY_OWNED');
 if(account.doNotContact)throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
 if(expectedRequestKind({account})!==kind)throw new WorkflowError('El negocio cambió de responsable. Volvé a buscarlo.',409,'REQUEST_KIND_CHANGED');
 const pending=await trx.selectFrom('crmBusinessRequests').select('id').where('accountId','=',accountId).where('requesterEmail','=',actor.email).where('kind','!=','new_business').where('status','=','pending').executeTakeFirst();
 if(pending)throw new WorkflowError('Ya pediste este negocio. Un admin lo está revisando.',409,'REQUEST_PENDING');
 const row=await trx.insertInto('crmBusinessRequests').values({accountId,requesterEmail:actor.email,kind,ownerAtRequest:account.assignedUserEmail,requestKey}).returning(['id','status']).executeTakeFirstOrThrow();
 return {id:String(row.id),status:row.status,created:true};
}

/**
 * The original request of a retried `requestKey`, or null. A key used by someone else → 409. Takes a transaction advisory lock on the key
 * first, so two concurrent retries cannot both miss it and race to insert.
 */
async function previousRequest(trx:Trx,{actor,requestKey}:{actor:Actor;requestKey:string}):Promise<{id:string;status:string;created:boolean}|null> {
 await sql`SELECT pg_advisory_xact_lock(hashtextextended(${'crm_business_request:'+requestKey},0))`.execute(trx);
 const previous=await trx.selectFrom('crmBusinessRequests').select(['id','status','requesterEmail']).where('requestKey','=',requestKey).executeTakeFirst();
 if(!previous)return null;
 if(previous.requesterEmail!==actor.email)throw new WorkflowError('Ese intento ya se usó para otro pedido.',409,'REQUEST_KEY_REUSED');
 return {id:String(previous.id),status:previous.status,created:false};
}

/**
 * «Es otro negocio, pedirle al admin»: the server repeats the duplicate check with the draft. Nothing blocks → 409 `NOT_BLOCKED` (she can
 * create it herself); a No contactar business with the same phone → 409 `DO_NOT_CONTACT` (no escape). Otherwise a pending `new_business`
 * request is stored on the business that blocks it, with the draft and the optional «¿Por qué es otro negocio?» (owner decision N2, kept
 * inside `new_business` as `reason`). Same `requestKey` → the original request.
 */
export async function createNewBusinessRequest(trx:Trx,{actor,business,reason,requestKey}:{actor:Actor;business:NewBusinessDraft;reason?:string;requestKey:string}):Promise<{id:string;status:string;created:boolean}> {
 if(actor.role==='admin')throw new WorkflowError('Un administrador no necesita pedirlo: puede crearlo igual.',400,'ADMIN_REQUEST');
 const previous=await previousRequest(trx,{actor,requestKey});
 if(previous)return previous;
 const {block}=await findSimilarBusinesses(trx,{name:business.nombre,phones:[business.telefono,business.whatsapp],instagram:business.perfilInstagram,city:business.ciudad,actor});
 if(!block.blocked||!block.blocker)throw new WorkflowError(NEW_BUSINESS_NOT_BLOCKED,409,'NOT_BLOCKED');
 if(!block.requestable)throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
 const accountId=block.blocker.id;
 await lockAccounts(trx,[accountId]);
 const pending=await trx.selectFrom('crmBusinessRequests').select('id').where('accountId','=',accountId).where('requesterEmail','=',actor.email).where('kind','=','new_business').where('status','=','pending').executeTakeFirst();
 if(pending)throw new WorkflowError(NEW_BUSINESS_PENDING,409,'REQUEST_PENDING');
 const owner=await trx.selectFrom('crmAccounts').select('assignedUserEmail').where('id','=',accountId).executeTakeFirstOrThrow();
 const row=await trx.insertInto('crmBusinessRequests').values({accountId,requesterEmail:actor.email,kind:'new_business',ownerAtRequest:owner.assignedUserEmail,requestKey,
  newBusiness:sql`${JSON.stringify({...business,...(reason?.trim()?{reason:reason.trim()}:{})})}::text::jsonb`}).returning(['id','status']).executeTakeFirstOrThrow();
 return {id:String(row.id),status:row.status,created:true};
}

/** Draft stored on a `new_business` request (validated again: it is the input of a business creation). */
export function requestDraft({request}:{request:{newBusiness:unknown}}):NewBusinessDraft {
 const parsed=storedNewBusinessSchema.safeParse(request.newBusiness);
 if(!parsed.success)throw new WorkflowError('El pedido no tiene los datos del negocio a crear.',409,'REQUEST_INVALID');
 const {reason:_reason,...draft}=parsed.data;
 return draft;
}

/** The seller's «¿Por qué es otro negocio?», if she wrote one. */
function requestReason({request}:{request:{newBusiness:unknown}}):string|null {
 const parsed=storedNewBusinessSchema.safeParse(request.newBusiness);
 return parsed.success?parsed.data.reason??null:null;
}

/**
 * Admin approval of a `new_business` request: the business is created for the requester (responsible, verified) with
 * `confirmDuplicate`, through the same `createAccount` as «Agregar negocio»; the request is approved and the requester gets
 * `request_decided` with a link to it.
 */
async function approveNewBusinessRequest(trx:Trx,{actor,request}:{actor:Actor&{id:number};request:{id:string|number;accountId:string|number;requesterEmail:string;requestKey:string|null;newBusiness:unknown}}):Promise<{status:'approved';message:null;accountIds:string[]}> {
 const draft=requestDraft({request});
 const requester=await trx.selectFrom('users').select(['deactivatedAt']).where('email','=',request.requesterEmail).executeTakeFirst();
 if(!requester||requester.deactivatedAt)throw new WorkflowError('Quien pidió el negocio ya no está activo.',409,'REQUESTER_INACTIVE');
 // Owner decision 2026-12-02: the businesses it was confused with stop showing as its duplicates. The request stores the blocker; the
 // other blocking matches found now (before the new business exists) are added.
 const {candidates}=await findSimilarBusinesses(trx,{name:draft.nombre,phones:[draft.telefono,draft.whatsapp],instagram:draft.perfilInstagram,city:draft.ciudad,actor});
 const confused=[String(request.accountId),...candidates.filter(candidate=>isBlockingDuplicate({candidate,city:draft.ciudad})).map(candidate=>candidate.id)];
 const created=await createAccount(trx,actor,{action:'account_save',nombre:draft.nombre,rubro:draft.rubro,ciudad:draft.ciudad,telefono:draft.telefono??null,whatsapp:draft.whatsapp??null,perfilInstagram:draft.perfilInstagram??null,
  ...(draft.personName?{personName:draft.personName,...(draft.personRole?{personRole:draft.personRole}:{})}:{}),
  assignedUserEmail:request.requesterEmail,confirmDuplicate:true,...(request.requestKey?{requestKey:request.requestKey}:{})});
 await markNotDuplicates(trx,{accountId:String(created.id),otherIds:confused,source:'new_business_request',reason:requestReason({request}),actor});
 await trx.updateTable('crmBusinessRequests').set({status:'approved',decidedByEmail:actor.email,decidedAt:sql`now()`}).where('id','=',String(request.id)).execute();
 await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:created.id,link:`/accounts/${created.id}`,title:`Se creó ${draft.nombre}`,body:`${businessCode(created.id)} ya está a tu nombre.`});
 return {status:'approved',message:null,accountIds:[created.id]};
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
 * `request_decided`. When it no longer applies (already the requester's, trashed or merged) the request is cancelled instead. A
 * `new_business` request creates the business for the requester instead (`approveNewBusinessRequest`).
 */
export async function approveBusinessRequest(trx:Trx,{actor,requestId}:{actor:Actor&{id:number};requestId:string}):Promise<{status:'approved'|'cancelled';message:string|null;accountIds:string[]}> {
 const request=await lockPendingRequest(trx,{requestId});
 if(request.kind==='new_business')return approveNewBusinessRequest(trx,{actor,request});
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
 await trx.updateTable('crmBusinessRequests').set({status:'cancelled',decidedByEmail:actor.email,decidedAt:sql`now()`,decisionReason:'Se aprobó otro pedido de este negocio'}).where('accountId','=',String(account.id)).where('kind','!=','new_business').where('status','=','pending').where('id','!=',requestId).execute();
 const codes=moved.map(row=>businessCode(row.id)).join(' + ');
 await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:String(account.id),link:`/accounts/${account.id}`,title:`Te pasaron ${account.nombre}`,body:moved.length>1?`Se movieron juntos: ${codes}.`:`${businessCode(account.id)} ya está a tu nombre.`});
 return {status:'approved',message:null,accountIds:moved.map(row=>String(row.id))};
}

/** Admin rejection with an optional reason; the requester gets `request_decided`. Nothing changes responsible. */
export async function rejectBusinessRequest(trx:Trx,{actor,requestId,reason}:{actor:Actor;requestId:string;reason?:string|null}):Promise<void> {
 const request=await lockPendingRequest(trx,{requestId});
 const account=await trx.selectFrom('crmAccounts').select(['id','nombre']).where('id','=',String(request.accountId)).executeTakeFirstOrThrow();
 await trx.updateTable('crmBusinessRequests').set({status:'rejected',decidedByEmail:actor.email,decidedAt:sql`now()`,decisionReason:reason?.trim()||null}).where('id','=',requestId).execute();
 const why=reason?.trim()?`Motivo: ${reason.trim()}`:null;
 if(request.kind==='new_business'){
  // The seller already saw the blocking business (name, code, city) on «Agregar negocio»; its responsible is never named.
  const draft=requestDraft({request});
  await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:String(account.id),link:null,title:`No se creó ${draft.nombre}`,body:why??`Un admin revisó el pedido: es el mismo negocio que ${account.nombre} (${businessCode(account.id)}).`});
  return;
 }
 await createNotice(trx,{userEmail:request.requesterEmail,kind:'request_decided',accountId:String(account.id),link:null,title:`No te pasaron ${account.nombre}`,body:why??'Un admin rechazó el pedido.'});
}
