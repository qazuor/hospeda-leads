import {sql,type Kysely,type Selectable,type Transaction} from 'kysely';
import type {DB,HospedaLinks,Json} from './schema';
import type {HospedaEvent} from './hospedaContract';
import {findSimilarBusinesses} from './businessDuplicates';
import {localDay} from './workDates';
import type {BusinessStatus} from './businessStatus';
import {SALE_REVIEW_TASK_KINDS,businessCode,cancelTasksOfKinds,createAutomaticTask,resolveSaleFromHospedaLink,setStateChangeOrigin,type AccountRow,type CreatedTask,type HospedaSaleResolution} from './businessWorkflow';
import {activeAssigneeOrNull} from './activeAssignee';
import {TRIAL_ENDED_TASK_TITLE,liveTransition,rankLinkCandidates,statusFromProjection,strongestHospedaChange,type CandidateFacts,type CandidateHit,type HospedaClientState,type HospedaStatusChange,type LinkCandidate,type LiveHospedaSignal} from './hospedaLinkRules';

/**
 * Spec 113 phase 1b: what the Hospeda processor does after the projections (`afterProjection`) and what a confirmed link does to its
 * business. Suggestions (§Sugerencias de vínculo) run for live and historical events alike: they never touch a business. Automatic
 * transitions, tasks and notices (§Estado del negocio) run only for live events of confirmed links. Never confirms a link (I2).
 */

type Trx=Transaction<DB>;
/** A link row. */
export type LinkRow=Selectable<HospedaLinks>;
/** System actor of automatic Hospeda work (live events): never a real user. Stored where the column has no user FK (sale `decided_by_email`). */
export const HOSPEDA_SYSTEM_EMAIL='hospeda-sync@system.invalid';
/** Actor of the similar-business search run by the processor: an admin that owns nothing (every business reads as someone else's). */
const SYSTEM_ACTOR={email:HOSPEDA_SYSTEM_EMAIL,role:'admin' as const};
/** Result of the tasks Hospeda cancels when the business becomes Cliente. */
export const HOSPEDA_CLIENT_TASK_RESULT='Se canceló porque el cliente pagó en Hospeda';

/** Names, phones, emails and city of a Hospeda client (its user and its listings of that vertical), for the search. */
async function searchPieces(trx:Trx,{userId,vertical}:{userId:string;vertical:string}) {
 const [user,listings]=await Promise.all([
  trx.selectFrom('hospedaUsers').selectAll().where('userId','=',userId).executeTakeFirst(),
  trx.selectFrom('hospedaListings').selectAll().where('ownerUserId','=',userId).where('vertical','=',vertical).orderBy('updatedAt','desc').limit(5).execute(),
 ]);
 const clean=(values:readonly (string|null|undefined)[])=>[...new Set(values.map(v=>v?.trim()).filter((v):v is string=>!!v))];
 return {
  closed:!!user?.closed,
  names:clean([...listings.map(l=>l.name),user?.displayName,[user?.firstName,user?.lastName].filter(Boolean).join(' ')]).slice(0,4),
  phones:clean([...listings.flatMap(l=>[l.phone,l.whatsapp]),user?.mobilePhone,user?.whatsapp,user?.workPhone,user?.homePhone]),
  emails:clean([...listings.map(l=>l.email),user?.email].map(e=>e?.toLowerCase())).slice(0,3),
  city:listings.find(l=>l.city?.trim())?.city??user?.city??null,
 };
}

/**
 * Up to 5 candidate businesses for a Hospeda client: `findSimilarBusinesses` (as a system admin) over the listing and user names, every
 * phone, every email and the city, ranked by `rankLinkCandidates` (pending-sale and vertical bonuses). Empty for a closed account.
 */
export async function computeLinkCandidates(trx:Trx,{userId,vertical}:{userId:string;vertical:string}):Promise<LinkCandidate[]> {
 const pieces=await searchPieces(trx,{userId,vertical});
 if(pieces.closed)return [];
 const hits:CandidateHit[]=[];
 const add=(found:Awaited<ReturnType<typeof findSimilarBusinesses>>)=>hits.push(...found.candidates.map(c=>({id:c.id,code:c.code,name:c.name,city:c.city,score:c.score,reason:c.reason})));
 for(const name of pieces.names)add(await findSimilarBusinesses(trx,{name,city:pieces.city,actor:SYSTEM_ACTOR}));
 if(pieces.phones.length)add(await findSimilarBusinesses(trx,{phones:pieces.phones,city:pieces.city,actor:SYSTEM_ACTOR}));
 for(const email of pieces.emails)add(await findSimilarBusinesses(trx,{email,city:pieces.city,actor:SYSTEM_ACTOR}));
 const ids=[...new Set(hits.map(h=>h.id))];
 if(!ids.length)return [];
 const rows=await sql<{id:string;status:BusinessStatus;rubros:string[]|null}>`SELECT a.id::text AS id,a.status,
   array_remove(array_append((SELECT array_agg(c.tipo) FROM crm_account_classifications c WHERE c.account_id=a.id),a.tipo),NULL) AS rubros
  FROM crm_accounts a WHERE a.id=ANY(${ids}::bigint[]) AND a.deleted_at IS NULL AND a.merged_into_id IS NULL`.execute(trx);
 const facts=new Map<string,CandidateFacts>(rows.rows.map(r=>[String(r.id),{status:r.status,rubros:r.rubros??[]}]));
 return rankLinkCandidates({hits,facts,vertical});
}

