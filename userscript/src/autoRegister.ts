import { ApiError, registerBatch, type Match } from "./api";
import { cachedTranscript, withTranscript } from "./previewAudio";
import { cacheAccepted, filterCached, registrationMessages } from "./register";
import { getConversationPanel, outboundDeliveryState, readChat } from "./selectors";

export const AUTO_QUIET_MS=5000,AUTO_RATE_MS=10000;
export class AutoRegisterController {
 private observer:MutationObserver|null=null; private timer=0; private lastBatch=0; private stopped=false;
 /** Ids the server rejected (voided before, older than the start mark): never resent while this chat stays open. */
 private readonly rejected=new Set<string>();
 constructor(private readonly base:string,private readonly token:string,private readonly accountId:string,private readonly since:string,private readonly chatKey:string,private readonly current:()=>string,private readonly status:(message:string)=>void,private readonly onRegistered:(count:number)=>void=()=>{},/** Ids the CRM has after each batch: a note transcribed while it was being registered is completed then. */private readonly onAccepted:(ids:string[])=>void=()=>{}){}
 start():void{this.stop();this.stopped=false;const panel=getConversationPanel();if(!panel)return;this.observer=new MutationObserver(()=>this.changed());this.observer.observe(panel,{subtree:true,childList:true,attributes:true,attributeFilter:["data-id","data-icon"]});this.changed();}
 stop():void{this.stopped=true;this.observer?.disconnect();this.observer=null;window.clearTimeout(this.timer);}
 private changed():void{window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>{void this.flush();},AUTO_QUIET_MS);}
 private async flush():Promise<void>{if(this.stopped||this.current()!==this.chatKey)return;const chat=readChat();if(!chat.ok)return;const panel=getConversationPanel();if(!panel)return;const rows=[...panel.querySelectorAll<HTMLElement>("[data-id]")].filter(row=>!row.parentElement?.closest("[data-id]"));// A message without a readable time could be old history: only the manual preview registers it.
const ready=chat.messages.filter(m=>!!m.sentAt&&new Date(m.sentAt)>=new Date(this.since)&&!this.rejected.has(m.externalId)).filter(m=>{if(m.direction!=="out")return true;const row=rows.find(r=>r.getAttribute("data-id")===m.externalId);return !!row&&outboundDeliveryState(row)==="sent";});const fresh=filterCached(ready);if(!fresh.length)return;const delay=Math.max(0,AUTO_RATE_MS-(Date.now()-this.lastBatch));if(delay){this.timer=window.setTimeout(()=>void this.flush(),delay);return;}this.lastBatch=Date.now();
  const batch=fresh.slice(0,50);if(this.stopped||this.current()!==this.chatKey)return;let attempt=0;while(attempt<3){try{const response=await registerBatch(this.base,this.token,{accountId:this.accountId,chat:{title:chat.title,phone:chat.phone},messages:registrationMessages(batch.map(m=>withTranscript(m,cachedTranscript(`${this.accountId}:${m.externalId}`)))),automatic:true});cacheAccepted(response.results);this.onAccepted(response.results.filter(r=>r.status!=="rejected").map(r=>r.externalId));for(const r of response.results)if(r.status==="rejected")this.rejected.add(r.externalId);this.onRegistered(response.results.filter(r=>r.status==="created").length);this.status("");if(response.results.some(r=>r.status==="rejected"))this.status(response.results.filter(r=>r.status==="rejected").map(r=>r.reason).join(" "));if(fresh.length>50)this.changed();break;}catch(error){if(error instanceof ApiError&&error.status===409){this.stopped=true;this.status(error.message);return;}attempt++;if(attempt>=3){this.stopped=true;this.status(`No pude registrar ${batch.length} mensajes. Registralos con «Registrar mensajes».`);return;}await new Promise(resolve=>window.setTimeout(resolve,500*2**(attempt-1)));if(this.stopped||this.current()!==this.chatKey)return;}}
 }
}
/** Why the panel is (not) registering by itself; each code has its own notice and, for `auto_disabled`, a one-click fix. */
export type AutoKind="active"|"several"|"no_business"|"global_disabled"|"auto_disabled"|"do_not_contact"|"archived"|"not_eligible";
export type AutoState={active:boolean;message:string;kind:AutoKind};
export const AUTO_MESSAGES:Readonly<Record<Exclude<AutoKind,"active"|"several">,string>>={
 no_business:"Este chat no tiene un negocio asociado, así que sus mensajes no se registran solos. Asocialo o creá el negocio en el CRM.",
 global_disabled:"Un administrador apagó el registro automático para todos. Registrá los mensajes a mano desde «Registrar mensajes».",
 auto_disabled:"Los mensajes de este chat NO se registran en el CRM hasta que lo prendas.",
 do_not_contact:"Este negocio tiene «No contactar» o una restricción: sus mensajes no se registran solos.",
 archived:"Este negocio está archivado: sus mensajes no se registran solos.",
 not_eligible:"Este negocio todavía no admite registro automático. Registrá los mensajes a mano; cuando pueda, se activa solo."
};
export const severalMessage=(count:number)=>`Este chat coincide con ${count} negocios. Elegí uno arriba: el registro automático necesita un solo negocio.`;
/** Reads the server's eligibility (`autoRegister.reason`) and the business flags already in the context to name the exact cause. */
export function autoEligibility(match:Match|null,matches:Match[],preference:boolean):AutoState{
 const off=(kind:Exclude<AutoKind,"active"|"several">):AutoState=>({active:false,message:AUTO_MESSAGES[kind],kind});
 if(matches.length>1)return{active:false,message:severalMessage(matches.length),kind:"several"};
 if(!match)return off("no_business");
 const reason=match.autoRegister?.reason;
 if(reason==="global_disabled")return off("global_disabled");
 if(reason==="auto_disabled")return off("auto_disabled");
 if(reason){if(match.doNotContact||match.restrictionActive)return off("do_not_contact");if(match.archived)return off("archived");return off("not_eligible");}
 if(!preference||!match.autoRegister?.enabled)return off("auto_disabled");
 return{active:true,message:"Registro automático activo",kind:"active"};
}
/** Where «Ver en la Bandeja» goes: the CRM inbox opened on that business. */
export const inboxUrl=({base,accountId}:{base:string;accountId:string})=>`${base}/inbox?account=${encodeURIComponent(accountId)}`;
/** Confirmation shown for a few seconds after a batch was accepted. */
export const registeredMessage=(count:number)=>count===1?"Se registró 1 mensaje en el CRM":`Se registraron ${count} mensajes en el CRM`;
