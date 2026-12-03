import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from '../helpers/workAudit';
import {businessCode} from '../helpers/businessWorkflow';
import {cancelBusinessRequest,createBusinessRequest,createNewBusinessRequest} from '../helpers/businessRequests';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {mutationSchema,querySchema,type BusinessRequest,type MutationOutput,type OutputType} from './business_requests.schema';

/** Name of the business a `new_business` request asks to create; null for the other kinds. */
const draftName=(value:unknown):string|null=>value&&typeof value==='object'&&'nombre' in value&&typeof value.nombre==='string'?value.nombre:null;

/** GET /_api/business_requests. Auth: session. Admin: every request; seller: her own. Newest first, at most 200. */
export async function get(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=querySchema.parse(queryParams(request));
  let query=db.selectFrom('crmBusinessRequests as r').innerJoin('crmAccounts as a','a.id','r.accountId').leftJoin('users as u','u.email','r.requesterEmail')
   .select(['r.id','r.accountId','a.nombre','a.ciudad','r.kind','r.newBusiness','r.status','r.decisionReason','r.createdAt','r.decidedAt','u.displayName']);
  if(user.role!=='admin')query=query.where('r.requesterEmail','=',user.email);
  if(input.status)query=query.where('r.status','=',input.status);
  const rows=await query.orderBy('r.createdAt','desc').orderBy('r.id','desc').limit(200).execute();
  const requests:BusinessRequest[]=rows.map(row=>({id:String(row.id),accountId:String(row.accountId),code:businessCode(row.accountId),businessName:row.nombre,city:row.ciudad,kind:row.kind,newBusinessName:draftName(row.newBusiness),status:row.status,requesterName:row.displayName??'',decisionReason:row.decisionReason,createdAt:row.createdAt,decidedAt:row.decidedAt}));
  return jsonResponse({requests} satisfies OutputType);
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/business_requests. Auth: session. `create`: sellers, on a live business that is not theirs; `create_new`: sellers whose new
 * business the duplicate check blocks («Es otro negocio, pedirle al admin»); `cancel`: the requester.
 */
export async function post(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=mutationSchema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   if(input.action==='cancel'){await cancelBusinessRequest(trx,{actor:user,requestId:input.requestId});return {id:input.requestId,status:'cancelled'};}
   if(input.action==='create_new'){const created=await createNewBusinessRequest(trx,{actor:user,business:input.business,reason:input.reason,requestKey:input.requestKey});return {id:created.id,status:created.status};}
   const created=await createBusinessRequest(trx,{actor:user,accountId:input.accountId,kind:input.kind,requestKey:input.requestKey});
   return {id:created.id,status:created.status};
  });
  return jsonResponse(result satisfies MutationOutput);
 }catch(error){return errorJson(error);}
}
