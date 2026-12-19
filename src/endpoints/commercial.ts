import {sql,type Transaction} from "kysely";
import {z} from "zod";
import {db} from "../helpers/db";
import type {DB} from "../helpers/schema";
import {getServerUserSession} from "../helpers/getServerUserSession";
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from "../helpers/workAudit";
import {assertActiveAssignee} from '../helpers/activeAssignee';
import {CrmForbidden,isOwnBusiness,assertAccountNoteWritable,assertAccountViewable,assertAccountWritable,assertBusinessVisible,assertCanRecordDoNotContact,expectedRequestKind,isForeignReadOnly,lockAccounts} from '../helpers/crmPermissions';
import {canonicalInstagramProfile,INSTAGRAM_PROFILE_INVALID} from '../helpers/instagramChat';
import {accountExtraFields} from '../helpers/dataNormalization';
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import {updateBusinessFields} from '../helpers/updateBusinessFields';
import {normalizeClassifications,setAccountClassifications,type AccountClassification} from '../helpers/accountClassification';
import {loadSellerGroups,groupSellerState,linkAccounts,unlinkAccount} from '../helpers/accountSellerGroups';
import {accountFamily,resolveAccount} from '../helpers/accountIdentity';
import {cancelPendingTasksForDnc} from '../helpers/recontactTask';
import {businessCode,cancelTasksOfKinds,dayText,effectiveOwnerEmail,setStateChangeOrigin,trashBusinessCleanup,restoreBusinessTasks,type AccountRow} from '../helpers/businessWorkflow';
import {endReferral,referBusiness,switchReferralMode} from '../helpers/businessReferral';
import {saleMarkerEmailSql} from '../helpers/saleMarker';
import {editDuplicateBlock,findSimilarBusinesses} from '../helpers/businessDuplicates';
import {duplicateFieldKey,duplicateRelation,type DuplicateCandidate} from '../helpers/businessDuplicateMatch';
import {localDay} from '../helpers/workDates';
import {WorkflowError,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {findNewDncBlocker,findNewDncMatches,findDncPhoneBusinessesForPeople,DNC_DUPLICATE_MESSAGE,INSTAGRAM_SHARED} from './business_duplicate_check';
import {loadNotDuplicatePairs,notDuplicatePairKey} from '../helpers/businessNotDuplicates';
import {commercialQuery,commercialMutation,type BusinessTask,type CommercialDetail,type CommercialMutation,type CommercialResult} from "./commercial.schema";

type Trx=Transaction<DB>;
/** Who writes. `via:'mcp'` marks a write made through the assistant (spec 112 D8); it is copied into the journal metadata. */
type Actor={id:number;email:string;displayName:string;role:'admin'|'user';via?:'mcp'};
const nullable=(v:string|null|undefined)=>v?.trim()||null;
const checkEmail=(next:string|null|undefined,previous?:string|null)=>{if(next&&next!==previous&&!z.string().email().safeParse(next).success)throw new WorkflowError("Email inválido.",400);};
const json=(value:unknown)=>JSON.parse(JSON.stringify(value));
const can=(check:()=>void)=>{try{check();return true;}catch{return false;}};
/** Result of the automatic tasks cancelled when an admin archives a business. */
export const ARCHIVED_TASK_RESULT='Se canceló porque el negocio se archivó';

/** GET /_api/commercial?accountId=. Auth: session. Permission: `assertBusinessVisible` (a seller reads every live business, writes only her own; `access` says so). */
/** B-1: user emails on a business a seller may see: only their own, except the responsible (owner decision 2026-12-19, option A: a seller sees who has any business). The business's own `email` is contact data and stays. */
export function withVisibleEmails<T extends {assignedUserEmail:string|null;referredOriginalOwnerEmail:string|null;verifiedByEmail:string|null;deletedByEmail:string|null}>({account,viewer}:{account:T;viewer:{email:string;role:'admin'|'user'}}):T {
 if(viewer.role==='admin')return account;
 const own=(email:string|null)=>email===viewer.email?email:null;
 return {...account,referredOriginalOwnerEmail:own(account.referredOriginalOwnerEmail),verifiedByEmail:own(account.verifiedByEmail),deletedByEmail:own(account.deletedByEmail)};
}

/**
 * Smoke 3 m4/m7: what the seller's no-access screen needs about a business that is not hers. `responsibleIsAdmin` (never the admin's
 * name), `handedOverByMe` (she passed it to the admin) and `requestPending` (she already asked for it). No other person is named.
 */
export async function sellerAccessFacts({account,user}:{account:AccountRow;user:{email:string}}):Promise<{responsibleIsAdmin:boolean;handedOverByMe:boolean;requestPending:boolean}> {
  const [responsible,pending]=await Promise.all([
    account.assignedUserEmail?db.selectFrom('users').select('role').where(sql<boolean>`lower(email)=lower(${account.assignedUserEmail})`).executeTakeFirst():Promise.resolve(undefined),
    db.selectFrom('crmBusinessRequests').select('id').where('accountId','=',String(account.id)).where('requesterEmail','=',user.email).where('status','=','pending').executeTakeFirst(),
  ]);
  const me=user.email.toLowerCase();
  return {responsibleIsAdmin:responsible?.role==='admin',handedOverByMe:!!account.referredToLeandro&&account.referralMode==='handover'&&(account.referredOriginalOwnerEmail??'').toLowerCase()===me,requestPending:!!pending};
}

export async function get(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const input=commercialQuery.parse(queryParams(request));
    const accountId=await resolveAccount(db,input.accountId);
    const account=await db.selectFrom("crmAccounts").selectAll().where("id","=",accountId).executeTakeFirstOrThrow();
    const foreign=isForeignReadOnly(user,account),facts=foreign?await sellerAccessFacts({account,user}):null;
    assertBusinessVisible(user,account,facts??{});
    const today=localDay();
    const [contacts,classifications,groups,tasks,pendingSale,pendingReport,assigned,users]=await Promise.all([
      db.selectFrom("crmContacts").selectAll().where("deletedAt","is",null).where("accountId","=",accountId).orderBy("isPrimary","desc").orderBy("name").execute(),
      db.selectFrom('crmAccountClassifications as c').leftJoin('crmVerticals as v','v.name','c.tipo').select(['c.tipo','c.subtipo']).where('c.accountId','=',accountId).orderBy('v.sortOrder').orderBy('c.tipo').orderBy(sql`c.subtipo nulls first`).orderBy('c.id').execute(),
      loadSellerGroups({trx:db,accountIds:[accountId]}),
      db.selectFrom('crmTasks').select(['id','title','dueDate','dueAt','kind','origin','assignedUserEmail']).where('accountId','in',await accountFamily(db,accountId)).where('status','=','pending').where('deletedAt','is',null).orderBy('dueDate').orderBy(sql`due_at NULLS LAST`).orderBy('id').limit(50).execute(),
      db.selectFrom('crmAccountSales as s').select(['s.id','s.soldAt','s.sellerEmail','s.previousStatus']).select(saleMarkerEmailSql().as('markedByEmail')).where('s.accountId','=',accountId).where('s.status','=','pending').executeTakeFirst(),
      db.selectFrom('crmAccountReports').select(['id','createdAt','reporterEmail']).where('accountId','=',accountId).where('status','=','pending').orderBy('id').executeTakeFirst(),
      sql<{at:Date}>`SELECT created_at AS at FROM crm_commercial_journal WHERE account_id=${accountId} AND action='account_updated' AND jsonb_typeof(metadata->'after')='object'
        AND coalesce(metadata->'before'->>'assignedUserEmail','') IS DISTINCT FROM coalesce(metadata->'after'->>'assignedUserEmail','') ORDER BY id DESC LIMIT 1`.execute(db),
      user.role==='admin'?db.selectFrom('users').select(['email','displayName','role']).where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('displayName').execute():Promise.resolve([]),
    ]);
    const emails=[...new Set([account.assignedUserEmail,...tasks.map(t=>t.assignedUserEmail),pendingSale?.sellerEmail,pendingReport?.reporterEmail].filter((e):e is string=>!!e))];
    const people=new Map((emails.length?await db.selectFrom('users').select(['email','displayName','role']).where('email','in',emails).execute():[]).map(u=>[u.email,u]));
    /** Admin names never reach a seller (the §Historia rule applied to the whole detail), not even as responsible of a referred business. */
    // B-1: task assignees, sale and report authors: a seller sees only their own name. The business responsible is named for everyone (option A, 2026-12-19).
    const responsibleName=(()=>{const u=account.assignedUserEmail?people.get(account.assignedUserEmail):undefined;return u?u.displayName:null;})();
    const nameOf=(email:string|null|undefined)=>{const u=email?people.get(email):undefined;return u&&(user.role==='admin'||u.email===user.email)?u.displayName:null;};
    const [group]=groups;
    const dncPhones=await findDncPhoneBusinessesForPeople(db,contacts.map(c=>({id:c.id,phone:c.phone})),accountId);
    // Spec 113: «En prueba hasta el …» reads the trial of the confirmed Hospeda links (the latest end when there are several).
    const trial=account.status==='trial'?await db.selectFrom('hospedaLinks as l').innerJoin('hospedaClients as c',join=>join.onRef('c.userId','=','l.userId').onRef('c.vertical','=','l.vertical'))
      .select('c.trialEndsAt').where('l.accountId','=',accountId).where('l.status','=','confirmed').where('c.trialStatus','=','active').where('c.trialEndsAt','is not',null).orderBy('c.trialEndsAt','desc').executeTakeFirst():undefined;
    const nextTasks:BusinessTask[]=tasks.map(t=>{const due=dayText(t.dueDate);return {id:String(t.id),title:t.title,dueDate:due,dueAt:t.dueAt,kind:t.kind,origin:t.origin,assigneeName:nameOf(t.assignedUserEmail),mine:t.assignedUserEmail===user.email,overdue:due<today};});
    const writable=can(()=>assertAccountWritable(user,account));
    const detail:CommercialDetail={
      account:{...withVisibleEmails({account,viewer:user}),code:businessCode(account.id),classifications,hasResponsible:!!account.assignedUserEmail,responsibleIsAdmin:people.get(account.assignedUserEmail??'')?.role==='admin',responsibleName,assignedSince:assigned.rows[0]?.at??account.createdAt,verified:!!account.verifiedAt},
      contacts:contacts.map(c=>({...c,dncPhoneBusinesses:dncPhones.get(String(c.id))??[]})),
      sellerGroup:group?{id:group.groupId,state:groupSellerState({members:group.members}).state,members:group.members.map(m=>{const open=can(()=>assertBusinessVisible(user,m));return {id:m.id,code:businessCode(m.id),name:open?m.nombre:'negocio de otro vendedor',city:open?m.ciudad:null,status:open?m.status:null,archived:!!m.archivedAt,deleted:!!m.deletedAt,merged:!!m.mergedIntoId,canOpen:open};})}:null,
      users,nextTasks,
      /** Smoke 3 m6: the URL id was merged into this business; the record moves to the target and says so. */mergedFrom:accountId!==input.accountId?{id:input.accountId,code:businessCode(input.accountId)}:null,
      pendingSale:pendingSale?{id:String(pendingSale.id),soldAt:pendingSale.soldAt,sellerName:nameOf(pendingSale.sellerEmail),previousStatus:pendingSale.previousStatus,mine:(pendingSale.sellerEmail??'').toLowerCase()===user.email.toLowerCase(),markedByMe:!pendingSale.markedByEmail||pendingSale.markedByEmail.toLowerCase()===user.email.toLowerCase()}:null,
      pendingReport:pendingReport?{id:String(pendingReport.id),createdAt:pendingReport.createdAt,reporterName:nameOf(pendingReport.reporterEmail)}:null,
      access:facts?{readOnly:true,unassigned:!account.assignedUserEmail,requestKind:account.doNotContact?null:expectedRequestKind({account}),...facts}:null,
      canEditContactData:writable,canModify:writable,canAddNote:can(()=>assertAccountNoteWritable(user,account)),
      trialEndsAt:trial?.trialEndsAt??null,
    };
    return jsonResponse(detail);
  }catch(e){return errorJson(e);}
}

