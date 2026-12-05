import {sql,type Transaction} from 'kysely';
import type {z} from 'zod';
import type {DB,Json} from './schema';
import {lockAccounts} from './crmPermissions';
import {acceptedInvitation} from './operationalUsersSql';
import {createNotice} from './notices';
import {businessStatusLabels,type BusinessStatus} from './businessStatus';
import {businessCode,setStateChangeOrigin,type AccountRow} from './businessWorkflow';
import {WorkflowError} from './workflowHttp';
import {lockHospedaProcessor} from './hospedaProcessor';
import {reconcileClientEarnings} from './earningsLedger';
import {applyHospedaState,loadClientState,otherLinksTarget,suggestHospedaLink,type AppliedHospedaState,type LinkRow} from './hospedaLinking';
import {HOSPEDA_VERTICAL_RUBRO,STALE_TRIAL_EXPIRY_CAUSE,confirmTarget,hospedaVerticalLabel,isStaleTrialExpiry,statusFromProjection} from './hospedaLinkRules';
import {createAccount} from '../endpoints/commercial';
import type {myBusinessRubros} from './workflowCatalogs';
import type {DecideOutput,decideSchema,LinkAccountRef} from '../endpoints/admin_hospeda_links.schema';

/**
 * Spec 113 phase 1b: the admin's decision on a Hospeda link (`POST /_api/admin/hospeda/links/:id/decide`), in one transaction under the
 * processor lock (a live event never interleaves with a decision). Confirm links a business (existing, or created from the Hospeda data
 * with the «Agregar negocio» logic), sets its status from the current projection, resolves its pending sale, tells the attributed seller
 * and writes the business journal; on an already confirmed link it corrects attribution, base and marks, or moves the link to another
 * business (the one it leaves only changes with `previousAccountStatus`). Dismiss / restore discard a suggestion or bring it back.
 */

type Trx=Transaction<DB>;
type Actor={id:number;email:string;displayName:string;role:'admin'|'user'};
type Input=z.output<typeof decideSchema>;
type Confirm=Extract<Input,{action:'confirm'}>;
/** 409 when another admin decided the link first. */
export const LINK_CHANGED_MESSAGE='Otro admin cambió este cliente mientras lo mirabas. Cargá lo último y volvé a decidir.';

const ref=(account:Pick<AccountRow,'id'|'nombre'|'status'>):LinkAccountRef=>({id:String(account.id),code:businessCode(account.id),name:account.nombre,status:account.status});
const json=(value:unknown)=>sql<Json>`${JSON.stringify(value)}::text::jsonb`;
const validEmail=(value:string|null|undefined)=>value&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())?value.trim():null;

/** 400 when the attributed person is not an active seller. */
export const SELLER_ONLY_MESSAGE='La venta solo se puede atribuir a un vendedor activo. Los admins no reciben atribución: elegí un vendedor.';

/**
 * The seller of an attribution: an active user with role `user` (never an admin, owner decision) who accepted her invitation, by email
 * (case-insensitive), with her stored email. 400 `SELLER_NOT_ALLOWED` otherwise.
 */
async function attributedSeller(trx:Trx,email:string):Promise<{email:string;displayName:string}> {
 const user=await trx.selectFrom('users').select(['email','displayName']).where(sql<boolean>`lower(email)=lower(${email})`).where('role','=','user').where('deactivatedAt','is',null).where(acceptedInvitation('users')).executeTakeFirst();
 if(!user)throw new WorkflowError(SELLER_ONLY_MESSAGE,400,'SELLER_NOT_ALLOWED');
 return user;
}

/** A live business by id (404 / 400 when it is trashed or merged). */
async function liveAccount(trx:Trx,accountId:string):Promise<AccountRow> {
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',accountId).executeTakeFirst();
 if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
 if(account.deletedAt||account.mergedIntoId)throw new WorkflowError('Ese negocio está en la Papelera o fue fusionado. Elegí otro.',400,'ACCOUNT_NOT_LIVE');
 return account;
}

