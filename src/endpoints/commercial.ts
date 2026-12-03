import {sql,type Transaction} from "kysely";
import {z} from "zod";
import {db} from "../helpers/db";
import type {DB} from "../helpers/schema";
import {getServerUserSession} from "../helpers/getServerUserSession";
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from "../helpers/workAudit";
import {assertActiveAssignee,activeAssigneeOrNull} from '../helpers/activeAssignee';
import {CrmForbidden,assertAccountNoteWritable,assertAccountViewable,assertAccountWritable,assertBusinessVisible,assertCanRecordDoNotContact,lockAccounts} from '../helpers/crmPermissions';
import {canonicalInstagramProfile,INSTAGRAM_PROFILE_INVALID} from '../helpers/instagramChat';
import {accountExtraFields} from '../helpers/dataNormalization';
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import {updateBusinessFields} from '../helpers/updateBusinessFields';
import {normalizeClassifications,setAccountClassifications,type AccountClassification} from '../helpers/accountClassification';
import {loadSellerGroups,groupSellerState,linkAccounts,unlinkAccount} from '../helpers/accountSellerGroups';
import {accountFamily,resolveAccount} from '../helpers/accountIdentity';
import {cancelPendingTasksForDnc} from '../helpers/recontactTask';
import {businessCode,cancelTasksOfKinds,dayText,effectiveOwnerEmail,reassignAutomaticTasks,setStateChangeOrigin,trashBusinessCleanup,type AccountRow} from '../helpers/businessWorkflow';
import {findSimilarBusinesses} from '../helpers/businessDuplicates';
import {localDay} from '../helpers/workDates';
import {WorkflowError,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {findNewDncBlocker,findDncPhoneBusinessesForPeople,DNC_DUPLICATE_MESSAGE} from './business_duplicate_check';
import {commercialQuery,commercialMutation,type BusinessTask,type CommercialDetail,type CommercialMutation,type CommercialResult} from "./commercial.schema";

type Trx=Transaction<DB>;
type Actor={id:number;email:string;displayName:string;role:'admin'|'user'};
const nullable=(v:string|null|undefined)=>v?.trim()||null;
const checkEmail=(next:string|null|undefined,previous?:string|null)=>{if(next&&next!==previous&&!z.string().email().safeParse(next).success)throw new WorkflowError("Email inválido.",400);};
const json=(value:unknown)=>JSON.parse(JSON.stringify(value));
const can=(check:()=>void)=>{try{check();return true;}catch{return false;}};
/** Result of the automatic tasks cancelled when an admin archives a business. */
export const ARCHIVED_TASK_RESULT='Se canceló porque el negocio se archivó';

/** GET /_api/commercial?accountId=. Auth: session. Permission: `assertBusinessVisible` (a seller only opens her own businesses). */
/** B-1: user emails on a business a seller may see: only their own. The business's own `email` is contact data and stays. */
export function withVisibleEmails<T extends {assignedUserEmail:string|null;referredOriginalOwnerEmail:string|null;verifiedByEmail:string|null;deletedByEmail:string|null}>({account,viewer}:{account:T;viewer:{email:string;role:'admin'|'user'}}):T {
 if(viewer.role==='admin')return account;
 const own=(email:string|null)=>email===viewer.email?email:null;
 return {...account,assignedUserEmail:own(account.assignedUserEmail),referredOriginalOwnerEmail:own(account.referredOriginalOwnerEmail),verifiedByEmail:own(account.verifiedByEmail),deletedByEmail:own(account.deletedByEmail)};
}

export async function get(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const input=commercialQuery.parse(queryParams(request));
    const accountId=await resolveAccount(db,input.accountId);
    const account=await db.selectFrom("crmAccounts").selectAll().where("id","=",accountId).executeTakeFirstOrThrow();
    assertBusinessVisible(user,account);
    const today=localDay();
    const [contacts,classifications,groups,tasks,pendingSale,pendingReport,assigned,users]=await Promise.all([
      db.selectFrom("crmContacts").selectAll().where("deletedAt","is",null).where("accountId","=",accountId).orderBy("isPrimary","desc").orderBy("name").execute(),
      db.selectFrom('crmAccountClassifications as c').leftJoin('crmVerticals as v','v.name','c.tipo').select(['c.tipo','c.subtipo']).where('c.accountId','=',accountId).orderBy('v.sortOrder').orderBy('c.tipo').orderBy(sql`c.subtipo nulls first`).orderBy('c.id').execute(),
      loadSellerGroups({trx:db,accountIds:[accountId]}),
      db.selectFrom('crmTasks').select(['id','title','dueDate','dueAt','kind','origin','assignedUserEmail']).where('accountId','in',await accountFamily(db,accountId)).where('status','=','pending').where('deletedAt','is',null).orderBy('dueDate').orderBy(sql`due_at NULLS LAST`).orderBy('id').limit(50).execute(),
      db.selectFrom('crmAccountSales').select(['id','soldAt','sellerEmail','previousStatus']).where('accountId','=',accountId).where('status','=','pending').executeTakeFirst(),
      db.selectFrom('crmAccountReports').select(['id','createdAt','reporterEmail']).where('accountId','=',accountId).where('status','=','pending').orderBy('id').executeTakeFirst(),
      sql<{at:Date}>`SELECT created_at AS at FROM crm_commercial_journal WHERE account_id=${accountId} AND action='account_updated' AND jsonb_typeof(metadata->'after')='object'
        AND coalesce(metadata->'before'->>'assignedUserEmail','') IS DISTINCT FROM coalesce(metadata->'after'->>'assignedUserEmail','') ORDER BY id DESC LIMIT 1`.execute(db),
      user.role==='admin'?db.selectFrom('users').select(['email','displayName','role']).where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('displayName').execute():Promise.resolve([]),
    ]);
    const emails=[...new Set([account.assignedUserEmail,...tasks.map(t=>t.assignedUserEmail),pendingSale?.sellerEmail,pendingReport?.reporterEmail].filter((e):e is string=>!!e))];
    const people=new Map((emails.length?await db.selectFrom('users').select(['email','displayName','role']).where('email','in',emails).execute():[]).map(u=>[u.email,u]));
    /** Admin names never reach a seller (the §Historia rule applied to the whole detail), not even as responsible of a referred business. */
    // B-1: a seller sees only their own name; other sellers and admins stay unnamed.
    const nameOf=(email:string|null|undefined)=>{const u=email?people.get(email):undefined;return u&&(user.role==='admin'||u.email===user.email)?u.displayName:null;};
    const [group]=groups;
    const dncPhones=await findDncPhoneBusinessesForPeople(db,contacts.map(c=>({id:c.id,phone:c.phone})),accountId);
    const nextTasks:BusinessTask[]=tasks.map(t=>{const due=dayText(t.dueDate);return {id:String(t.id),title:t.title,dueDate:due,dueAt:t.dueAt,kind:t.kind,origin:t.origin,assigneeName:nameOf(t.assignedUserEmail),mine:t.assignedUserEmail===user.email,overdue:due<today};});
    const writable=can(()=>assertAccountWritable(user,account));
    const detail:CommercialDetail={
      account:{...withVisibleEmails({account,viewer:user}),code:businessCode(account.id),classifications,hasResponsible:!!account.assignedUserEmail,responsibleIsAdmin:people.get(account.assignedUserEmail??'')?.role==='admin',responsibleName:nameOf(account.assignedUserEmail),assignedSince:assigned.rows[0]?.at??account.createdAt,verified:!!account.verifiedAt},
      contacts:contacts.map(c=>({...c,dncPhoneBusinesses:dncPhones.get(String(c.id))??[]})),
      sellerGroup:group?{id:group.groupId,state:groupSellerState({members:group.members}).state,members:group.members.map(m=>{const open=can(()=>assertBusinessVisible(user,m));return {id:m.id,code:businessCode(m.id),name:open?m.nombre:'negocio de otro vendedor',city:open?m.ciudad:null,status:open?m.status:null,archived:!!m.archivedAt,deleted:!!m.deletedAt,merged:!!m.mergedIntoId,canOpen:open};})}:null,
      users,nextTasks,
      pendingSale:pendingSale?{id:String(pendingSale.id),soldAt:pendingSale.soldAt,sellerName:nameOf(pendingSale.sellerEmail),previousStatus:pendingSale.previousStatus}:null,
      pendingReport:pendingReport?{id:String(pendingReport.id),createdAt:pendingReport.createdAt,reporterName:nameOf(pendingReport.reporterEmail)}:null,
      canEditContactData:writable,canModify:writable,canAddNote:can(()=>assertAccountNoteWritable(user,account)),
    };
    return jsonResponse(detail);
  }catch(e){return errorJson(e);}
}