type AccountSave=Extract<CommercialMutation,{action:'account_save'}>;
const journal=async(trx:Trx,user:Actor,{accountId,action,before,after,contactId=null,extra={}}:{accountId:string;action:string;before:unknown;after:unknown;contactId?:string|null;extra?:Record<string,unknown>})=>{
  await trx.insertInto("crmCommercialJournal").values({accountId,contactId,action,actorEmail:user.email,actorName:user.displayName,metadata:json({before,after,...extra,...(user.via?{via:user.via}:{})})}).execute();
};
/** Classifications to store: the explicit list, or the «Rubro» (+ subtipo) replacing the pairs of that rubro. Null: unchanged. */
const nextClassifications=(input:AccountSave,current:readonly AccountClassification[]):AccountClassification[]|null=>{
  if(input.classifications!==undefined)return normalizeClassifications({pairs:input.classifications});
  if(!input.rubro)return null;
  return normalizeClassifications({pairs:[{tipo:input.rubro,subtipo:nullable(input.subtipo)},...current.filter(pair=>pair.tipo!==input.rubro)]});
};
/** Business columns sent in the body; omitted ones stay unchanged. */
const sentFields=(input:AccountSave):Record<string,string|null>=>{
  const keys=['ciudad','telefono','email','sitioWeb','urlGmap','perfilInstagram','perfilFacebook','perfilAirbnb','perfilBooking','perfilTurismoEntreRios','perfilMercadoLibre',...accountExtraFields.filter(f=>f!=='verifiedOn')];
  const record=input as unknown as Record<string,string|null|undefined>;
  return Object.fromEntries(keys.filter(k=>record[k]!==undefined).map(k=>[k,nullable(record[k])]));
};