/** «Agregar negocio» from the Hospeda data (`createAccount`: rubro, duplicates and No contactar checks); the responsible is the attributed seller. */
async function createFromHospeda(trx:Trx,{link,actor,input,responsible}:{link:LinkRow;actor:Actor;input:Extract<NonNullable<Confirm['business']>,{kind:'create'}>;responsible:string|null}):Promise<string> {
 const [user,listing]=await Promise.all([
  trx.selectFrom('hospedaUsers').selectAll().where('userId','=',link.userId).executeTakeFirst(),
  trx.selectFrom('hospedaListings').selectAll().where('ownerUserId','=',link.userId).where('vertical','=',link.vertical).orderBy('updatedAt','desc').executeTakeFirst(),
 ]);
 if(user?.closed)throw new WorkflowError('La cuenta de Hospeda está cerrada: no hay datos para crear el negocio. Elegí uno existente.',400,'HOSPEDA_ACCOUNT_CLOSED');
 const rubro=input.rubro??HOSPEDA_VERTICAL_RUBRO[link.vertical];
 if(!rubro)throw new WorkflowError('Elegí el rubro del negocio.',400,'RUBRO_REQUIRED');
 const personName=user?.displayName?.trim()||[user?.firstName,user?.lastName].filter(Boolean).join(' ').trim()||undefined;
 const nombre=listing?.name?.trim()||personName||`Cliente de Hospeda (${hospedaVerticalLabel({vertical:link.vertical})})`;
 const created=await createAccount(trx,actor,{action:'account_save',nombre:nombre.slice(0,300),rubro:rubro as (typeof myBusinessRubros)[number],ciudad:listing?.city??user?.city??null,
  telefono:listing?.phone??user?.mobilePhone??user?.workPhone??null,whatsapp:listing?.whatsapp??user?.whatsapp??null,email:validEmail(listing?.email)??validEmail(user?.email),
  sitioWeb:listing?.publicUrl??null,assignedUserEmail:responsible,confirmDuplicate:input.confirmDuplicate,...(personName?{personName:personName.slice(0,300)}:{})});
 return created.id;
}

/** Journal row of a link decision on a business (shown to admins in its Historia). */
async function journalLink(trx:Trx,{accountId,actor,link,decision,summary,before,after}:{accountId:string;actor:Actor;link:LinkRow;decision:string;summary:string;before:unknown;after:unknown}):Promise<void> {
 await trx.insertInto('crmCommercialJournal').values({accountId,action:'hospeda_link_decided',actorEmail:actor.email,actorName:actor.displayName,
  metadata:json({linkId:String(link.id),userId:link.userId,vertical:link.vertical,decision,summary,before,after})}).execute();
}

const linkSnapshot=(link:Pick<LinkRow,'status'|'accountId'|'attribution'|'sellerEmail'|'commissionBase'|'fichaCompleta'|'note'>)=>({status:link.status,accountId:link.accountId?String(link.accountId):null,
 attribution:link.attribution,sellerEmail:link.sellerEmail,commissionBase:link.commissionBase,fichaCompleta:link.fichaCompleta,note:link.note});
/** «Venta de Ana · base precio de lista · ficha completa» */
const attributionText=({attribution,sellerName,commissionBase,fichaCompleta}:{attribution:'seller'|'none';sellerName:string|null;commissionBase:'list'|'charged';fichaCompleta:boolean})=>
 [attribution==='seller'?`Venta de ${sellerName}`:'No es venta de un vendedor',`base ${commissionBase==='list'?'precio de lista':'lo cobrado'}`,...(fichaCompleta?['ficha completa']:[])].join(' · ');

