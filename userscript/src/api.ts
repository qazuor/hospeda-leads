import { USERSCRIPT_VERSION } from "./version";
import type { CopyUpload } from "./imageCopy";

export type AttachMetadata={eligible:boolean;reason:string|null;fileName:string|null;mimeType:string|null;byteSize:number|null;kind:"document"|"image"|null};
export type Media="document"|"image"|"video"|"audio"|null;
/** Spec 111 contract v2: the first pending task of the business (any assignee), as the panel and the badges show it. */
export type NextTask = { title: string; dueDate: string };
/** A business of the chat (contract v2): status key and label, «Verificado», whether the user can contact it and its next task. No managements. */
export type Match = { accountId: string; code: string; name: string; city: string | null; status?: string | null; statusLabel?: string | null; verified?: boolean; canContact?: boolean; nextTask?: NextTask | null; assignedUserName: string | null; doNotContact: boolean; restrictionActive: boolean; archived: boolean; url: string; openWhatsapp?: { messageId:string; openedAt: string; body?: string | null; materials?:HeldMaterial[] }[]; autoRegister?: {enabled:boolean;reason?:"global_disabled"|"auto_disabled"|"not_eligible"|string;since:string} };
export type ContextResponse = { minVersion: string; latestVersion?: string; user: { email: string; displayName: string }; autoRegister?:boolean; hiddenMatches?: number; matches: Match[] };
export type RegisterResult = { externalId: string; status: "created" | "duplicate" | "rejected"; kind?: "message" | "inbound"; id?: string; reason?: string; /** This call put the transcript in an already registered voice note. */ applied?: boolean };
export type RegisterResponse = { results: RegisterResult[] };
export class ApiError extends Error { constructor(message: string, public status: number, public minVersion?: string) { super(message); } }
let requestAllowed: () => boolean = () => true;
/** The page app installs its account guard here so every CRM request path shares the same gate. */
export function setCrmRequestGuard(guard: () => boolean): void { requestAllowed = guard; }

export function request<T>(url: string, token: string, method = "GET", body?: unknown, statusProbe = false): Promise<T> {
  if (!statusProbe && !requestAllowed()) return Promise.reject(new ApiError("El script está apagado para esta cuenta.", 409));
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "X-Hospeda-Userscript-Version": USERSCRIPT_VERSION };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    GM_xmlhttpRequest({ method, url, headers, data: body === undefined ? undefined : JSON.stringify(body), timeout: 15_000, responseType: "json",
      onload: response => {
        const payload = (response.response || (() => { try { return JSON.parse(response.responseText); } catch { return {}; } })()) as { error?: string; minVersion?: string };
        if (response.status >= 200 && response.status < 300) { resolve(payload as T); return; }
        const fallback = response.status === 401 ? "Token inválido o revocado. Configurá uno nuevo desde el menú del script." : response.status === 426 ? "Actualizá el script desde el menú de Tampermonkey." : response.status === 403 ? "No tenés permiso para registrar en este negocio." : response.status >= 500 ? "El CRM no está disponible. Probá de nuevo en unos minutos." : "No se pudo completar la operación.";
        reject(new ApiError(payload.error || fallback, response.status, payload.minVersion));
      }, onerror: () => reject(new ApiError("No se pudo conectar con el CRM.", 0)), ontimeout: () => reject(new ApiError("La solicitud tardó demasiado. Podés reintentar.", 0))
    });
  });
}

export function fetchContext(base: string, query: { code?: string; phone?: string }, token: string): Promise<ContextResponse> {
  const params = new URLSearchParams(query as Record<string, string>);
  return request(`${base}/_api/userscript/context?${params}`, token);
}

/** Since spec 97 the CRM also publishes the Hospeda Instagram username (§4.5); null when it is not configured. */
export type StatusResponse = Omit<ContextResponse, "matches"> & { instagramAccount?: string | null; whatsappAccounts?: string[]; whatsappAccount?: string | null };
export function fetchStatus(base: string, token: string): Promise<StatusResponse> { return request(`${base}/_api/userscript/status`, token, "GET", undefined, true); }
export const sendUserscriptPresence=(base:string,token:string,source:'whatsapp'|'instagram')=>request<{ok:true}>(`${base}/_api/userscript/presence`,token,'POST',{source});

