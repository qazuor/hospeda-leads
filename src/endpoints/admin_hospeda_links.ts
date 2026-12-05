import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {setWorkActor} from '../helpers/workAudit';
import {WorkflowError,assertAdmin,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {hospedaLinkDetail,listHospedaLinks,pendingHospedaLinks} from '../helpers/hospedaLinkRead';
import {decideHospedaLink} from '../helpers/hospedaLinkDecide';
import {pendingHospedaDecisions} from '../helpers/hospedaDecisions';
import {decideSchema,detailQuery,listQuery,type PendingOutput} from './admin_hospeda_links.schema';

const ADMIN_ONLY='Solo un administrador puede ver y vincular los clientes de Hospeda.';
/** Link id of `/_api/admin/hospeda/links/:id[/decide]` (404 when it is not a positive integer). */
function linkIdOf(request:Request):string {
 const match=/\/_api\/admin\/hospeda\/links\/([1-9]\d{0,17})(?:\/decide)?\/?$/.exec(new URL(request.url).pathname);
 if(!match)throw new WorkflowError('No encontramos ese cliente de Hospeda.',404);
 return match[1]!;
}

/** GET /_api/admin/hospeda/links (spec 113, «Clientes de Hospeda»). Admin only (403). One tab with search and seller filter, plus the tab counts. */
export async function listGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const input=listQuery.parse(queryParams(request));
  return jsonResponse(await listHospedaLinks(db,{status:input.status,...(input.q?{q:input.q}:{}),...(input.seller?{seller:input.seller}:{})}));
 }catch(error){return errorJson(error);}
}

/** GET /_api/admin/hospeda/links/:id. Admin only. The link, its Hospeda data, the sellers and the CRM activity of one business (`accountId`). */
export async function detailGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const linkId=linkIdOf(request);
  const input=detailQuery.parse(queryParams(request));
  const detail=await hospedaLinkDetail(db,{linkId,...(input.accountId?{accountId:input.accountId}:{}),viewer:user});
  if(!detail)throw new WorkflowError('No encontramos ese cliente de Hospeda.',404);
  return jsonResponse(detail);
 }catch(error){return errorJson(error);}
}

/**
 * POST /_api/admin/hospeda/links/:id/decide. Admin only. Confirm (or correct / move), dismiss or restore a link in one transaction;
 * `expectedVersion` → 409 `LINK_CHANGED` when stale; a new business from the Hospeda data may answer 409 `DUPLICATE_BLOCKED` with candidates.
 */
export async function decidePOST(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const linkId=linkIdOf(request);
  const input=decideSchema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   return decideHospedaLink(trx,{linkId,input,actor:user});
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}

/** GET /_api/admin/hospeda/pending. Admin only. Suggestions and «Para decidir» items waiting for the admin (navigation counter). */
export async function pendingGET(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  assertAdmin({user,message:ADMIN_ONLY});
  const [links,decisions]=await Promise.all([pendingHospedaLinks(db),pendingHospedaDecisions(db)]);
  return jsonResponse({count:links+decisions,links,decisions} satisfies PendingOutput);
 }catch(error){return errorJson(error);}
}