const candidatesJson=(candidates:readonly LinkCandidate[])=>sql<Json>`${JSON.stringify(candidates)}::text::jsonb`;

/**
 * `create`: inserts the `suggested` link of a client with fresh candidates when it has none (an existing link is left alone, so a payment
 * does not recompute them). `refresh`: recomputes the candidates of a `suggested` link (user or listing data changed, or a restore); a
 * confirmed or dismissed link is never touched. The version is not bumped: candidates change under the admin without making her decision stale.
 */
export async function suggestHospedaLink(trx:Trx,{userId,vertical,mode}:{userId:string;vertical:string;mode:'create'|'refresh'}):Promise<void> {
 const link=await trx.selectFrom('hospedaLinks').select(['id','status']).where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
 if(mode==='create'){
  if(link)return;
  const candidates=await computeLinkCandidates(trx,{userId,vertical});
  await trx.insertInto('hospedaLinks').values({userId,vertical,status:'suggested',candidates:candidatesJson(candidates)}).onConflict(oc=>oc.columns(['userId','vertical']).doNothing()).execute();
  return;
 }
 if(link?.status!=='suggested')return;
 const candidates=await computeLinkCandidates(trx,{userId,vertical});
 await trx.updateTable('hospedaLinks').set({candidates:candidatesJson(candidates),updatedAt:sql`now()`}).where('id','=',link.id).where('status','=','suggested').execute();
}

/** Refreshes every `suggested` link of a user (all verticals), or of one vertical. */
async function refreshSuggestions(trx:Trx,{userId,vertical}:{userId:string;vertical?:string}):Promise<void> {
 let query=trx.selectFrom('hospedaLinks').select(['vertical']).where('userId','=',userId).where('status','=','suggested');
 if(vertical)query=query.where('vertical','=',vertical);
 for(const link of await query.execute())await suggestHospedaLink(trx,{userId,vertical:link.vertical,mode:'refresh'});
}

/** The projection of a client, as the status rules read it. */
export async function loadClientState(trx:Trx|Kysely<DB>,{userId,vertical}:{userId:string;vertical:string}):Promise<(HospedaClientState&{chainId:string|null;trialEndsAt:Date|null;trialEndedAt:Date|null})|null> {
 const row=await trx.selectFrom('hospedaClients').select(['trialStatus','firstPaymentAt','subscriptionStatus','chainId','trialEndsAt','trialEndedAt']).where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
 return row?{trialStatus:row.trialStatus,firstPaymentAt:row.firstPaymentAt,subscriptionStatus:row.subscriptionStatus,chainId:row.chainId,trialEndsAt:row.trialEndsAt,trialEndedAt:row.trialEndedAt}:null;
}

/**
 * The strongest status (Cliente > En prueba > Interesado) the OTHER confirmed links of a business imply from their projections: a business
 * can have one link per vertical, and its single status follows the best of them.
 */
export async function otherLinksTarget(trx:Trx,{accountId,exceptLinkId}:{accountId:string;exceptLinkId:string}):Promise<HospedaStatusChange|null> {
 const rows=await trx.selectFrom('hospedaLinks').innerJoin('hospedaClients',join=>join.onRef('hospedaClients.userId','=','hospedaLinks.userId').onRef('hospedaClients.vertical','=','hospedaLinks.vertical'))
  .select(['hospedaClients.trialStatus','hospedaClients.firstPaymentAt','hospedaClients.subscriptionStatus'])
  .where('hospedaLinks.accountId','=',accountId).where('hospedaLinks.status','=','confirmed').where('hospedaLinks.id','!=',exceptLinkId).execute();
 return strongestHospedaChange({changes:rows.map(client=>statusFromProjection({client}))});
}

/** What applying a Hospeda status did. `note`: what was skipped and why (stored on the event, or nothing to say). */
export type AppliedHospedaState={status:BusinessStatus;changed:boolean;task:CreatedTask|null;sale:HospedaSaleResolution|null;note:string|null};

