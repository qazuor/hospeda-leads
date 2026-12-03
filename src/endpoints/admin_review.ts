import {plural} from '../content/vocabulary';
import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {businessCode,cancelSaleReviewTasks,decideSale,effectiveOwnerEmail,SALE_REVIEW_TASK_KINDS,trashBusinessCleanup} from '../helpers/businessWorkflow';
import {approveBusinessRequest,rejectBusinessRequest} from '../helpers/businessRequests';
import {endReferral,switchReferralMode} from '../helpers/businessReferral';
import {referralModeOf} from '../helpers/referralMode';
import {storedNewBusinessSchema} from './business_requests.schema';
import {loadSellerGroups} from '../helpers/accountSellerGroups';
import {saleMarker,saleMarkerEmailSql} from '../helpers/saleMarker';
import {lastContactLateral} from '../helpers/businessContactSummary';
import {WorkflowError,assertAdmin,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {mutationSchema,type MutationOutput,type OutputType,type ReviewItem} from './admin_review.schema';

export {saleMarker} from '../helpers/saleMarker';
const ADMIN_ONLY='Solo un administrador puede ver y decidir lo que hay para revisar.';
const account=(row:{accountId:string|number;nombre:string;ciudad:string|null})=>({id:String(row.accountId),code:businessCode(row.accountId),name:row.nombre,city:row.ciudad});

/**
 * GET /_api/admin/review. Admin only (403). Pending sales, business requests, «no existe» reports and referred businesses, oldest first.
 * Sales and requests of trashed or merged businesses are left out: nobody can act on them there.
 */
export async function get(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const [sales,requests,reports,referrals]=await Promise.all([
   db.selectFrom('crmAccountSales as s').innerJoin('crmAccounts as a','a.id','s.accountId').leftJoin('users as u','u.email','s.sellerEmail').select(['s.id','s.accountId','s.soldAt','s.sellerEmail','a.nombre','a.ciudad','a.tipo','u.displayName'])
    // Smoke 3 m1: who marked it (the activity's actor, else the journal entry of the same transaction), not always the seller.
    .select(saleMarkerEmailSql().as('markedByEmail'))
    .select(eb=>eb.selectFrom('crmTasks as t').select(eb.fn.countAll<string>().as('n')).whereRef('t.accountId','=','s.accountId').where('t.status','=','pending').where('t.deletedAt','is',null).where('t.kind','in',[...SALE_REVIEW_TASK_KINDS]).as('openTasks')).where('s.status','=','pending').where('a.deletedAt','is',null).where('a.mergedIntoId','is',null).execute(),
   sql<{id:string;accountId:string;createdAt:Date;nombre:string;ciudad:string|null;assignedUserEmail:string|null;referredToLeandro:boolean;referredOriginalOwnerEmail:string|null;requesterName:string|null;lastAt:Date|null;kind:'transfer'|'assign'|'new_business';newBusiness:unknown}>`SELECT r.id,r.account_id,r.created_at,r.kind,r.new_business,a.nombre,a.ciudad,a.assigned_user_email,a.referred_to_leandro,a.referred_original_owner_email,u.display_name AS requester_name,lc.at AS last_at
    FROM crm_business_requests r JOIN crm_accounts a ON a.id=r.account_id LEFT JOIN users u ON u.email=r.requester_email ${lastContactLateral({accountId:sql`a.id`,alias:'lc'})}
    WHERE r.status='pending' AND a.deleted_at IS NULL AND a.merged_into_id IS NULL`.execute(db),
   db.selectFrom('crmAccountReports as r').innerJoin('crmAccounts as a','a.id','r.accountId').leftJoin('users as u','u.email','r.reporterEmail').select(['r.id','r.accountId','r.createdAt','r.note','a.nombre','a.ciudad','u.displayName']).where('r.status','=','pending').execute(),
   // Referred businesses (spec 111 smoke M3): the referral goes to the admin role; the note is the cause of the latest referral journal entry.
   // The note and date are those of the referral itself (the entry that turned it on), not of a later mode switch.
   sql<{accountId:string;nombre:string;ciudad:string|null;sellerName:string|null;referralMode:string|null;note:string|null;createdAt:Date|null;updatedAt:Date}>`SELECT a.id AS account_id,a.nombre,a.ciudad,u.display_name AS seller_name,a.referral_mode,j.note,j.created_at,a.updated_at
    FROM crm_accounts a LEFT JOIN users u ON u.email=a.referred_original_owner_email
    LEFT JOIN LATERAL (SELECT metadata->>'cause' AS note,created_at FROM crm_commercial_journal WHERE account_id=a.id AND action='leandro_referral_changed'
     AND metadata->'after'->>'referred_to_leandro'='true' AND coalesce(metadata->'before'->>'referred_to_leandro','false')='false' ORDER BY id DESC LIMIT 1) j ON true
    WHERE a.referred_to_leandro AND a.deleted_at IS NULL AND a.merged_into_id IS NULL`.execute(db),
  ]);
  const owners=[...new Set([...requests.rows.map(row=>effectiveOwnerEmail(row)),...sales.map(row=>row.markedByEmail)].filter((email):email is string=>!!email))];
  const [ownerNames,groups]=await Promise.all([
   owners.length?db.selectFrom('users').select(['email','displayName']).where('email','in',owners).execute():Promise.resolve([]),
   loadSellerGroups({trx:db,accountIds:requests.rows.map(row=>String(row.accountId))}),
  ]);
  const nameOf=new Map(ownerNames.map(row=>[row.email,row.displayName]));
  const groupOf=(accountId:string)=>groups.find(group=>group.members.some(member=>member.id===accountId));
  const now=Date.now();
  const items:{at:Date;item:ReviewItem}[]=[
   ...sales.map(row=>({at:row.soldAt,item:{kind:'sale' as const,saleId:String(row.id),account:account(row),sellerName:row.displayName??'',soldAt:row.soldAt,rubro:row.tipo,openTasks:Number(row.openTasks??0),...saleMarker({markedByEmail:row.markedByEmail,sellerEmail:row.sellerEmail,viewerEmail:user.email,nameOf})}})),
   ...requests.rows.map(row=>{const owner=effectiveOwnerEmail(row),group=groupOf(String(row.accountId));return {at:row.createdAt,item:{kind:'request' as const,requestId:String(row.id),account:account(row),requesterName:row.requesterName??'',ownerName:owner?nameOf.get(owner)??owner:null,
    lastContactDays:row.lastAt?Math.floor((now-new Date(row.lastAt).getTime())/86400000):null,groupCodes:group?group.members.filter(member=>!member.deletedAt&&!member.mergedIntoId).map(member=>businessCode(member.id)):[],createdAt:row.createdAt,
    requestKind:row.kind,newBusiness:row.kind==='new_business'?storedNewBusinessSchema.safeParse(row.newBusiness).data??null:null}};}),
   ...reports.map(row=>({at:row.createdAt,item:{kind:'not_exists' as const,reportId:String(row.id),account:account(row),reporterName:row.displayName??'',note:row.note,createdAt:row.createdAt}})),
   ...referrals.rows.map(row=>{const at=row.createdAt??row.updatedAt;return {at,item:{kind:'referral' as const,account:account(row),mode:referralModeOf({account:{referredToLeandro:true,referralMode:row.referralMode}})!,sellerName:row.sellerName,note:row.note||null,createdAt:at}};}),
  ];
  items.sort((a,b)=>new Date(a.at).getTime()-new Date(b.at).getTime());
  return jsonResponse({items:items.map(entry=>entry.item),count:items.length} satisfies OutputType);
 }catch(error){return errorJson(error);}
}

