import {businessStatusLabels,communicationHowLabels,communicationOutcomeLabels,isSellerLockedStatus,type BusinessStatus,type CommunicationHow} from './businessStatus';
import {BUSINESS_DATA_FIELD_LABELS} from './businessDataFields';
import {postponeReasonLabels} from './workflowCatalogs';
import {CRM_TIME_ZONE,localDay} from './workDates';
import type {TimelineItem,TimelineStatusOrigin} from '../endpoints/business_timeline_GET.schema';

/**
 * Spec 111 §Ficha: pure view rules of the business record (header, channels, «Próxima tarea», timeline lines, manual status menu and
 * the special-case banners). Client-safe: only pure modules are imported at runtime.
 */

/** A contact channel of the record, in the mockup order. */
export type RecordChannel='whatsapp'|'call'|'instagram'|'email';
/** Button label of each channel. */
export const RECORD_CHANNEL_LABELS:Readonly<Record<RecordChannel,string>>={whatsapp:'WhatsApp',call:'Llamar',instagram:'Instagram',email:'Email'};
/** Reason shown on every disabled contact action of a No contactar business. */
export const DNC_ACTION_REASON='Pidió que no lo contactemos más. Solo un admin puede quitar esta marca.';
/** Shown under a seller's record while the business is archived. */
export const ARCHIVED_ACTION_REASON='El negocio está archivado. Solo un admin puede registrar o editar.';

type ChannelSource={account:{telefono:string|null;whatsapp:string|null;perfilInstagram:string|null;email:string|null};contacts:readonly {phone:string|null;email:string|null;deletedAt?:unknown}[]};
const filled=(value:string|null|undefined)=>!!value?.trim();

/** Why each channel button is off (empty string = available). WhatsApp and Llamar use any phone of the business or its people. */
export function recordChannelState({account,contacts}:ChannelSource):Record<RecordChannel,string> {
 const people=contacts.filter(c=>!c.deletedAt);
 const phone=filled(account.telefono)||filled(account.whatsapp)||people.some(c=>filled(c.phone));
 const email=filled(account.email)||people.some(c=>filled(c.email));
 return {
  whatsapp:phone?'':'El negocio no tiene teléfono cargado.',call:phone?'':'El negocio no tiene teléfono cargado.',
  instagram:filled(account.perfilInstagram)?'':'El negocio no tiene Instagram cargado.',email:email?'':'El negocio no tiene email cargado.',
 };
}

/** Shown on the contact actions of someone else's business. */
export const OTHER_OWNER_ACTION_REASON='Solo su responsable o un admin puede registrar en este negocio.';
/** Business field the «Agregar …» action of each channel edits: Llamar edits «Teléfono fijo» (any phone of the business enables both). */
export const ARCHIVED_ADD_REASON='Desarchivalo para agregar el dato.';
export const RECORD_CHANNEL_FIELDS={whatsapp:'whatsapp',call:'telefono',instagram:'perfilInstagram',email:'email'} as const satisfies Record<RecordChannel,string>;
/** A business field an «Agregar …» action focuses in the business data editor. */
export type RecordChannelField=typeof RECORD_CHANNEL_FIELDS[RecordChannel];
/** Label of the «Agregar …» action that replaces a channel the business has no data for. */
export const RECORD_CHANNEL_ADD_LABELS:Readonly<Record<RecordChannel,string>>={whatsapp:'Agregar WhatsApp',call:'Agregar teléfono fijo',instagram:'Agregar Instagram',email:'Agregar email'};

type RecordGate={account:{doNotContact:boolean;archivedAt?:unknown;deletedAt?:unknown};canModify:boolean;admin:boolean};
/** Why the record's actions are locked for this viewer (empty string = not locked): No contactar (sellers), archived or someone else's. */
export function recordLockedReason({account,canModify,admin}:RecordGate):string {
 if(account.doNotContact&&!admin)return DNC_ACTION_REASON;
 if(!canModify)return account.archivedAt?ARCHIVED_ACTION_REASON:OTHER_OWNER_ACTION_REASON;
 return '';
}