/**
 * «Agregar negocio» (spec 111 HU-02): rubro required, responsible = actor, verified, similarity check repeated on the server, idempotent by
 * `requestKey`. Also used by the admin approval of a «Es otro negocio» request (`businessRequests.ts`), with `confirmDuplicate` and the
 * requester as responsible.
 */
export async function createAccount(trx:Trx,user:Actor,input:AccountSave):Promise<CommercialResult> {
  if(input.requestKey){
    // Two concurrent attempts with the same key: the second waits for the first to commit and then finds its journal row.
    await sql`SELECT pg_advisory_xact_lock(hashtext(${input.requestKey}))`.execute(trx);
    const previous=(await sql<{accountId:string;actorEmail:string|null}>`SELECT account_id,actor_email FROM crm_commercial_journal WHERE action='account_created' AND metadata->>'requestKey'=${input.requestKey} ORDER BY id LIMIT 1`.execute(trx)).rows[0];
    if(previous){if(previous.actorEmail!==user.email)throw new WorkflowError('Ese intento ya se usó para otro negocio.',409,'REQUEST_KEY_REUSED');return {id:String(previous.accountId),created:false};}
  }
  const pairs=nextClassifications(input,[]);
  if(!pairs?.length)throw new WorkflowError('Elegí el rubro del negocio.',400,'RUBRO_REQUIRED');
  const requested=input.assignedUserEmail===undefined?user.email:nullable(input.assignedUserEmail);
  if(user.role!=='admin'&&requested!==user.email)throw new CrmForbidden('Solo un administrador puede elegir otro responsable.');
  await assertActiveAssignee(trx,{next:requested,previous:null});
  const fields=sentFields(input);
  checkEmail(fields.email);
  if(fields.perfilInstagram){const profile=canonicalInstagramProfile(fields.perfilInstagram);if(!profile)throw new WorkflowError(INSTAGRAM_PROFILE_INVALID,400);fields.perfilInstagram=profile;}
  // Reviews of 334c7880 and 497e30c9: for a seller, the rows that are not her own active contactable business are read by exact keys (capped, failing closed), so `confirmable` holds.
  const {candidates,block}=await findSimilarBusinesses(trx,{name:input.nombre,phones:[fields.telefono,fields.whatsapp],instagram:fields.perfilInstagram,email:fields.email,city:fields.ciudad,actor:user,...(user.role==='admin'?{}:{conflicts:'not_own' as const})});
  // Owner decision «opción 4»: an admin may always confirm; a seller only when every blocker is her own active business (`block.confirmable`).
  if(block.blocked&&!(input.confirmDuplicate&&(user.role==='admin'||block.confirmable)))throw new WorkflowError(block.blockReason??'Ya existe un negocio parecido.',409,'DUPLICATE_BLOCKED',{candidates,requestable:block.requestable,confirmable:block.confirmable});
  if(await findNewDncBlocker(trx,{after:{nombre:input.nombre,ciudad:fields.ciudad??null,telefono:fields.telefono??null,email:fields.email??null,whatsapp:fields.whatsapp??null,perfilInstagram:fields.perfilInstagram??null}}))throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
  const row=await trx.insertInto("crmAccounts").values({...fields,nombre:input.nombre,assignedUserEmail:requested,verifiedAt:sql<Date>`now()`,verifiedByEmail:user.email,updatedAt:new Date()}).returning('id').executeTakeFirstOrThrow();
  const accountId=String(row.id);
  await setAccountClassifications({trx,accountId,pairs,actor:user,reason:'account_save'});
  const saved=await trx.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirstOrThrow();
  await journal(trx,user,{accountId,action:'account_created',before:null,after:saved,extra:input.requestKey?{requestKey:input.requestKey}:{}});
  if(input.personName){// «Con quién hablaste»: becomes the primary person in the same transaction.
    const contact=await trx.insertInto("crmContacts").values({accountId,name:input.personName,position:nullable(input.personRole),isPrimary:true,updatedAt:new Date()}).returningAll().executeTakeFirstOrThrow();
    await journal(trx,user,{accountId,action:'contact_created',before:null,after:contact,contactId:String(contact.id)});
  }
  return {id:accountId,created:true};
}