/** Confirms (or corrects / moves) a link. */
async function confirmLink(trx:Trx,{link,input,actor}:{link:LinkRow;input:Confirm;actor:Actor}):Promise<DecideOutput> {
 const wasConfirmed=link.status==='confirmed';
 if(link.status==='dismissed')throw new WorkflowError('Este cliente está descartado. Recuperalo antes de vincularlo.',409,'LINK_DISMISSED');
 if(!input.business&&!wasConfirmed)throw new WorkflowError('Elegí el negocio o creá uno con los datos de Hospeda.',400,'BUSINESS_REQUIRED');
 let created=false,targetId:string;
 if(input.business?.kind==='create'){
  if(input.attribution==='seller'&&!input.sellerEmail)throw new WorkflowError('Elegí el vendedor de la venta.',400,'SELLER_REQUIRED');
  const responsible=input.attribution==='seller'?(await attributedSeller(trx,input.sellerEmail!)).email:null;
  targetId=await createFromHospeda(trx,{link,actor,input:input.business,responsible});created=true;
 }else targetId=input.business?.accountId??String(link.accountId);
 const previousId=wasConfirmed&&link.accountId&&String(link.accountId)!==targetId?String(link.accountId):null;
 if(input.previousAccountStatus&&!previousId)throw new WorkflowError('El estado del negocio anterior solo corresponde al mover el vínculo a otro negocio.',400);
 await lockAccounts(trx,[targetId,previousId]);
 const account=await liveAccount(trx,targetId);
 const sellerEmail=input.attribution==='seller'?input.sellerEmail??account.assignedUserEmail:null;
 if(input.attribution==='seller'&&!sellerEmail)throw new WorkflowError('El negocio no tiene responsable: elegí el vendedor de la venta.',400,'SELLER_REQUIRED');
 const seller=sellerEmail?await attributedSeller(trx,sellerEmail):undefined;
 const next={status:'confirmed' as const,accountId:account.id,attribution:input.attribution,sellerEmail:seller?.email??null,commissionBase:input.commissionBase,fichaCompleta:input.fichaCompleta,note:input.note?.trim()||null};
 const updated=await trx.updateTable('hospedaLinks').set({...next,decidedByEmail:actor.email,decidedAt:sql`now()`,version:sql`version+1`,updatedAt:sql`now()`}).where('id','=',link.id).returningAll().executeTakeFirstOrThrow();
 // The business takes the strongest status of its confirmed links when this one is newly linked (first confirmation or a move). A
 // correction never sets a status, except that a change of attribution or seller re-resolves a pending sale.
 const linkedNow=!wasConfirmed||previousId!==null;
 const sellerChanged=(link.sellerEmail??'').toLowerCase()!==(seller?.email??'').toLowerCase();
 const attributionChanged=wasConfirmed&&(link.attribution!==updated.attribution||sellerChanged);
 let applied:AppliedHospedaState|null=null,staleExpiry=false;
 if(linkedNow||(attributionChanged&&account.status==='sold_pending')){
  const client=await loadClientState(trx,{userId:link.userId,vertical:link.vertical});
  // Owner decision: a trial that ended unpaid more than 30 days ago changes no status and creates no task on confirm (a pending sale is still rejected).
  staleExpiry=isStaleTrialExpiry({client});
  const own=staleExpiry?null:statusFromProjection({client});
  const others=await otherLinksTarget(trx,{accountId:String(account.id),exceptLinkId:String(link.id)});
  const change=confirmTarget({own,others,accountStatus:account.status});
  applied=await applyHospedaState(trx,{account,link:updated,change,actorEmail:actor.email,staleExpiry:staleExpiry&&!change});
 }
 let previous:AccountRow|null=null;
 if(previousId){
  previous=await trx.selectFrom('crmAccounts').selectAll().where('id','=',previousId).executeTakeFirstOrThrow();
  // A pending sale on the business the link leaves is rejected as «atribuida a otro / sin vendedor» (no retake task) and the business
  // returns to its pre-sale status, before any status the admin chose for it. A status is never set straight from «Vendido · por confirmar».
  if(previous.status==='sold_pending'){
   await applyHospedaState(trx,{account:previous,link:{attribution:'none',sellerEmail:null},change:null,actorEmail:actor.email});
   previous=await trx.selectFrom('crmAccounts').selectAll().where('id','=',previousId).executeTakeFirstOrThrow();
  }
  if(input.previousAccountStatus&&input.previousAccountStatus!==previous.status){
   if(previous.status==='sold_pending')throw new WorkflowError(`${businessCode(previousId)} sigue en «Vendido · por confirmar»: decidí su venta antes de cambiarle el estado.`,409,'PREVIOUS_SOLD_PENDING');
   await setStateChangeOrigin(trx,{origin:'manual',cause:`El vínculo con Hospeda pasó a ${businessCode(account.id)}`});
   previous=await trx.updateTable('crmAccounts').set({status:input.previousAccountStatus,updatedAt:sql`now()`}).where('id','=',previousId).returningAll().executeTakeFirstOrThrow();
  }
  await journalLink(trx,{accountId:previousId,actor,link,decision:'moved_out',summary:`El vínculo con Hospeda (${hospedaVerticalLabel({vertical:link.vertical})}) pasó a ${businessCode(account.id)} ${account.nombre}`,before:linkSnapshot(link),after:linkSnapshot(updated)});
 }
 const what=attributionText({attribution:input.attribution,sellerName:seller?.displayName??null,commissionBase:input.commissionBase,fichaCompleta:input.fichaCompleta});
 const head=!wasConfirmed?'Vínculo con Hospeda confirmado':previousId?`Vínculo con Hospeda movido desde ${businessCode(previousId)}`:'Vínculo con Hospeda corregido';
 await journalLink(trx,{accountId:String(account.id),actor,link,decision:!wasConfirmed?'confirmed':previousId?'moved_in':'corrected',summary:`${head} (${hospedaVerticalLabel({vertical:link.vertical})}): ${what}.${staleExpiry?` ${STALE_TRIAL_EXPIRY_CAUSE}.`:''}`,before:linkSnapshot(link),after:linkSnapshot(updated)});
 // The attributed seller hears about it when the sale becomes hers (new link, a move, or a different seller); the previous seller hears she lost it.
 if(seller&&(linkedNow||sellerChanged)){
  const status:BusinessStatus=applied?.status??account.status;
  await createNotice(trx,{userEmail:seller.email,kind:'hospeda_link_decided',accountId:String(account.id),link:`/accounts/${account.id}`,
   title:`Te atribuimos la venta de ${account.nombre}`,body:`${businessCode(account.id)} quedó vinculado con su cuenta de Hospeda. Estado: ${businessStatusLabels[status]}.`});
 }
 if(wasConfirmed&&link.sellerEmail&&sellerChanged)await createNotice(trx,{userEmail:link.sellerEmail,kind:'hospeda_link_decided',accountId:String(account.id),link:`/accounts/${account.id}`,
  title:`Ya no tenés atribuida la venta de ${account.nombre}`,body:`Un admin corrigió el vínculo de ${businessCode(account.id)} con Hospeda: ${seller?`la venta quedó a nombre de ${seller.displayName}`:'no es venta de un vendedor'}.`});
 const finalAccount=await trx.selectFrom('crmAccounts').select(['id','nombre','status']).where('id','=',String(account.id)).executeTakeFirstOrThrow();
 return {link:{id:String(updated.id),version:updated.version,status:updated.status,accountId:String(account.id)},account:ref(finalAccount),previousAccount:previous?ref(previous):null,created,
  task:applied?.task?{id:applied.task.id,title:applied.task.title,dueDate:applied.task.dueDate}:null,sale:applied?.sale?{outcome:applied.sale.outcome}:null};
}

