import {communicationHowLabels,communicationOutcomeLabels,type CommunicationHow,type CommunicationOutcome} from './businessStatus';

/**
 * «Contacto reciente» of the composer (owner decision 2026-12-02, spec 111): besides the messages, a contact logged with «Registrar
 * comunicación» (`crm_activities`) inside the same `recentContactHours` window warns before starting another one. Client-safe.
 */

/** A registered communication as the communication detail returns it: no user names or emails, only whether the viewer registered it. */
export type RecentActivity={id:string;how:CommunicationHow;outcome:CommunicationOutcome;occurredAt:Date|string;contactIds:string[];byViewer:boolean};

/** Composer channels a `how` is tied to; a call, in person or «Otro» is a contact with the business whatever channel is about to be used. */
const channelOfHow:Partial<Record<CommunicationHow,string>>={whatsapp:'whatsapp',instagram:'instagram'};

/**
 * The newest registered communication that counts as a recent contact for this composer: inside the window, for the same channel when the
 * `how` is a channel (WhatsApp, Instagram), and for the same person when both the activity and the composer name one.
 */
export function recentRegisteredContact({activities,channel,contactId,hours,now=Date.now()}:{activities:readonly RecentActivity[];channel:string;contactId:string|null;hours:number;now?:number}):RecentActivity|null {
 const fresh=activities.filter(activity=>{
  const at=new Date(activity.occurredAt).getTime();
  if(!(now-at<hours*3600000))return false;
  const tied=channelOfHow[activity.how];
  if(tied&&tied!==channel)return false;
  return !(contactId&&activity.contactIds.length&&!activity.contactIds.includes(contactId));
 });
 return fresh.sort((a,b)=>new Date(b.occurredAt).getTime()-new Date(a.occurredAt).getTime())[0]??null;
}

/** «Vos registraste» / «Otra persona del equipo registró»: never a name. */
export const recentActivityActor=({activity}:{activity:Pick<RecentActivity,'byViewer'>}):string=>activity.byViewer?'Vos registraste':'Otra persona del equipo registró';

/** What was registered: «WhatsApp · hablamos». */
export const recentActivityText=({activity}:{activity:Pick<RecentActivity,'how'|'outcome'>}):string=>`${communicationHowLabels[activity.how]} · ${communicationOutcomeLabels[activity.outcome].toLowerCase()}`;