/** What one channel button does: open the channel, offer «Agregar …» for the missing data, or stay disabled with its reason. */
export type RecordChannelAction={kind:'open'}|{kind:'add';field:RecordChannelField;label:string}|{kind:'off';reason:string};
/**
 * Channel buttons of the record. A channel with data opens. A channel without data becomes «Agregar …» only for someone who can edit the
 * business (its responsible or an admin) on a business that is not archived, trashed or No contactar; adding data must never become a path
 * to contact a No contactar business. An archived business the viewer can edit (admin) says to unarchive it first. Every other case keeps
 * today's disabled button and reason. A person's phone or email still counts.
 */
export function recordChannelActions({account,contacts,canModify,admin}:ChannelSource&RecordGate):Record<RecordChannel,RecordChannelAction> {
 const base=recordChannelState({account,contacts}),locked=recordLockedReason({account,canModify,admin});
 const editable=canModify&&!account.doNotContact&&!account.archivedAt&&!account.deletedAt;
 const action=(channel:RecordChannel):RecordChannelAction=>{
  if(account.doNotContact)return {kind:'off',reason:DNC_ACTION_REASON};
  if(locked)return {kind:'off',reason:locked};
  if(!base[channel])return {kind:'open'};
  if(editable)return {kind:'add',field:RECORD_CHANNEL_FIELDS[channel],label:RECORD_CHANNEL_ADD_LABELS[channel]};
  // An admin can still edit an archived business, but data is added once it is back in the active list.
  return {kind:'off',reason:canModify&&account.archivedAt&&!account.deletedAt?ARCHIVED_ADD_REASON:base[channel]};
 };
 return {whatsapp:action('whatsapp'),call:action('call'),instagram:action('instagram'),email:action('email')};
}

/** Reads `?contact=` (Mis negocios) or `?register=` (user script v2): the channel action to open on load. */
export function requestedChannel({params}:{params:URLSearchParams}):{contact:RecordChannel|null;register:'whatsapp'|'call'|null} {
 const contact=params.get('contact'),register=params.get('register');
 const isChannel=(v:string|null):v is RecordChannel=>v==='whatsapp'||v==='call'||v==='instagram'||v==='email';
 return {contact:isChannel(contact)?contact:null,register:register==='whatsapp'||register==='call'?register:null};
}

/** «Carlos (dueño)»: the main person and her role, or null without people. */
export function mainPersonLabel({contacts}:{contacts:readonly {name:string;position:string|null;isPrimary:boolean;deletedAt?:unknown}[]}):string|null {
 const people=contacts.filter(c=>!c.deletedAt);
 const main=people.find(c=>c.isPrimary)??people[0];
 if(!main)return null;
 return main.position?.trim()?`${main.name} (${main.position.trim().toLowerCase()})`:main.name;
}