export function registerBatch(base: string, token: string, payload: { accountId: string; chat: { title: string; phone: string | null }; messages: unknown[]; automatic?:boolean }): Promise<RegisterResponse> {
  return request(`${base}/_api/userscript/register`, token, "POST", payload);
}
export type AutoRegistration={id:string;direction:"in"|"out";excerpt:string;sentAt:string|null;receivedAt:string|null;status:string};
export const fetchAutoRegistrations=(base:string,token:string,accountId:string)=>request<{registrations:AutoRegistration[]}>(`${base}/_api/userscript/auto-registrations?accountId=${encodeURIComponent(accountId)}`,token);
export const voidAutoRegistration=(base:string,token:string,payload:{id:string;reason:string})=>request<{voided:boolean;skipped:string[]}>(`${base}/_api/userscript/void`,token,"POST",payload);
export const saveAutoRegisterPreference=(base:string,token:string,autoRegister:boolean)=>request<{autoRegister:boolean}>(`${base}/_api/userscript/preferences`,token,"POST",{autoRegister});

export type ScriptTemplate={id:string;name:string;recommended:boolean;body:string};
export type ScriptPerson={id:string;name:string;phone:string;default:boolean};
export type ScriptPurpose="first_contact"|"resume"|"relationship"|"care"|"operations"|"other";
export type ScriptPurposeOption={value:ScriptPurpose;label:string;templates:ScriptTemplate[]};
/**
 * Contract v2 of `templates?channel=whatsapp`: every draft is a contact of the business with a purpose. When a person of the business has a
 * phone one must be chosen; else `businessPhone`. `templates` are the models of `defaultPurpose`; `blocked` explains why nothing can be prepared.
 */
export type TemplatesResponse={templates:ScriptTemplate[];contacts:ScriptPerson[];businessPhone:string|null;purposes:ScriptPurposeOption[];defaultPurpose:ScriptPurpose|null;blocked:string|null};
/**
 * `materialWarnings`: sales material of the model the CRM left out of this message, with the reason (spec 89 §9). `materials` (spec 98): the
 * live material links the draft already holds (a reused draft), so the panel does not add them again.
 */