/** A No contactar business the legacy guard found by a shared phone, WhatsApp or Instagram, as a warned candidate of the record edit. */
const dncCandidate=({account,reasons,actor}:{account:AccountRow;reasons:readonly string[];actor:Actor}):DuplicateCandidate=>({
  id:String(account.id),code:`H${account.id}`,name:account.nombre,city:account.ciudad,score:100,nameMatch:false,doNotContact:true,via:'business',
  relation:duplicateRelation({assignedUserEmail:account.assignedUserEmail,archived:!!account.archivedAt,actorEmail:actor.email}),
  reason:reasons.includes('WhatsApp compartido')&&!reasons.includes('Teléfono compartido')?'whatsapp':reasons.includes(INSTAGRAM_SHARED)&&!reasons.includes('Teléfono compartido')?'instagram':'phone',
});
/**
 * «Editar» of the Datos tab: owner or admin; only the admin changes the responsible (linked seller groups move together).
 * `dncConfirmable:false` (spec 112, MCP) makes a No contactar match by phone, WhatsApp, Instagram or email never confirmable, for an admin too.
 */
export async function editAccount(trx:Trx,user:Actor,input:AccountSave&{id:string},{dncConfirmable=true}:{dncConfirmable?:boolean}={}):Promise<CommercialResult> {
  const existing=await lockedAccount(trx,input.id);
  assertAccountWritable(user,existing);
  if(input.personName||input.personRole)throw new WorkflowError("Las personas de un negocio existente se agregan desde su ficha.",400);
  const requested=input.assignedUserEmail===undefined?undefined:nullable(input.assignedUserEmail);
  const changesResponsible=requested!==undefined&&requested!==effectiveOwnerEmail(existing);
  if(changesResponsible&&user.role!=='admin')throw new CrmForbidden("Solo un administrador puede modificar el responsable.");
  const fields=sentFields(input);
  checkEmail(fields.email,existing.email);
  const pick=(key:'ciudad'|'telefono'|'email'|'whatsapp'|'perfilInstagram')=>fields[key]===undefined?existing[key]:fields[key]??null;
  // Owner decision «opción 4»: a changed phone, WhatsApp, email or Instagram equal to another live business asks for a confirmation
  // (`confirmDuplicate`) and is then saved, for sellers too; a No contactar match refuses a seller (only an admin confirms it).
  // Review of bc0f83ee: «changed» compares normalized values (email without case, phone digits, Instagram username), so reformatting is not a change.
  const changed=(key:'telefono'|'email'|'whatsapp'|'perfilInstagram')=>{const next=pick(key)?.trim()||null;return next&&duplicateFieldKey({key,value:next})!==duplicateFieldKey({key,value:existing[key]})?next:null;};
  const probe={phones:[changed('telefono'),changed('whatsapp')],email:changed('email'),instagram:changed('perfilInstagram')};
  // No contactar guard with the new values (name+city, phones, Instagram). A name+city match always refuses, for admins too. A contact
  // match is one more warned candidate below, so nobody (an admin included) confirms without having been shown it.
  const dncMatches=await findNewDncMatches(trx,{after:{nombre:input.nombre,ciudad:pick('ciudad'),telefono:pick('telefono'),email:pick('email'),whatsapp:pick('whatsapp'),perfilInstagram:pick('perfilInstagram')},before:existing,excludeId:input.id});
  if(dncMatches.some(m=>m.byName))throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
  const dncContact=dncMatches.map(m=>dncCandidate({account:m.account,reasons:m.reasons,actor:user}));
  if(probe.phones.some(Boolean)||probe.email||probe.instagram||dncContact.length){
    // Reviews of 334c7880 and 497e30c9: `conflicts:'dnc'` reads the No contactar rows of the changed values by exact keys (persons included), capped and failing closed.
    const {candidates,conflictsTruncated}=await findSimilarBusinesses(trx,{...probe,city:pick('ciudad'),actor:user,excludeId:String(input.id),conflicts:'dnc'});
    const all=[...dncContact,...candidates];
    const reviewed=all.length?await loadNotDuplicatePairs(trx):new Set<string>();
    const reviewedIds=new Set(all.filter(c=>reviewed.has(notDuplicatePairKey(input.id,c.id))).map(c=>c.id));
    const dup=editDuplicateBlock({candidates:all,accountId:input.id,admin:user.role==='admin',dncConfirmable,reviewedIds,failClosed:!!conflictsTruncated});
    if(dup.blocked&&!(dup.confirmable&&input.confirmDuplicate))throw new WorkflowError(dup.blockReason!,409,'DUPLICATE_BLOCKED',{candidates:dup.candidates,requestable:false,confirmable:dup.confirmable});
  }
  await trx.updateTable('crmAccounts').set({...fields,nombre:input.nombre,updatedAt:new Date()}).where('id','=',input.id).execute();
  const current=await trx.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',input.id).orderBy('id').execute();
  const pairs=nextClassifications(input,current);
  if(pairs)await setAccountClassifications({trx,accountId:input.id,pairs,actor:user,reason:'account_save'});
  const saved=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.id).executeTakeFirstOrThrow();
  await journal(trx,user,{accountId:input.id,action:'account_updated',before:existing,after:saved});
  if(changesResponsible)await updateBusinessFields(trx,[input.id],{assignedUserEmail:requested??null},user);
  return {id:input.id};
}