type AccountSave=Extract<CommercialMutation,{action:'account_save'}>;
const journal=async(trx:Trx,user:Actor,{accountId,action,before,after,contactId=null,extra={}}:{accountId:string;action:string;before:unknown;after:unknown;contactId?:string|null;extra?:Record<string,unknown>})=>{
  await trx.insertInto("crmCommercialJournal").values({accountId,contactId,action,actorEmail:user.email,actorName:user.displayName,metadata:json({before,after,...extra})}).execute();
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
  const {candidates,block}=await findSimilarBusinesses(trx,{name:input.nombre,phones:[fields.telefono,fields.whatsapp],instagram:fields.perfilInstagram,email:fields.email,city:fields.ciudad,actor:user});
  if(block.blocked&&!(user.role==='admin'&&input.confirmDuplicate))throw new WorkflowError(block.blockReason??'Ya existe un negocio parecido.',409,'DUPLICATE_BLOCKED',{candidates,requestable:block.requestable});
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

/** «Editar» of the Datos tab: owner or admin; only the admin changes the responsible (linked seller groups move together). */
async function editAccount(trx:Trx,user:Actor,input:AccountSave&{id:string}):Promise<CommercialResult> {
  const existing=await lockedAccount(trx,input.id);
  assertAccountWritable(user,existing);
  if(input.personName||input.personRole)throw new WorkflowError("Las personas de un negocio existente se agregan desde su ficha.",400);
  const requested=input.assignedUserEmail===undefined?undefined:nullable(input.assignedUserEmail);
  const changesResponsible=requested!==undefined&&requested!==effectiveOwnerEmail(existing);
  if(changesResponsible&&user.role!=='admin')throw new CrmForbidden("Solo un administrador puede modificar el responsable.");
  const fields=sentFields(input);
  checkEmail(fields.email,existing.email);
  const pick=(key:'ciudad'|'telefono'|'email'|'whatsapp'|'perfilInstagram')=>fields[key]===undefined?existing[key]:fields[key]??null;
  if(await findNewDncBlocker(trx,{after:{nombre:input.nombre,ciudad:pick('ciudad'),telefono:pick('telefono'),email:pick('email'),whatsapp:pick('whatsapp'),perfilInstagram:pick('perfilInstagram')},before:existing,excludeId:input.id}))throw new WorkflowError(DNC_DUPLICATE_MESSAGE,409,'DO_NOT_CONTACT');
  await trx.updateTable('crmAccounts').set({...fields,nombre:input.nombre,updatedAt:new Date()}).where('id','=',input.id).execute();
  const current=await trx.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',input.id).orderBy('id').execute();
  const pairs=nextClassifications(input,current);
  if(pairs)await setAccountClassifications({trx,accountId:input.id,pairs,actor:user,reason:'account_save'});
  const saved=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.id).executeTakeFirstOrThrow();
  await journal(trx,user,{accountId:input.id,action:'account_updated',before:existing,after:saved});
  if(changesResponsible)await updateBusinessFields(trx,[input.id],{assignedUserEmail:requested??null},user);
  return {id:input.id};
}