export type PreparedTemplate={messageId:string;revision:number;body:string;recipient:string;recipientName:string;unresolved:string[];materialWarnings?:string[];materials?:HeldMaterial[]};
/** A material the draft holds (its link is in the text). `shareId` is what «Quitar» sends; older CRMs may omit it. */
export type HeldMaterial={shareId?:string;materialId:string;title:string;attach?:AttachMetadata};
export type MaterialFile={file:File;version:string|null};
export function fetchMaterialFile(base:string,token:string,messageId:string,shareId:string,expected:{fileName:string;mimeType:string;byteSize:number},onProgress:(loaded:number,total:number)=>void):{promise:Promise<MaterialFile>;abort:()=>void}{
 let settled=false;let abortRequest=()=>{};
 const promise=new Promise<MaterialFile>((resolve,reject)=>{
  const headers={Authorization:`Bearer ${token}`,"X-Hospeda-Userscript-Version":USERSCRIPT_VERSION};
  const xhr=GM_xmlhttpRequest({method:"GET",url:`${base}/_api/userscript/material_file?${new URLSearchParams({messageId,shareId})}`,headers,timeout:120_000,responseType:"arraybuffer",
   onprogress:event=>{onProgress(event.loaded,expected.byteSize);if(event.loaded>expected.byteSize){xhr.abort();if(!settled){settled=true;reject(new Error("No pude bajar el archivo."));}}},
   onload:response=>{if(settled)return;if(response.status<200||response.status>=300){settled=true;const payload=response.response as {error?:string}|null;const fallback=response.status===401?"Token inválido o revocado. Configurá uno nuevo desde el menú del script.":response.status===426?"Actualizá el script desde el menú de Tampermonkey.":response.status===403?"No tenés permiso para registrar en este negocio.":response.status===404?"No encontramos ese archivo.":response.status===409?"Este archivo cambió. Volvé a preparar el mensaje.":response.status===429?"Hay demasiadas descargas en curso. Probá de nuevo en unos minutos.":"No pude bajar el archivo.";reject(new ApiError(payload?.error||fallback,response.status));return;}
    let bytes=response.response;if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==expected.byteSize){settled=true;reject(new Error("No pude bajar el archivo."));return;}
    const type=(response.responseHeaders||"").match(/^content-type:\s*([^;\r\n]+)/im)?.[1]?.trim()||"";if(type.toLowerCase()!==expected.mimeType.toLowerCase()){settled=true;reject(new Error("No pude bajar el archivo."));return;}
    const version=(response.responseHeaders||"").match(/^x-hospeda-material-version:\s*(.+)$/im)?.[1]?.trim()||null;const file=new File([bytes],expected.fileName,{type});bytes=null;response.response=null;settled=true;resolve({file,version});
   },onerror:()=>{if(!settled){settled=true;reject(new Error("No pude bajar el archivo."));}},ontimeout:()=>{if(!settled){settled=true;reject(new Error("No pude bajar el archivo."));}}});abortRequest=()=>{if(!settled){settled=true;xhr.abort();reject(new Error("Descarga cancelada."));}};
 });return {promise,abort:()=>abortRequest()};
}
/** The CRM's answer to `material_add` and `material_remove`: the new text and revision, and (since spec 98) the materials the draft holds. */
export type MaterialChange={revision:number;body:string;materials?:HeldMaterial[]};
export const fetchTemplates=(base:string,token:string,accountId:string)=>request<TemplatesResponse>(`${base}/_api/userscript/templates?accountId=${encodeURIComponent(accountId)}`,token);
/** A WhatsApp draft of the business (contract v2) with its purpose and person (null = the business phone). `templateId: null` is a free draft. */
export type WhatsappPrepare={id:string;accountId:string;contactId:string|null;templateId:string|null;purpose:ScriptPurpose;otherPurpose:string|null};
export const prepareTemplate=(base:string,token:string,payload:WhatsappPrepare)=>request<PreparedTemplate>(`${base}/_api/userscript/prepare`,token,"POST",payload);
export const dispatchTemplate=(base:string,token:string,payload:{id:string;revision:number})=>request(`${base}/_api/userscript/dispatch`,token,"POST",payload);
export const markTemplateNotSent=(base:string,token:string,id:string)=>request(`${base}/_api/userscript/outcome`,token,"POST",{id,event:"manual_not_sent"});
/** An active deliverable sales material the seller can add to a WhatsApp or Instagram draft. */
/** `version`, `fileName` and `dhash` (spec 114 §6.4) describe the current version; a CRM older than phase 2 leaves them out. */
export type ScriptMaterial={id:string;title:string;categories:string[];format:string;formatLabel:string;otherVertical?:boolean;version?:number;fileName?:string|null;dhash?:string|null};
export type MaterialsResponse={materials:ScriptMaterial[];blocked:string|null;truncated?:boolean};
/** The CRM searches title and description (accent-insensitive) and caps the list, so a search always reaches every material. */
export const fetchMaterials=(base:string,token:string,accountId:string,search='',channel:"whatsapp"|"instagram"="whatsapp")=>request<MaterialsResponse>(`${base}/_api/userscript/materials?${new URLSearchParams({accountId,...(search.trim()?{search:search.trim()}:{}),...(channel==="instagram"?{channel}:{})})}`,token);
/** Adds a material to the prepared draft: the CRM creates its own link and returns the new text and revision. */
export const addMaterial=(base:string,token:string,payload:{messageId:string;revision:number;materialId:string})=>request<MaterialChange>(`${base}/_api/userscript/material_add`,token,"POST",payload);
/** «Quitar» (owner, 29/10/2026): the CRM revokes that link of the draft and takes it out of the text. */
export const removeMaterial=(base:string,token:string,payload:{messageId:string;revision:number;shareId:string})=>request<MaterialChange>(`${base}/_api/userscript/material_remove`,token,"POST",payload);