const WEEKDAYS=['dom','lun','mar','mié','jue','vie','sáb'] as const;
const addDays=(day:string,days:number):string=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
/** «vie 4/12». */
export const shortDay=({day}:{day:string}):string=>{const d=new Date(`${day}T12:00:00Z`);return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth()+1}`;};
/**
 * Toast sentence of a task a write created (smoke 3 m1): «Te agendamos …» when it is the actor's, «Le quedó agendada al responsable …»
 * when it is someone else's (an admin acting on a seller's business). Never names the other person.
 */
export const createdTaskSentence=({task}:{task:{title:string;dueDate:string;forActor?:boolean}}):string=>
 task.forActor===false?`Le quedó agendada al responsable “${task.title}” para el ${shortDay({day:task.dueDate})}.`:`Te agendamos “${task.title}” para el ${shortDay({day:task.dueDate})}.`;

/** Due day in words for the «Próxima tarea» banner: «hoy», «mañana», «ayer», «vencida desde lun 30/11» or «vie 4/12». */
export function relativeTaskDay({day,today}:{day:string;today:string}):string {
 if(day===today)return 'hoy';
 if(day===addDays(today,1))return 'mañana';
 if(day===addDays(today,-1))return 'ayer (vencida)';
 if(day<today)return `vencida desde ${shortDay({day})}`;
 return shortDay({day});
}

/** «Próxima tarea»: the earliest pending task (the server already orders overdue first) and how many more there are. */
export function nextTaskBanner<T extends {dueDate:string}>({tasks,today}:{tasks:readonly T[];today:string}):{task:T;more:number;when:string;overdue:boolean}|null {
 const [task]=tasks;
 if(!task)return null;
 return {task,more:tasks.length-1,when:relativeTaskDay({day:task.dueDate,today}),overdue:task.dueDate<today};
}

/** Short time label of a timeline entry, Argentine time: «hoy 10:42», «ayer 09:15», «mar 1/12 · 16:30», «3/10/2025». */
export function timelineWhen({at,now=new Date()}:{at:Date|string;now?:Date}):string {
 const date=new Date(at),day=localDay(date),today=localDay(now);
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:CRM_TIME_ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
 if(day===today)return `hoy ${time}`;
 if(day===addDays(today,-1))return `ayer ${time}`;
 if(day.slice(0,4)!==today.slice(0,4)){const [y,m,d]=day.split('-');return `${Number(d)}/${Number(m)}/${y}`;}
 return `${shortDay({day})} · ${time}`;
}

const CHANNEL_NAMES:Readonly<Record<string,string>>={whatsapp:'WhatsApp',email:'email',social:'Instagram',instagram:'Instagram',call:'teléfono',other:'otro canal'};
/** «WhatsApp», «email», «Instagram». */
export const channelName=(channel:string):string=>CHANNEL_NAMES[channel]??channel;

const HOW_TITLES:Readonly<Record<CommunicationHow,string>>={in_person:'Fuiste en persona',call:'Llamaste',whatsapp:'Hablaron por WhatsApp',instagram:'Hablaron por Instagram',other:'Otro contacto'};
/** Icon family of a timeline entry (CSS tone). */
export type TimelineTone='whatsapp'|'email'|'instagram'|'visit'|'call'|'note'|'system'|'other';
/** What one timeline row shows. `bubble` is a message text («in» = received). Admin names never appear (the server already masks them). */
export type TimelineLine={tone:TimelineTone;title:string;tag:string|null;tagTone:'plain'|'status';subtitle:string|null;text:string|null;bubble:'in'|'out'|null};

const channelTone=(channel:string):TimelineTone=>channel==='whatsapp'?'whatsapp':channel==='email'?'email':channel==='social'||channel==='instagram'?'instagram':'other';
const howTone:Readonly<Record<CommunicationHow,TimelineTone>>={in_person:'visit',call:'call',whatsapp:'whatsapp',instagram:'instagram',other:'other'};

/** Origin line of a status change (spec 111 §Ficha, Historia). */
export function statusOriginLabel({origin,actorName,reason}:{origin:TimelineStatusOrigin;actorName?:string|null;reason?:string|null}):string {
 switch(origin){
  case 'automatic':return 'Automático, al registrar la comunicación';
  case 'seller':return `Cambiado a mano por ${actorName?.trim()||'el vendedor'}`;
  case 'admin':return 'Cambiado por el admin';
  case 'sale_confirmed':return 'Confirmado por el admin';
  case 'sale_rejected':return `Rechazado por el admin${reason?.trim()?`: ${reason.trim()}`:''}`;
  case 'hospeda':return 'Automático, desde Hospeda';
 }
}

/** Subtitle of a line written by the assistant: «{actor} · vía asistente», or «vía asistente» alone when the actor name is hidden. */
const viaLabel=({actor,via}:{actor:string|null|undefined;via?:boolean}):string|null=>via?(actor?`${actor} · vía asistente`:'vía asistente'):actor??null;

/** Maps one timeline item to its row. */
export function timelineLine({item}:{item:TimelineItem}):TimelineLine {
 const base={tag:null,tagTone:'plain' as const,subtitle:null,text:null,bubble:null};
 switch(item.kind){
  case 'inbound':return {...base,tone:channelTone(item.channel),title:`Te respondió por ${channelName(item.channel)}`,subtitle:item.subject,text:item.text,bubble:'in'};
  case 'outbound':return {...base,tone:channelTone(item.channel),title:`Le escribiste por ${channelName(item.channel)}`,subtitle:item.subject,text:item.text,bubble:'out'};
  case 'communication':return {...base,tone:howTone[item.how],title:HOW_TITLES[item.how],tag:communicationOutcomeLabels[item.outcome],tagTone:item.outcome==='interested'||item.outcome==='sold'?'status':'plain',
   subtitle:item.byAdmin?'Registrado por el admin':item.actorName?`Registrado por ${item.actorName}`:null,text:item.note};
  case 'note':return {...base,tone:'note',title:'Nota',subtitle:item.byAdmin?'Del admin':item.authorName,text:item.body};
  case 'status_change':return {...base,tone:'system',title:`Estado: ${item.from?businessStatusLabels[item.from]+' → ':''}${businessStatusLabels[item.to]}`,
   subtitle:statusOriginLabel({origin:item.origin,actorName:item.actorName,reason:item.reason}),text:item.origin!=='sale_rejected'&&item.reason?`Motivo: ${item.reason}`:null};
  case 'verified':return {...base,tone:'system',title:item.verified?'Marcado como verificado':'Se quitó la marca de verificado',subtitle:item.actorName};
  case 'assignment':return {...base,tone:'system',title:item.toName?`Negocio asignado a ${item.toName}`:'El negocio quedó sin responsable',subtitle:viaLabel({actor:item.fromName?`Antes: ${item.fromName}`:null,via:item.viaAssistant})};
  case 'dnc':return {...base,tone:'system',title:item.doNotContact?'Pidió que no lo contactemos más':'Se quitó la marca No contactar',text:item.reason};
  case 'referral':return {...base,tone:'system',title:referralTimelineTitle({item})};
  case 'business_created':return {...base,tone:'system',title:'Negocio cargado',subtitle:viaLabel({actor:item.actorName,via:item.viaAssistant})};
  case 'person':return {...base,tone:'system',title:`${item.added?'Persona agregada':'Persona editada'}${item.personName?`: ${item.personName}`:''}`,subtitle:viaLabel({actor:item.actorName,via:item.viaAssistant})};
  case 'data_updated':return {...base,tone:'system',title:`Datos actualizados: ${item.fields.map(field=>BUSINESS_DATA_FIELD_LABELS[field]??field).join(', ')}`,subtitle:viaLabel({actor:item.actorName,via:item.viaAssistant})};
  case 'task_created':return {...base,tone:'system',title:`Tarea creada: ${item.title}`,subtitle:`Para el ${shortDay({day:item.dueDate})}`};
  case 'task_postponed':return {...base,tone:'system',title:`Pospuesta: ${postponeReasonLabels[item.reasonCode as keyof typeof postponeReasonLabels]??item.reasonCode}`,
   subtitle:`${item.title}: del ${shortDay({day:item.fromDate})} al ${shortDay({day:item.toDate})}`,text:item.reasonText};
  case 'archived':return {...base,tone:'system',title:item.archived?'Negocio archivado':'Negocio desarchivado',subtitle:item.byAdmin?'Por el admin':item.actorName,text:item.reason?`Motivo: ${item.reason}`:null};
  case 'task_cancelled':return {...base,tone:'system',title:`Tarea cancelada: ${item.title}`,text:item.reason};
  case 'hospeda_link':return {...base,tone:'system',title:item.summary||'Vínculo con Hospeda',subtitle:item.actorName};
  case 'channel_opened':return {...base,tone:channelTone(item.channel),title:`${channelName(item.channel)} abierto · envío no confirmado`,subtitle:'Intento: no cuenta como contacto',tag:'Intento',tagTone:'plain'};
 }
}

/** «Llamaste · No atendió» style label used by tests and the phone layout. */
export const communicationLabel=({how,outcome}:{how:CommunicationHow;outcome:keyof typeof communicationOutcomeLabels}):string=>`${communicationHowLabels[how]} · ${communicationOutcomeLabels[outcome].toLowerCase()}`;

/** One option of the manual status menu. */
export type StatusMenuOption={status:BusinessStatus;disabled:boolean};
/**
 * Options of the manual status menu (tablero 6 A, M6). Sellers: Nuevo, Contactado, En conversación, Interesado, Aceptó, No le interesa, all disabled while
 * the business is sold_pending or client («Solo un admin puede cambiarlo»). Admins also get Cliente and can pick anything.
 * The current status is listed but not selectable.
 */
export function statusMenuOptions({status,admin}:{status:BusinessStatus;admin:boolean}):{options:StatusMenuOption[];locked:boolean} {
 const locked=!admin&&isSellerLockedStatus({status});
 const order:BusinessStatus[]=admin?['new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested']:['new','contacted','in_conversation','interested','sold_pending','not_interested'];
 // Spec 113: from En prueba a sale cannot start (Aceptó), and a pending sale reaches En prueba only by linking Hospeda; only an admin sets En prueba.
 return {locked,options:order.filter(s=>!(status==='trial'&&s==='sold_pending')&&!(status==='sold_pending'&&s==='trial')).map(s=>({status:s,disabled:locked||s===status}))};
}

/** Day of an instant in words for the banners: «el viernes 27/11». */
export function bannerDay({at,now=new Date()}:{at:Date|string;now?:Date}):string {
 const day=localDay(new Date(at)),today=localDay(now);
 if(day===today)return 'hoy';
 if(day===addDays(today,-1))return 'ayer';
 const names=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'] as const;
 const d=new Date(`${day}T12:00:00Z`);
 return `el ${names[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth()+1}`;
}

/** Banner of a sale waiting for the admin (tablero 6 C). */
export function soldPendingBanner({soldAt,previousStatus,now,mine=true,markedByMe=true,sellerName=null}:{soldAt:Date|string;previousStatus:BusinessStatus;now?:Date;/** Smoke 3 m1: the viewer is the seller the sale counts for. */mine?:boolean;/** Smoke 3 m1: the viewer marked it. */markedByMe?:boolean;sellerName?:string|null}):{title:string;detail:string} {
 if(!mine)return {title:`Este negocio aceptó ${bannerDay({at:soldAt,now})}, con ${sellerName||'su vendedor'}. Falta que empiece en Hospeda.`,
  detail:`La venta cuenta cuando se suscribe y paga. Si no correspondía, se rechaza desde «Para revisar»: vuelve a ${businessStatusLabels[previousStatus]} y se le avisa al vendedor por qué.`};
 return {title:`${markedByMe?'Marcaste':'El admin marcó'} que este negocio aceptó ${bannerDay({at:soldAt,now})}. Falta que empiece en Hospeda y un admin lo vincule.`,
  detail:`La venta cuenta cuando se suscribe y paga. Si el admin lo rechaza, vuelve a ${businessStatusLabels[previousStatus]} y te avisamos por qué.`};
}

/** Banner of a No contactar business (tablero 6 D). `since` is the day the mark was recorded, when the loaded history has it. */
export function dncBanner({since}:{since?:Date|string|null}):{title:string;detail:string} {
 const day=since?(()=>{const [,m,d]=localDay(new Date(since)).split('-');return ` (${Number(d)}/${Number(m)})`;})():'';
 return {title:`Pidió que no lo contactemos más${day}. No se le pueden mandar mensajes ni registrar comunicaciones.`,detail:'Solo un admin puede quitar esta marca.'};
}

/** Title of a referral entry of Historia: started (in its mode), switched between modes, or ended (help closed / given back). */
export function referralTimelineTitle({item}:{item:{referred:boolean;mode?:'help'|'handover'|null;previousMode?:'help'|'handover'|null}}):string {
 if(item.referred&&item.previousMode&&item.mode&&item.previousMode!==item.mode)return item.mode==='handover'?'El admin se quedó con el negocio':'Volvió a «Pedir ayuda al admin»';
 if(item.referred)return item.mode==='handover'?'Se lo pasaron al admin':item.mode==='help'?'Pidieron ayuda al admin':'Derivado al admin';
 return item.previousMode==='handover'?'El admin lo devolvió':item.previousMode==='help'?'El admin cerró la ayuda':'Se quitó la derivación';
}