/**
 * Applies the status Hospeda implies (or none) to a locked business of a confirmed link. An archived business is left alone (no status,
 * no sale, no task). Otherwise it resolves the pending sale (`resolveSaleFromHospedaLink`), sets the status with origin `hospeda` and its
 * cause (a sale rejected while Hospeda sets nothing returns the business to its pre-sale status; it never leaves «Vendido · por confirmar»
 * without resolving the sale, and never goes down from Cliente), cancels the contact tasks when it becomes Cliente and creates the
 * `trial_ended` task (due today) when the trial ended unpaid and none is pending. The task goes to the attributed seller when active,
 * else the active responsible, else nobody; never to a No contactar business. Both cases are written in the journal cause.
 * `actorEmail` null = a live event: the sale is decided by {@link HOSPEDA_SYSTEM_EMAIL} and the task has no creator.
 */
export async function applyHospedaState(trx:Trx,{account,link,change,actorEmail,notifySale=false,today=localDay(),staleExpiry=false}:{account:AccountRow;link:Pick<LinkRow,'attribution'|'sellerEmail'>;change:HospedaStatusChange|null;actorEmail:string|null;notifySale?:boolean;today?:string;/** A trial that ended long ago (no status, no task): a pending sale is still rejected as an ended trial. */staleExpiry?:boolean}):Promise<AppliedHospedaState> {
 const code=businessCode(account.id);
 if(account.archivedAt)return {status:account.status,changed:false,task:null,sale:null,note:change?`${code} está archivado: no se aplicó «${change.cause}».`:null};
 const sale=await resolveSaleFromHospedaLink(trx,{account,attribution:link.attribution??'none',sellerEmail:link.sellerEmail,target:change?.status??(staleExpiry?'interested':null),actorEmail:actorEmail??HOSPEDA_SYSTEM_EMAIL,notifyConfirm:notifySale});
 const saleResolved=sale?.outcome==='confirmed'||sale?.outcome==='rejected';
 let status:BusinessStatus=change?.status??(sale?.outcome==='rejected'?sale.previousStatus:account.status);
 if(account.status==='client'||(account.status==='sold_pending'&&!saleResolved))status=account.status;
 let assignee:string|null=null,noTask:string|null=null;
 if(change?.trialEnded&&status==='interested'){
  if(account.doNotContact)noTask='el negocio está en No contactar';
  else{
   assignee=(link.attribution==='seller'?await activeAssigneeOrNull(trx,link.sellerEmail):null)??await activeAssigneeOrNull(trx,account.assignedUserEmail);
   if(!assignee)noTask='no hay vendedor ni responsable activo';
  }
 }
 const changed=status!==account.status;
 if(changed){
  const cause=change&&status===change.status?change.cause:sale?.reason??change?.cause??null;
  await setStateChangeOrigin(trx,{origin:'hospeda',cause:cause&&noTask?`${cause} (sin tarea: ${noTask})`:cause});
  await trx.updateTable('crmAccounts').set({status,updatedAt:sql`now()`}).where('id','=',String(account.id)).execute();
 }
 if(status==='client')await cancelTasksOfKinds(trx,{accountId:String(account.id),kinds:SALE_REVIEW_TASK_KINDS,result:HOSPEDA_CLIENT_TASK_RESULT});
 let task:CreatedTask|null=null;
 if(assignee){
  const pending=await trx.selectFrom('crmTasks').select('id').where('accountId','=',String(account.id)).where('kind','=','trial_ended').where('status','=','pending').where('deletedAt','is',null).executeTakeFirst();
  if(!pending)task=await createAutomaticTask(trx,{accountId:String(account.id),title:TRIAL_ENDED_TASK_TITLE,kind:'trial_ended',dueDate:today,assigneeEmail:assignee,actorEmail});
 }
 return {status,changed,task,sale,note:noTask?`${code}: sin tarea «${TRIAL_ENDED_TASK_TITLE}» porque ${noTask}.`:null};
}