/** Spec 97 §5.2: a business as the Instagram panel sees it (WhatsApp's `Match` without WhatsApp fields, plus whether the user can contact it). */
export type InstagramMatch={accountId:string;code:string;name:string;city:string|null;status:string|null;statusLabel:string|null;verified?:boolean;assignedUserName:string|null;doNotContact:boolean;restrictionActive:boolean;archived:boolean;canContact:boolean;nextTask?:NextTask|null;url:string};
export type InstagramContextResponse=Omit<ContextResponse,"matches">&{instagramAccount:string|null;matches:InstagramMatch[];instagram:{username:string;threadId:string|null;displayName?:string|null}};
export const fetchInstagramContext=(base:string,token:string,username:string)=>request<InstagramContextResponse>(`${base}/_api/userscript/context?${new URLSearchParams({instagram:username})}`,token);
export type InstagramThreadReport={username:string;threadId:string;proof:"header"|"seller";displayName?:string};
export const reportInstagramThread=(base:string,token:string,payload:InstagramThreadReport)=>request<{threadId:string}>(`${base}/_api/userscript/instagram/thread`,token,"POST",payload);
export const reportInstagramThreadStale=(base:string,token:string,payload:{username:string;threadId:string})=>request<{deleted:boolean}>(`${base}/_api/userscript/instagram/thread/stale`,token,"POST",payload);
/** Spec 97 §15: a learned chat with its header display name and the spec 86 badge data (Instagram restriction channels). */
export type InstagramInboxBusiness={accountId:string;code:string;name:string;city:string|null;statusLabel:string|null;assignedUserName:string|null;doNotContact:boolean;restricted:boolean;nextTask?:NextTask|null};
export type InstagramInboxBadge=({kind:"single"}&InstagramInboxBusiness)|{kind:"multiple";businesses:{accountId:string;code:string;name:string;statusLabel:string|null}[]};
export type InstagramInboxThread={username:string;displayName:string;badge:InstagramInboxBadge};
export const fetchInstagramThreads=(base:string,token:string)=>request<{threads:InstagramInboxThread[]}>(`${base}/_api/userscript/instagram/threads`,token);
export type InstagramTemplate=ScriptTemplate;
/** Contract v2 of `templates?channel=instagram`: always to the business username, with a purpose. */
export type InstagramTemplatesResponse={templates:InstagramTemplate[];purposes:ScriptPurposeOption[];defaultPurpose:ScriptPurpose|null;blocked:string|null;username:string|null};
export const fetchInstagramTemplates=(base:string,token:string,accountId:string)=>request<InstagramTemplatesResponse>(`${base}/_api/userscript/templates?${new URLSearchParams({accountId,channel:"instagram"})}`,token);
export type InstagramPrepare={id:string;accountId:string;templateId:string|null;purpose:ScriptPurpose;otherPurpose:string|null};
export const prepareInstagramTemplate=(base:string,token:string,payload:InstagramPrepare)=>request<PreparedTemplate>(`${base}/_api/userscript/prepare`,token,"POST",{...payload,channel:"instagram"});
export type DispatchResult={messageId:string;status:string;alreadyConfirmed?:boolean};
/** «Registrar comunicación» (spec 111): the business page in the CRM opens the dialog with WhatsApp already chosen. */
export const registerCommunicationUrl=(match:{url:string}):string=>{const url=new URL(match.url);url.searchParams.set("register","whatsapp");return url.toString();};

/** Spec 114 §7.2: why `transcribe` did not return text (the server's `TranscriptionFailure`). */
export type TranscribeFailure="disabled"|"too_large"|"unsupported"|"rate_limited"|"provider_busy"|"provider_error"|"timeout"|"empty"|"not_needed";
/** `applied`: the message was already registered and now shows the text (false or absent on an older CRM otherwise). */
export type TranscribeResponse={ok:true;text:string;transcriptionId:string;applied?:boolean}|{ok:false;reason:TranscribeFailure};
const TRANSCRIBE_REASONS:readonly string[]=["disabled","too_large","unsupported","rate_limited","provider_busy","provider_error","timeout","empty","not_needed"];
/**
 * Uploads one voice note (multipart, never JSON) and returns the CRM's typed answer. A provider failure is a normal `{ok:false,reason}` result
 * (the audio then registers as the placeholder); only auth, permission and connection problems reject with an ApiError. No automatic retry.
 */