/** «Derivar al admin» (whoever may write the business) and «Quitar derivación» (admin). Automatic tasks follow the new responsible. */
async function refer(trx:Trx,user:Actor,input:Extract<CommercialMutation,{action:'refer'}>,account:AccountRow):Promise<void> {
  await setStateChangeOrigin(trx,{origin:'manual',cause:input.note?.trim()||null});
  if(input.referred){
    if(account.referredToLeandro)throw new WorkflowError('Este negocio ya está derivado al admin.',409,'ALREADY_REFERRED');
    // By role, never by name: the oldest active admin. Without one the business waits with no responsible; every admin sees it in «Para revisar».
    const owner=(await trx.selectFrom('users').select('email').where('role','=','admin').where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('id').limit(1).executeTakeFirst())?.email??null;
    await sql`UPDATE crm_accounts SET referred_to_leandro=true,referred_original_owner_email=assigned_user_email,assigned_user_email=${owner},updated_at=now() WHERE id=${account.id}`.execute(trx);
    await reassignAutomaticTasks(trx,{accountId:account.id,toEmail:owner});
    return;
  }
  if(user.role!=='admin')throw new CrmForbidden('Solo un administrador puede quitar la derivación.');
  if(!account.referredToLeandro)throw new WorkflowError('El negocio no está derivado.',409,'NOT_REFERRED');
  const restored=await activeAssigneeOrNull(trx,account.referredOriginalOwnerEmail);
  await sql`UPDATE crm_accounts SET referred_to_leandro=false,referred_original_owner_email=NULL,assigned_user_email=${restored},updated_at=now() WHERE id=${account.id}`.execute(trx);
  await reassignAutomaticTasks(trx,{accountId:account.id,toEmail:restored});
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
            const after=await trx.updateTable("crmAccounts").set({deletedAt:input.deleted?new Date():null,deletedByEmail:input.deleted?user.email:null,deletionReason:input.deleted?input.reason:null,updatedAt:new Date()}).where("id","=",String(account.id)).returningAll().executeTakeFirstOrThrow();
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
          if(input.archived)await cancelTasksOfKinds(trx,{accountId:input.accountId,kinds:['next_contact','retake'],result:ARCHIVED_TASK_RESULT});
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
        case 'contact_save':{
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
        case 'refer':{
          const account=await lockedAccount(trx,input.accountId);
          if(input.referred)assertAccountWritable(user,account);else assertAccountViewable(user,account);
          await refer(trx,user,input,account);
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