type ContactSave=Extract<CommercialMutation,{action:'contact_save'}>;
/** «Guardar» of a person of the business (owner or admin). `isPrimary` unmarks the previous primary person, journaled. */
export async function saveContact(trx:Trx,user:Actor,input:ContactSave):Promise<CommercialResult> {
  const account=await lockedAccount(trx,input.accountId);
  assertAccountWritable(user,account);
  const old=input.id?await trx.selectFrom("crmContacts").selectAll().where("id","=",input.id).where("accountId","=",input.accountId).where("deletedAt","is",null).executeTakeFirst():null;
  if(input.id&&!old)throw new WorkflowError('Esa persona ya no está en el negocio.',404);
  checkEmail(input.email,old?.email);
  if(input.isPrimary){
    const previous=await trx.selectFrom("crmContacts").selectAll().where("accountId","=",input.accountId).where("isPrimary","=",true).where("deletedAt","is",null).execute();
    await trx.updateTable("crmContacts").set({isPrimary:false,updatedAt:new Date()}).where("accountId","=",input.accountId).where("isPrimary","=",true).execute();
    for(const c of previous)if(String(c.id)!==input.id)await journal(trx,user,{accountId:input.accountId,action:"contact_primary_changed",before:c,after:{...c,isPrimary:false},contactId:String(c.id)});
  }
  const fields={accountId:input.accountId,name:input.name,position:nullable(input.position),phone:nullable(input.phone),email:nullable(input.email),preferredChannel:nullable(input.preferredChannel),isPrimary:input.isPrimary,notes:nullable(input.notes),updatedAt:new Date()};
  const row=old?await trx.updateTable("crmContacts").set(fields).where("id","=",input.id!).returningAll().executeTakeFirstOrThrow():await trx.insertInto("crmContacts").values(fields).returningAll().executeTakeFirstOrThrow();
  await journal(trx,user,{accountId:input.accountId,action:old?"contact_updated":"contact_created",before:old,after:input.personPhoneDncAcknowledged?{...row,personPhoneDncAcknowledged:true}:row,contactId:String(row.id)});
  return {id:String(row.id)};
}

