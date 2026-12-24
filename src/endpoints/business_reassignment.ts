import {assertActiveAssignee} from '../helpers/activeAssignee';
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import superjson from 'superjson';
import {sql} from 'kysely';
import type {Kysely,Transaction} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {errorResponse} from '../helpers/errorResponse';
import {createBusinessReassignmentPlan,type ReassignmentAccount} from '../helpers/businessReassignment';
import type {DB} from '../helpers/schema';
import {parseBody} from '../helpers/parseBody';
import {reassignPendingTasks} from '../helpers/businessWorkflow';
import {postSchema,recipientsSchema} from './business_reassignment.schema';

/** Messages that never reached the business. The activity the CRM logged for one of them is not contact either; a registered communication (`how`) always is. */
const NOT_SENT_STATUSES=['draft','failed','cancelled','voided','manual_not_done'] as const;

/** Builds the plan for the selected recipients (default every candidate). Throws a 400-class error when a selected email is not a candidate. */
async function loadPlan(executor:Kysely<DB>|Transaction<DB>,lock=false,selected?:readonly string[]){
 if(lock){await sql`SELECT id FROM crm_accounts WHERE merged_into_id IS NULL ORDER BY id FOR UPDATE`.execute(executor);await sql`SELECT account_id FROM crm_account_seller_group_members ORDER BY account_id FOR SHARE`.execute(executor);}
 const [accounts,users]=await Promise.all([
  sql<{id:string;status:string;assignedUserEmail:string|null;deletedAt:Date|null;archivedAt:Date|null;mergedIntoId:string|null;groupId:string|null;referredToLeandro:boolean;referredOriginalOwnerEmail:string|null;referralMode:string|null;hasContact:boolean}>`SELECT a.id::text AS "id",a.status,a.assigned_user_email AS "assignedUserEmail",a.deleted_at AS "deletedAt",a.archived_at AS "archivedAt",a.merged_into_id::text AS "mergedIntoId",m.group_id::text AS "groupId",a.referred_to_leandro AS "referredToLeandro",a.referred_original_owner_email AS "referredOriginalOwnerEmail",a.referral_mode AS "referralMode",
   (EXISTS(SELECT 1 FROM crm_messages c WHERE c.account_id=a.id AND c.status<>ALL(${[...NOT_SENT_STATUSES]}::text[])) OR EXISTS(SELECT 1 FROM crm_activities x WHERE x.account_id=a.id AND x.deleted_at IS NULL AND (x.how IS NOT NULL OR NOT EXISTS(SELECT 1 FROM crm_messages n WHERE n.activity_id=x.id AND n.status=ANY(${[...NOT_SENT_STATUSES]}::text[]))))) AS "hasContact" FROM crm_accounts a LEFT JOIN crm_account_seller_group_members m ON m.account_id=a.id WHERE a.merged_into_id IS NULL ORDER BY a.id`.execute(executor),
  executor.selectFrom('users').select(['email','displayName']).where('role','=','user').where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('displayName').orderBy('email').execute()
 ]);
 const picked=selected?new Set(selected):null;
 if(picked){const known=new Set(users.map(row=>row.email));if([...picked].some(email=>!known.has(email)))throw new Error('Hay vendedores seleccionados que ya no pueden recibir negocios. Actualizá la vista previa.');}
 const recipients=picked?users.filter(row=>picked.has(row.email)):users;
 const activeUsers=await executor.selectFrom('users').select('email').where('deactivatedAt','is',null).where(acceptedInvitation('users')).execute();
 const plan=createBusinessReassignmentPlan(recipients,accounts.rows.map(account=>({...account,effectiveSellerEmail:account.assignedUserEmail})) as ReassignmentAccount[],new Set(activeUsers.map(row=>row.email)),new Set(users.filter(row=>!recipients.includes(row)).map(row=>row.email)));
 return {...plan,candidates:users};
}

const response=(value:unknown,status=200)=>new Response(superjson.stringify(value),{status,headers:{'Content-Type':'application/json'}});

export async function get(request:Request){
 try{
  const {user}=await getServerUserSession(request);
  if(user.role!=='admin')return response({error:'Solo administradores pueden redistribuir negocios.'},403);
  const raw=new URL(request.url).searchParams.get('recipients');
  const selected=raw===null?undefined:recipientsSchema.parse(raw.split(',').map(email=>email.trim()).filter(Boolean));
  const plan=await loadPlan(db,false,selected);
  if(!plan.users.length)throw new Error('No hay usuarios vendedores para recibir negocios.');
  return response(plan);
 }catch(error){return errorResponse(error);}
}

export async function post(request:Request){
 try{
  const {user}=await getServerUserSession(request);
  if(user.role!=='admin')return response({error:'Solo administradores pueden redistribuir negocios.'},403);
  const input=postSchema.parse(await parseBody(request));
  if(!/^[a-f0-9]{64}$/.test(input.fingerprint))return response({error:'Actualizá la vista previa antes de ejecutar.'},400);
  const result=await db.transaction().execute(async trx=>{
   const plan=await loadPlan(trx,true,input.recipients);
   if(!plan.users.length)throw new Error('No hay usuarios vendedores para recibir negocios.');
   if(plan.fingerprint!==input.fingerprint)throw new Error('Los datos cambiaron desde la vista previa. Actualizala y revisá el nuevo reparto.');
   if(!plan.moves.length)return {ok:true,moved:0,plan};
   for(const recipient of new Set(plan.moves.map(move=>move.toEmail)))await assertActiveAssignee(trx,{next:recipient,previous:null});
   const byId=new Map(plan.moves.map(move=>[move.accountId,move.toEmail]));
   const ids=[...byId.keys()];
   for(let offset=0;offset<ids.length;offset+=250){
    const chunk=ids.slice(offset,offset+250);
    const cases=chunk.map(id=>sql`WHEN ${id}::bigint THEN ${byId.get(id)}`);
    await sql`UPDATE crm_accounts SET assigned_user_email=CASE id ${sql.join(cases,sql` `)} ELSE assigned_user_email END,updated_at=now() WHERE id IN (${sql.join(chunk.map(id=>sql`${id}::bigint`))}) AND status='new' AND deleted_at IS NULL AND archived_at IS NULL AND merged_into_id IS NULL`.execute(trx);
   }
   // Owner decision 2026-12-02: the pending tasks the previous responsible held on each moved business go with it.
   for(const move of plan.moves)await reassignPendingTasks(trx,{accountId:move.accountId,fromEmail:move.fromEmail,toEmail:move.toEmail});
   const actor=await trx.selectFrom('users').select('displayName').where('email','=',user.email).executeTakeFirst();
   for(let offset=0;offset<plan.moves.length;offset+=100){
    const chunk=plan.moves.slice(offset,offset+100);
    await trx.insertInto('crmCommercialJournal').values(chunk.map(move=>({accountId:move.accountId,contactId:null,action:'business_assignment_rebalanced',actorEmail:user.email,actorName:actor?.displayName??user.displayName,metadata:sql`${JSON.stringify({before:{assignedUserEmail:move.fromEmail},after:{assignedUserEmail:move.toEmail},reason:move.groupId?'business_state_new_rebalance_linked':'business_state_new_rebalance',...(move.groupId?{groupId:move.groupId}:{})})}::text::jsonb`}))).execute();
   }
   return {ok:true,moved:plan.moves.length,plan};
  });
  return response(result);
 }catch(error){return errorResponse(error);}
}