/** The live signal of an event for a confirmed link, or null when the event never moves a business. */
async function liveSignal(trx:Trx,{event,client,userId,vertical}:{event:HospedaEvent;client:Awaited<ReturnType<typeof loadClientState>>;userId:string;vertical:string}):Promise<LiveHospedaSignal|null> {
 switch(event.type){
  case 'payment.credited':{
   const d=event.data;
   if(d.subscriptionClass!=='PRINCIPAL'||d.kind!=='period'||!client?.firstPaymentAt)return null;
   // First payment = this credit is the earliest non-released PRINCIPAL period credit (refreshFirstPayment already ran).
   const first=await trx.selectFrom('hospedaPayments').select('creditId').where('userId','=',userId).where('vertical','=',vertical).where('subscriptionClass','=','PRINCIPAL')
    .where('kind','=','period').where('releasedAt','is',null).orderBy('creditedAt').orderBy('creditId').limit(1).executeTakeFirst();
   return {type:'payment.credited',firstPrincipalPayment:first?.creditId===d.creditId};
  }
  case 'trial.started':return {type:'trial.started'};
  case 'trial.ended':return {type:'trial.ended',outcome:event.data.outcome};
  case 'subscription.status_changed':return {type:'subscription.status_changed',principal:!!client?.chainId&&client.chainId===event.data.chainId};
  default:return null;
 }
}

/**
 * The business a confirmed link points to, locked. A merged business is followed to the one that remains (and the link is moved there);
 * a trashed one is returned with `blocked` so the caller records why nothing happened.
 */
async function lockLinkedAccount(trx:Trx,{link}:{link:LinkRow}):Promise<{account:AccountRow;blocked:string|null}|null> {
 let id=String(link.accountId);
 for(let hop=0;hop<20;hop++){
  await sql`SELECT id FROM crm_accounts WHERE id=${id}::bigint FOR UPDATE`.execute(trx);
  const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',id).executeTakeFirst();
  if(!account)return null;
  if(account.mergedIntoId){id=String(account.mergedIntoId);continue;}
  if(id!==String(link.accountId))await trx.updateTable('hospedaLinks').set({accountId:id,version:sql`version+1`,updatedAt:sql`now()`}).where('id','=',link.id).execute();
  return {account,blocked:account.deletedAt?`${businessCode(id)} está en la Papelera`:null};
 }
 return null;
}

/** Live transition of a confirmed link's business (I6, I7), as the strongest of its links allows. Locks the business. Returns a note when it skipped something. */
async function applyLiveTransition(trx:Trx,{event,userId,vertical}:{event:HospedaEvent;userId:string;vertical:string}):Promise<string|null> {
 const link=await trx.selectFrom('hospedaLinks').selectAll().where('userId','=',userId).where('vertical','=',vertical).where('status','=','confirmed').executeTakeFirst();
 if(!link?.accountId)return null;
 const client=await loadClientState(trx,{userId,vertical});
 const signal=await liveSignal(trx,{event,client,userId,vertical});
 if(!signal)return null;
 const found=await lockLinkedAccount(trx,{link});
 if(!found)return null;
 const {account,blocked}=found;
 const others=await otherLinksTarget(trx,{accountId:String(account.id),exceptLinkId:String(link.id)});
 const change=liveTransition({signal,client,accountStatus:account.status,others});
 if(!change)return null;
 if(blocked)return `${blocked}: no se aplicó «${change.cause}».`;
 return (await applyHospedaState(trx,{account,link,change,actorEmail:null,notifySale:true})).note;
}

/** Subject of a client-level event (trial, subscription, payment), when it has a vertical. */
const subjectOf=(row:{subjectUserId:string|null;subjectVertical:string|null})=>row.subjectUserId&&row.subjectVertical?{userId:row.subjectUserId,vertical:row.subjectVertical}:null;

/**
 * The processor hook (`afterProjection`). Suggestions: `trial.started`, PRINCIPAL `subscription.created` and `payment.credited` create the
 * client's suggested link when it has none; user and listing events refresh the suggested links they feed. Then, for live events only, the
 * automatic transitions of confirmed links. Historical events never create tasks, notices or transitions. Returns a readable note when a
 * transition was skipped (trashed or archived business, task without an assignee), which the processor stores on the event.
 */
export async function hospedaLinkHook({trx,row,event}:{trx:Trx;row:{historical:boolean;subjectUserId:string|null;subjectVertical:string|null};event:HospedaEvent}):Promise<string|null> {
 const subject=subjectOf(row);
 switch(event.type){
  case 'trial.started':case 'payment.credited':if(subject)await suggestHospedaLink(trx,{...subject,mode:'create'});break;
  case 'subscription.created':if(subject&&event.data.class==='PRINCIPAL')await suggestHospedaLink(trx,{...subject,mode:'create'});break;
  case 'user.created':case 'user.updated':await refreshSuggestions(trx,{userId:event.data.userId});break;
  case 'listing.created':case 'listing.updated':await refreshSuggestions(trx,{userId:event.data.ownerUserId,vertical:event.data.vertical});break;
  default:break;
 }
 if(row.historical||!subject)return null;
 if(event.type==='payment.credited'||event.type==='trial.started'||event.type==='trial.ended'||event.type==='subscription.status_changed')return applyLiveTransition(trx,{event,...subject});
 return null;
}