/**
 * Applies one decision. Locks the processor, then the link (404), checks `expectedVersion` (409 `LINK_CHANGED`) and runs the action.
 * Dismiss only from «Por vincular» (a confirmed link is corrected, not discarded); restore only from dismissed, with fresh candidates.
 */
export async function decideHospedaLink(trx:Trx,{linkId,input,actor}:{linkId:string;input:Input;actor:Actor}):Promise<DecideOutput> {
 await lockHospedaProcessor(trx);
 const link=await trx.selectFrom('hospedaLinks').selectAll().where('id','=',linkId).forUpdate().executeTakeFirst();
 if(!link)throw new WorkflowError('No encontramos ese cliente de Hospeda.',404);
 if(link.version!==input.expectedVersion)throw new WorkflowError(LINK_CHANGED_MESSAGE,409,'LINK_CHANGED');
 if(input.action==='confirm'){
  const output=await confirmLink(trx,{link,input,actor});
  // Spec 113 phase 2a: a confirmation or correction (attribution, seller, base, ficha) recomputes the client's earnings and the quantity
  // batches of the previous and the current seller, with compensating rows (never edits).
  await reconcileClientEarnings(trx,{userId:link.userId,vertical:link.vertical,previousSellerEmail:link.attribution==='seller'?link.sellerEmail:null});
  return output;
 }
 const empty={account:null,previousAccount:null,created:false,task:null,sale:null};
 if(input.action==='dismiss'){
  if(link.status!=='suggested')throw new WorkflowError(link.status==='confirmed'?'Un cliente vinculado no se descarta: corregí su vínculo.':'Este cliente ya está descartado.',409,'LINK_NOT_SUGGESTED');
  const row=await trx.updateTable('hospedaLinks').set({status:'dismissed',decidedByEmail:actor.email,decidedAt:sql`now()`,note:input.note?.trim()||link.note,version:sql`version+1`,updatedAt:sql`now()`})
   .where('id','=',link.id).returning(['id','version','status']).executeTakeFirstOrThrow();
  return {...empty,link:{id:String(row.id),version:row.version,status:row.status,accountId:null}};
 }
 if(link.status!=='dismissed')throw new WorkflowError('Solo se puede recuperar un cliente descartado.',409,'LINK_NOT_DISMISSED');
 const row=await trx.updateTable('hospedaLinks').set({status:'suggested',decidedByEmail:actor.email,decidedAt:sql`now()`,version:sql`version+1`,updatedAt:sql`now()`})
  .where('id','=',link.id).returning(['id','version','status']).executeTakeFirstOrThrow();
 await suggestHospedaLink(trx,{userId:link.userId,vertical:link.vertical,mode:'refresh'});
 return {...empty,link:{id:String(row.id),version:row.version,status:row.status,accountId:null}};
}