export function transcribeAudio(base:string,token:string,payload:{accountId:string;externalId:string;durationSeconds?:number|null;audio:Blob;/** From a played note, not the preview: the CRM answers `not_needed` without paying when the registered message cannot be completed. */automatic?:boolean}):Promise<TranscribeResponse>{
 if(!requestAllowed())return Promise.reject(new ApiError("El script está apagado para esta cuenta.",409));
 return new Promise((resolve,reject)=>{
  const form=new FormData();form.set("accountId",payload.accountId);form.set("externalId",payload.externalId);
  if(payload.durationSeconds!=null)form.set("durationSeconds",String(Math.round(payload.durationSeconds)));
  if(payload.automatic)form.set("automatic","1");
  form.set("file",payload.audio,"voice.ogg");
  GM_xmlhttpRequest({method:"POST",url:`${base}/_api/userscript/transcribe`,headers:{Authorization:`Bearer ${token}`,"X-Hospeda-Userscript-Version":USERSCRIPT_VERSION},data:form,timeout:90_000,responseType:"json",
   onload:response=>{
    const body=(response.response||(()=>{try{return JSON.parse(response.responseText);}catch{return {};}})()) as {ok?:boolean;text?:string;transcriptionId?:string;applied?:boolean;reason?:string;error?:string};
    if(body.ok===true&&typeof body.text==="string"&&typeof body.transcriptionId==="string"){resolve({ok:true,text:body.text,transcriptionId:body.transcriptionId,applied:body.applied===true});return;}
    if(body.ok===false&&typeof body.reason==="string"&&TRANSCRIBE_REASONS.includes(body.reason)){resolve({ok:false,reason:body.reason as TranscribeFailure});return;}
    // An older CRM has no such route: transcription is simply not available there (the audio registers as the placeholder).
    if(response.status===404){resolve({ok:false,reason:"disabled"});return;}
    const fallback=response.status===401?"Token inválido o revocado. Configurá uno nuevo desde el menú del script.":response.status===426?"Actualizá el script desde el menú de Tampermonkey.":response.status===403?"No tenés permiso para ver este negocio.":response.status>=500?"El CRM no está disponible. Probá de nuevo en unos minutos.":"No se pudo transcribir el audio.";
    reject(new ApiError(body.error||fallback,response.status));
   },onerror:()=>reject(new ApiError("No se pudo conectar con el CRM.",0)),ontimeout:()=>reject(new ApiError("La transcripción tardó demasiado. Podés reintentar.",0))});
 });
}

/**
 * Spec 114 §7.3: uploads the compressed copy of an image through the CRM (multipart; the R2 bucket is not reachable from WhatsApp Web). A refusal
 * the seller cannot fix by retrying is a typed result; an older CRM without the route (404) is `unavailable` and degrades quietly. No automatic retry.
 */
export function uploadMediaCopy(base:string,token:string,payload:{accountId:string;externalId:string;image:Blob}):Promise<CopyUpload>{
 if(!requestAllowed())return Promise.reject(new ApiError("El script está apagado para esta cuenta.",409));
 return new Promise((resolve,reject)=>{
  const form=new FormData();form.set("accountId",payload.accountId);form.set("externalId",payload.externalId);form.set("file",payload.image,"image.jpg");
  GM_xmlhttpRequest({method:"POST",url:`${base}/_api/userscript/media_upload`,headers:{Authorization:`Bearer ${token}`,"X-Hospeda-Userscript-Version":USERSCRIPT_VERSION},data:form,timeout:60_000,responseType:"json",
   onload:response=>{
    const body=(response.response||(()=>{try{return JSON.parse(response.responseText);}catch{return {};}})()) as {uploadId?:string;reason?:string;error?:string};
    if(response.status>=200&&response.status<300&&typeof body.uploadId==="string"){resolve({ok:true,uploadId:body.uploadId});return;}
    if(response.status===404){resolve({ok:false,reason:"unavailable"});return;}
    // Only this route's own 413 says `too_large`; the global body limit of an older CRM answers 413 without a reason and means «no such route».
    if(response.status===413){resolve({ok:false,reason:body.reason==="too_large"?"too_large":"unavailable"});return;}
    if(response.status===415){resolve({ok:false,reason:"unsupported"});return;}
    if(response.status===429){resolve({ok:false,reason:body.reason==="busy"?"busy":"rate_limited"});return;}
    const fallback=response.status===401?"Token inválido o revocado. Configurá uno nuevo desde el menú del script.":response.status===426?"Actualizá el script desde el menú de Tampermonkey.":response.status===403?"No tenés permiso para ver este negocio.":response.status>=500?"El CRM no está disponible. Podés reintentar.":"No se pudo subir la copia.";
    reject(new ApiError(body.error||fallback,response.status));
   },onerror:()=>reject(new ApiError("No se pudo conectar con el CRM.",0)),ontimeout:()=>reject(new ApiError("La subida tardó demasiado. Podés reintentar.",0))});
 });
}