/** POST /_api/admin/review. Admin only. Sales delegate to `decideSale`, requests to the request helpers; reports archive, trash or dismiss. */
export async function post(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const input=mutationSchema.parse(await parseBody(request));
  const message=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   switch(input.action){
    case 'confirm_sale':await decideSale(trx,{saleId:input.saleId,action:'confirm',actor:user});return null;
    case 'reject_sale':await decideSale(trx,{saleId:input.saleId,action:'reject',reason:input.reason,retakeOn:input.retakeOn,actor:user});return null;
    case 'cancel_sale_tasks':{const {cancelled}=await cancelSaleReviewTasks(trx,{saleId:input.saleId});return cancelled.length?`Se ${cancelled.length===1?'canceló':'cancelaron'} ${plural(cancelled.length,'tarea','tareas')}. La venta sigue por confirmar.`:'No había tareas pendientes. La venta sigue por confirmar.';}
    case 'referral_end':case 'referral_mode':{
     await lockAccounts(trx,[input.accountId]);
     const business=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
     if(!business||business.deletedAt||business.mergedIntoId)throw new WorkflowError('Ese negocio ya no está disponible.',409);
     if(input.action==='referral_mode'){await switchReferralMode(trx,{account:business,mode:input.mode,actor:user});return input.mode==='handover'?'El negocio pasó al admin con sus tareas pendientes.':'Ahora es un pedido de ayuda: el negocio vuelve al vendedor.';}
     const {mode}=await endReferral(trx,{account:business,actor:user});
     return mode==='help'?'Ayuda cerrada. El negocio sigue con su vendedor.':'Negocio devuelto a quien lo derivó.';
    }
    case 'approve_request':return (await approveBusinessRequest(trx,{actor:user,requestId:input.requestId})).message;
    case 'reject_request':await rejectBusinessRequest(trx,{actor:user,requestId:input.requestId,reason:input.reason});return null;
    default:{
     const report=await trx.selectFrom('crmAccountReports').selectAll().where('id','=',input.reportId).forUpdate().executeTakeFirst();
     if(!report)throw new WorkflowError('No encontramos ese aviso.',404);
     if(report.status!=='pending')throw new WorkflowError('Este aviso ya se resolvió.',409,'REPORT_ALREADY_DECIDED');
     const accountId=String(report.accountId);
     await lockAccounts(trx,[accountId]);
     const business=await trx.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirstOrThrow();
     const status=input.action==='report_archive'?'archived':input.action==='report_trash'?'trashed':'dismissed';
     const journal=async(action:string,extra:Record<string,unknown>)=>trx.insertInto('crmCommercialJournal').values({accountId,contactId:null,action,actorEmail:user.email,actorName:user.displayName,metadata:sql`${JSON.stringify({reportId:input.reportId,...extra})}::text::jsonb`}).execute();
     if(input.action==='report_archive'&&!business.archivedAt){
      await trx.updateTable('crmAccounts').set({archivedAt:sql`now()`,updatedAt:sql`now()`}).where('id','=',accountId).execute();
      await journal('account_archived',{reason:'El negocio no existe'});
     }
     if(input.action==='report_trash'&&!business.deletedAt){
      if(business.mergedIntoId)throw new WorkflowError('No se puede borrar un negocio fusionado.',409);
      await trashBusinessCleanup(trx,{accountId,actorEmail:user.email});
      await trx.updateTable('crmAccounts').set({deletedAt:sql`now()`,deletedByEmail:user.email,deletionReason:input.reason,updatedAt:sql`now()`}).where('id','=',accountId).execute();
      await journal('account_deleted',{reason:input.reason});
     }
     // Archiving or trashing resolves every pending report of the business; dismissing only this one.
     let reports=trx.updateTable('crmAccountReports').set({status,decidedByEmail:user.email,decidedAt:sql`now()`}).where('status','=','pending');
     reports=status==='dismissed'?reports.where('id','=',input.reportId):reports.where('accountId','=',accountId);
     await reports.execute();
     return null;
    }
   }
  });
  return jsonResponse({ok:true,message} satisfies MutationOutput);
 }catch(error){return errorJson(error);}
}