/** Locks and reads one business; 404 when it does not exist. */
async function lockedAccount(trx:Trx,accountId:string):Promise<AccountRow>{
  await lockAccounts(trx,[accountId]);
  const account=await trx.selectFrom("crmAccounts").selectAll().where("id","=",accountId).executeTakeFirst();
  if(!account)throw new WorkflowError('El negocio ya no existe.',404);
  return account;
}

/** Messages of the seller-group helpers, which throw bare codes. */
const groupErrors:Readonly<Record<string,{message:string;status:400|409}>>={GROUP_LIMIT:{message:'El grupo no puede superar los 10 negocios.',status:400},SELLER_REQUIRED:{message:'Elegí con qué vendedor quedan.',status:409},NEGOCIO_FUSIONADO:{message:'No se puede vincular un negocio fusionado.',status:409},GROUP_CHANGED:{message:'Los datos cambiaron. Recargá la ficha e intentá de nuevo.',status:409}};

/** POST /_api/commercial. Auth: session. Every write checks permissions and No contactar on the server (spec 111 §Matriz de permisos). */
export async function post(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const input=commercialMutation.parse(await parseBody(request));
    const result=await db.transaction().execute(async (trx):Promise<CommercialResult>=>{
      await setWorkActor(trx,user);
      const adminOnly=(message:string)=>{if(user.role!=='admin')throw new CrmForbidden(message);};
      switch(input.action){
        case 'account_save':return input.id?editAccount(trx,user,{...input,id:input.id}):createAccount(trx,user,input);
        case 'account_link':{
          adminOnly('Solo un administrador puede vincular negocios.');
          if(input.sellerEmail)await assertActiveAssignee(trx,{next:input.sellerEmail,previous:null});
          const linked=await linkAccounts({trx,accountIds:input.accountIds,sellerEmail:input.sellerEmail??null,actor:{email:user.email,displayName:user.displayName},note:input.note});
          return {id:linked.accountIds[0]!};
        }
        case 'account_unlink':
          adminOnly('Solo un administrador puede desvincular negocios.');
          await unlinkAccount({trx,accountId:input.accountId,actor:{email:user.email,displayName:user.displayName},reason:input.reason});
          return {id:input.accountId};
        case 'account_trash':{
          adminOnly('Solo un administrador puede mandar negocios a la papelera o restaurarlos.');
          const ids=[...new Set(input.accountIds)];
          await lockAccounts(trx,ids);
          const accounts=await trx.selectFrom("crmAccounts").selectAll().where("id","in",ids).orderBy("id").execute();
          if(accounts.length!==ids.length)throw new WorkflowError("Algún negocio ya no existe. Actualizá la selección.",404);
          for(const account of accounts){
            if(account.mergedIntoId)throw new WorkflowError("No se puede eliminar un negocio fusionado.",409);
            if(Boolean(account.deletedAt)===input.deleted)continue;
            // Before the trash mark: a trashed business accepts no further writes on its tasks.
            if(input.deleted)await trashBusinessCleanup(trx,{accountId:String(account.id),actorEmail:user.email});
            const after=await trx.updateTable("crmAccounts").set({deletedAt:input.deleted?sql`now()`:null,deletedByEmail:input.deleted?user.email:null,deletionReason:input.deleted?input.reason:null,updatedAt:new Date()}).where("id","=",String(account.id)).returningAll().executeTakeFirstOrThrow();
            // Restoring reopens the tasks the trash cancelled (after the mark is gone: a trashed business accepts no task writes).
            if(!input.deleted&&account.deletedAt)await restoreBusinessTasks(trx,{accountId:String(account.id),trashedAt:account.deletedAt,responsibleEmail:account.assignedUserEmail});
            await journal(trx,user,{accountId:String(account.id),action:input.deleted?"account_deleted":"account_restored",before:account,after:{...after,reason:input.reason}});
          }
          return {id:ids[0]!};
        }
        case 'account_archive':{
          adminOnly(input.archived?'Solo un administrador puede archivar negocios.':'Solo un administrador puede desarchivar negocios.');
          const account=await lockedAccount(trx,input.accountId);
          if(account.deletedAt||account.mergedIntoId)throw new WorkflowError('Restaurá el negocio antes de archivarlo.',409);
          if(Boolean(account.archivedAt)===input.archived)return {id:input.accountId};
          // An archived business is not worked: its pending automatic contact tasks stop (the sale follow-up and manual tasks stay).
          if(input.archived)await cancelTasksOfKinds(trx,{accountId:input.accountId,kinds:['next_contact','retake','trial_ended'],result:ARCHIVED_TASK_RESULT});
          const after=await trx.updateTable("crmAccounts").set({archivedAt:input.archived?new Date():null,updatedAt:new Date()}).where("id","=",input.accountId).returningAll().executeTakeFirstOrThrow();
          await journal(trx,user,{accountId:input.accountId,action:input.archived?"account_archived":"account_unarchived",before:account,after:{...after,reason:input.reason}});
          return {id:input.accountId};
        }
        case 'contact_delete':{
          const account=await lockedAccount(trx,input.accountId);
          assertAccountWritable(user,account);
          const old=await trx.selectFrom("crmContacts").selectAll().where("id","=",input.id).where("accountId","=",input.accountId).where("deletedAt","is",null).executeTakeFirst();
          if(!old)throw new WorkflowError('Esa persona ya no está en el negocio.',404);
          const after=await trx.updateTable("crmContacts").set({deletedAt:new Date(),isPrimary:false,updatedAt:new Date()}).where("id","=",input.id).returningAll().executeTakeFirstOrThrow();
          await journal(trx,user,{accountId:input.accountId,action:"contact_deleted",before:old,after,contactId:input.id});
          return {id:input.id};
        }
        case 'contact_save':return saveContact(trx,user,input);
        case 'refer':{// «Derivar al admin» (whoever may write the business, in the mode she chose) and its end (admin: close help / give back).
          const account=await lockedAccount(trx,input.accountId);
          if(input.referred){assertAccountWritable(user,account);await referBusiness(trx,{account,mode:input.mode??'help',note:input.note,actor:user});return {id:input.accountId};}
          adminOnly('Solo un administrador puede quitar la derivación.');
          assertAccountViewable(user,account);
          await endReferral(trx,{account,actor:user});
          return {id:input.accountId};
        }
        case 'referral_mode':{
          adminOnly('Solo un administrador puede cambiar cómo está derivado un negocio.');
          const account=await lockedAccount(trx,input.accountId);
          assertAccountViewable(user,account);
          await switchReferralMode(trx,{account,mode:input.mode,actor:user});
          return {id:input.accountId};
        }
        case 'dnc_record':{
          const account=await lockedAccount(trx,input.accountId);
          if(account.deletedAt||account.mergedIntoId)throw new WorkflowError('Ese negocio ya no está disponible.',409);
          assertCanRecordDoNotContact(user,account);
          if(account.doNotContact)return {id:input.accountId};
          if(account.archivedAt&&user.role!=='admin')throw new CrmForbidden('El negocio está archivado. Pedile a un administrador que lo desarchive.');
          await setStateChangeOrigin(trx,{origin:'manual',cause:input.reason});
          await trx.updateTable('crmAccounts').set({doNotContact:true,updatedAt:new Date()}).where('id','=',input.accountId).execute();
          await cancelPendingTasksForDnc(trx,{accountId:input.accountId});
          return {id:input.accountId};
        }
        case 'dnc_clear':{// The state trigger journals it as `contact_policy` with the reason as cause; cancelled tasks are not restored.
          adminOnly('Solo un administrador puede quitar «No contactar».');
          const account=await lockedAccount(trx,input.accountId);
          if(account.deletedAt||account.mergedIntoId)throw new WorkflowError('Ese negocio ya no está disponible.',409);
          if(!account.doNotContact)return {id:input.accountId};
          await setStateChangeOrigin(trx,{origin:'manual',cause:input.reason});
          await trx.updateTable('crmAccounts').set({doNotContact:false,updatedAt:new Date()}).where('id','=',input.accountId).execute();
          return {id:input.accountId};
        }
      }
    });
    return jsonResponse(result);
  }catch(e){
    const known=e instanceof Error?groupErrors[e.message]:undefined;
    if(known)return jsonResponse({error:known.message},known.status);
    if(e&&typeof e==='object'&&'constraint'in e&&(e as {constraint?:string}).constraint==='crm_account_seller_group_members_one_group')return jsonResponse({error:'Los negocios ya están vinculados. Recargá la ficha e intentá de nuevo.'},409);
    return errorJson(e);
  }
}
