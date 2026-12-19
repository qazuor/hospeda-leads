import {VOCAB} from '../content/vocabulary';
import {userscriptInstalledHere,whatsappWebUrl} from '../helpers/whatsappWebUrl';
import { Disclosure, DisclosureSummary } from './Disclosure';
import { Input } from './Input';
import { Checkbox } from './Checkbox';
import {UserscriptGateNotice} from './UserscriptGateNotice';
import {useUserscriptContactBlock} from '../helpers/useUserscriptStatus';
import {contactDestination,emailSentToast,finalActionLabel,whatsappOpenedToast} from '../helpers/contactDestination';
import {useUnsavedChanges} from './UnsavedChanges';
import React,{useEffect,useState,useRef} from 'react';import {createPortal} from 'react-dom';import {useMutation,useQueryClient} from '@tanstack/react-query';
import {Button} from './Button';import {DRAFT_CHANGED_MESSAGE,postCommunication,restartDraftRequest,type PreparedMessage} from '../endpoints/communication.schema';import {formatDateTime} from '../helpers/crmDates';import {CrmApiError} from '../helpers/apiClient';import {whatsappTextToPreviewHtml,whatsappTextToReadOnlyHtml,htmlToWhatsApp} from '../helpers/templateChannelFormatting';
import {Mail,MessageCircle,Pencil,Eye,Instagram} from 'lucide-react';
import {toast} from 'sonner';
import {htmlToPlainText} from '../helpers/renderMessageTemplate';
import {composerChannelOf,instagramTarget,instagramWaitRemainingMs,isWaitingForInstagramEcho} from '../helpers/instagramChat';
import {INSTAGRAM_WAITING_HINT,INSTAGRAM_WAITING_STATUS} from '../helpers/communicationTimeline';
import {INSTAGRAM_DISPATCH_FAILED,InstagramOpenedActions,InstagramReviewNotices,copyInGesture,handOffToUserscript,handoffThreadId,instagramDesktopUrl,instagramOpenedToast,isCoarsePointer,type InstagramOpenState} from './InstagramOpenChat';
import styles from './Communication.module.css';
import {messageLabels} from '../helpers/messageLabels';
import {crmSuccess} from '../helpers/crmFeedback';
import {unresolvedTemplateVariables} from '../helpers/renderMessageTemplate';
import editorStyles from './RichTemplateEditor.module.css';
import {DraftMaterials,MaterialSummary} from './MessageMaterials';
import {SalesMaterialPicker} from './SalesMaterialPicker';
import {HelpLink} from './HelpLink';
import type {MessageMaterial} from '../endpoints/salesMaterials.schema';
import materialStyles from './SalesMaterial.module.css';
export {messageLabels} from '../helpers/messageLabels';
const RichTemplateEditor=React.lazy(()=>import('./RichTemplateEditor').then(m=>({default:m.RichTemplateEditor})));
const escapeHtml=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
/** Plain text (Instagram, spec 92) as editor paragraphs: a blank line starts a paragraph, a single newline is a line break. */
const plainTextToEditorHtml=(text:string)=>text.split(/\n{2,}/).map(p=>'<p>'+escapeHtml(p).replace(/\n/g,'<br>')+'</p>').join('')||'<p></p>';
const editorContent=(channel:PreparedMessage['channel'],body:string)=>channel==='whatsapp'?'<p>'+whatsappTextToPreviewHtml(body)+'</p>':channel==='social'?plainTextToEditorHtml(body):body;
const BUSY='La operación está en curso. Esperá a que termine para continuar.';
const FINAL_PENDING='Guardá el mensaje para ver el contenido final antes de continuar.';
const MATERIAL_ACTIONS=['material_add','material_remove','material_attach','material_retry_without_attachments'];
const materialNotice:Record<string,string>={material_add:'Material agregado al mensaje',material_remove:'Material quitado del mensaje',material_attach:'Adjunto actualizado',material_retry_without_attachments:'Borrador nuevo sin adjuntos. Revisalo y envialo de nuevo.'};
/**
 * Spec 96 §2.4: a draft whose final text is already rendered (a template prepared without missing data) opens on the final view; a blank
 * message, missing `{{variables}}` or a reused draft open the editor.
 */
/** Shown once WhatsApp opened (smoke 2: it pointed to a «Registrar respuesta recibida» action that does not exist). */
export const WHATSAPP_OPENED_HINT=`Abrir WhatsApp no confirma el envío. Cuando sepas cómo te fue, anotalo con «${VOCAB.registerCommunication}» en el negocio.`;
export const finalReady=(m:Pick<PreparedMessage,'status'|'textBody'|'subject'|'body'|'reusedDraft'>):boolean=>m.status==='draft'&&!!m.textBody?.trim()&&!m.reusedDraft&&!unresolvedTemplateVariables(m.subject).length&&!unresolvedTemplateVariables(m.body).length;
/**
 * `initialMaterialId` adds that sales material once to a fresh draft («Enviar material» from the business, spec 89 §8.2). `hideWhatsAppResolution` leaves the "¿Lo enviaste?" question to a parent that already shows it outside this composer. `sentBlockReason` keeps "Sí, se envió" off while the contact is restricted (the server checks it too).
 * `actionSlot` (owner review of spec 96): the parent's sticky footer. The final button is portaled there and stays visible while editing; with
 * unsaved changes one click saves and then opens the channel (Instagram still asks to save first: its copy must run inside the click).
 * Without a slot the button stays at the end of the review, as before.
 * `blockReason` keeps the final button off with the parent's reason (a purpose that still needs data, spec 96 §2.3). `onOpened` (spec 96 §2.6): when the channel surely opened (WhatsApp tab received the URL, Instagram text copied into an opened tab, Brevo accepted the email) the composer shows its toast and the parent closes; uncertain outcomes keep it open and nothing is retried.
 */
export function MessageComposer({initial,onChange,onDirtyChange,onBusyChange,onNoticeChange,hideWhatsAppResolution=false,sentBlockReason='',blockReason='',taskId,initialMaterialId,onOpened,startEditing=false,actionSlot}:{initial:PreparedMessage;/** Element in the parent's footer that receives the final button. */actionSlot?:HTMLElement|null;initialMaterialId?:string;onChange?:(m:PreparedMessage)=>void;onDirtyChange?:(dirty:boolean)=>void;onBusyChange?:(busy:boolean)=>void;onNoticeChange?:(notice:string|null)=>void;hideWhatsAppResolution?:boolean;sentBlockReason?:string;blockReason?:string;taskId?:string;onOpened?:()=>void;/** «Seguir editando» a saved draft (Borradores): open the editor even when the final text is ready. */startEditing?:boolean}){
 const [m,setM]=useState(initial),[subject,setSubject]=useState(initial.subject),[body,setBody]=useState(initial.body),[editing,setEditing]=useState(()=>startEditing||!finalReady(initial)),[editorHtml,setEditorHtml]=useState(()=>editorContent(initial.channel,initial.body)),[externalUrl,setExternalUrl]=useState<string|null>(null);const externalWindow=useRef<Window|null>(null);const qc=useQueryClient();
 const [materialWarnings,setMaterialWarnings]=useState(initial.materialWarnings??[]);
 // Spec 92: Instagram drafts are plain text, copied and opened instead of prefilled. The flags only come with prepare.
 const ig=composerChannelOf(m)==='instagram';const [igFlags,setIgFlags]=useState({autoConfirm:initial.instagramAutoConfirm,shared:initial.instagramShared});const [igThread,setIgThread]=useState<string|null>(initial.instagramThreadId??null);
 const [igState,setIgState]=useState<InstagramOpenState|null>(null),[alreadySent,setAlreadySent]=useState(false),igCopy=useRef<Promise<boolean>|null>(null),igMobile=useRef(false),igText=useRef('');
 const [now,setNow]=useState(()=>Date.now());const waitMs=instagramWaitRemainingMs({message:m,now});
 // Re-render when the echo waiting period ends, so «¿Lo enviaste?» appears without a reload.
 useEffect(()=>{if(waitMs==null)return;const timer=setTimeout(()=>setNow(Date.now()),waitMs+50);return()=>clearTimeout(timer)},[waitMs]);
 const igWaiting=ig&&isWaitingForInstagramEcho({message:m,now});
 const [materials,setMaterials]=useState<MessageMaterial[]>(initial.materials??[]),[picker,setPicker]=useState(false),retryKey=useRef<string|null>(null),autoMaterial=useRef(false);
 // A reused draft is never reopened silently: the seller keeps it or discards it and starts again (report item 1.14).
 const [staleDraft,setStaleDraft]=useState(!!initial.reusedDraft&&initial.status==='draft'),restartKey=useRef<string|null>(null),[draftConflict,setDraftConflict]=useState(false);
 useEffect(()=>{if(m.status!=='draft'&&new Date(initial.updatedAt)>new Date(m.updatedAt))setM(initial);},[initial,m.status,m.updatedAt]);
 const dirty=subject!==m.subject||body!==m.body;const missingVariables=[...new Set([...unresolvedTemplateVariables(subject),...unresolvedTemplateVariables(body)])];const mutation=useMutation({mutationFn:postCommunication,onError:(error,input)=>{if(input.action==='dispatch'&&ig){const popup=externalWindow.current;externalWindow.current=null;if(popup&&!popup.closed){popup.close();toast.warning(INSTAGRAM_DISPATCH_FAILED);}}else if(input.action==='dispatch'&&m.channel==='whatsapp'){/* A failed dispatch must not leave the blank WhatsApp tab open; the error shows here. */const popup=externalWindow.current;externalWindow.current=null;if(popup&&!popup.closed)popup.close();}if(error instanceof CrmApiError&&error.status===409&&(input.action==='prepare_general'||(input.action!=='material_retry_without_attachments'&&MATERIAL_ACTIONS.includes(input.action)&&error.message===DRAFT_CHANGED_MESSAGE))){restartKey.current=null;setStaleDraft(false);setPicker(false);setDraftConflict(true);void qc.invalidateQueries({queryKey:['communication']})}},onSuccess:(data,input)=>{setDraftConflict(false);if(MATERIAL_ACTIONS.includes(input.action)){setPicker(false);retryKey.current=null;const next=data.message as PreparedMessage;setM(next);setBody(next.body);setEditorHtml(editorContent(next.channel,next.body));setSubject(next.subject);setMaterials(data.materials??[]);if(input.action==='material_retry_without_attachments')setEditing(true);onChange?.(next);crmSuccess(materialNotice[input.action]!);void qc.invalidateQueries({queryKey:['communication']});return;}if(Array.isArray(data.materials)&&data.id)setMaterials(data.materials);if(input.action==='edit')setEditing(false);if(input.action==='prepare_general'){if(ig){setIgFlags({autoConfirm:data.instagramAutoConfirm,shared:data.instagramShared});setIgThread(data.instagramThreadId??null);}restartKey.current=null;setMaterialWarnings(data.materialWarnings??[]);setEditing(!finalReady(data));setStaleDraft(!!data.reusedDraft&&data.status==='draft')}if(data.id){setM(data);setBody(data.body);setEditorHtml(editorContent(data.channel,data.body));setSubject(data.subject);onChange?.(data);}if(data.message){setM(data.message);onChange?.(data.message);}if(input.action==='dispatch'&&ig)void handleInstagramOpened(data);else if(data.url){const target=whatsappWebUrl({url:data.url,scriptInstalled:userscriptInstalledHere()});const popup=externalWindow.current;externalWindow.current=null;if(popup&&!popup.closed){popup.location.href=target;setExternalUrl(null);if(onOpened){crmSuccess(whatsappOpenedToast({destination:contactDestination({channel:'whatsapp',recipient:m.recipient,recipientName:m.recipientName})}));onOpened();}}else setExternalUrl(target)}
 else if(input.action==='dispatch'&&m.channel==='email'&&!data.error&&data.message?.status==='accepted'&&onOpened){crmSuccess(emailSentToast({address:m.recipient}));onOpened();}if(['edit','cancel_draft','prepare_general'].includes(input.action))crmSuccess(input.action==='edit'?'Mensaje guardado':input.action==='cancel_draft'?'Borrador cancelado':input.action==='prepare_general'?'Borrador anterior descartado':'Resultado del mensaje registrado',undefined);void qc.invalidateQueries({queryKey:['communication']});void qc.invalidateQueries({queryKey:['work']});void qc.invalidateQueries({queryKey:['commercial-detail']});for(const key of ['leads','lead-stats','analytics','myStats','lead-journal','global-journal','pipeline'])void qc.invalidateQueries({queryKey:[key]});}});
 /**
  * After `dispatch` for Instagram: on a computer, hand the text to the user script (spec 94; only once the attempt is recorded) and point
  * the pre-opened tab at `#hospeda=<nonce>` when the script acked, or at the plain profile; on a phone, offer the chat link. Then report.
  */
 async function handleInstagramOpened(data:{username?:string;alreadyConfirmed?:boolean;threadId?:string|null}){
  const popup=externalWindow.current;externalWindow.current=null;
  // Spec 97 §4.1: the server returns the learned chat page of the username; a computer lands there instead of the profile.
  const threadId=data.threadId??null;if(threadId)setIgThread(threadId);
  const mobile=igMobile.current,plain=instagramTarget({username:data.username,mobile,threadId});
  if(data.alreadyConfirmed||!plain){if(popup&&!popup.closed)popup.close();if(data.alreadyConfirmed){setAlreadySent(true);crmSuccess('Ya está enviado: Instagram confirmó este mensaje.');}return;}
  const popupBlocked=!mobile&&(!popup||popup.closed);
  const handoffThread=handoffThreadId({threadId}),nonce=!mobile&&!popupBlocked?await handOffToUserscript({username:data.username,text:igText.current,threadId:handoffThread}):null;
  const url=(mobile?null:instagramDesktopUrl({username:data.username,nonce,threadId,handoffThread}))??plain.url,chat=!mobile&&!nonce&&plain.kind==='chat';
  if(popup&&!popup.closed)popup.location.href=url;
  setIgState({url,mobile,popupBlocked,copied:null});
  void (igCopy.current??Promise.resolve(false)).then(copied=>{setIgState(state=>state&&{...state,copied});if(popupBlocked)toast.warning('No se pudo abrir Instagram automáticamente. Usá el enlace del mensaje.');else if(copied){crmSuccess(instagramOpenedToast({copied,mobile,scriptPastes:!!nonce,chat}));if(!mobile)onOpened?.();}else toast.warning(instagramOpenedToast({copied,mobile}));});
 }
 useEffect(()=>{onBusyChange?.(mutation.isPending);return()=>onBusyChange?.(false)},[mutation.isPending,onBusyChange]);
 useEffect(()=>{onNoticeChange?.(externalUrl?'No se pudo abrir WhatsApp automáticamente. El intento quedó guardado como No confirmado.':igState?.popupBlocked?'No se pudo abrir Instagram automáticamente. El intento quedó guardado como no confirmado.':mutation.error?.message??null)},[externalUrl,igState?.popupBlocked,mutation.error,onNoticeChange]);
 const processing=useRef(false);
 const mutate=async(input:Parameters<typeof postCommunication>[0])=>{if(processing.current)return;processing.current=true;try{await mutation.mutateAsync(input)}catch{}finally{processing.current=false}};
 /** «Abrir Instagram»: copy the saved text and pre-open the tab inside this click, before any await; then record the attempt. */
 const openInstagram=()=>{if(processing.current||mutation.isPending||dirty)return;const mobile=isCoarsePointer();igMobile.current=mobile;
  // M3: the synchronous copy runs before window.open moves the focus to the new tab (Chrome then rejects the async clipboard).
  igText.current=m.textBody||m.body;igCopy.current=copyInGesture(igText.current).settled;if(!mobile){externalWindow.current=window.open('about:blank','_blank');if(externalWindow.current)externalWindow.current.opener=null;}void mutate({action:'dispatch',id:m.id,revision:m.revision,confirm:true,...(taskId?{taskId}:{})});};
 const dispatchMessage=()=>{if(ig){openInstagram();return;}if(m.channel==='whatsapp'){externalWindow.current=window.open('about:blank','_blank');if(externalWindow.current)externalWindow.current.opener=null;}void mutate({action:'dispatch',id:m.id,revision:m.revision,confirm:true,...(taskId?{taskId}:{})});};
 useEffect(()=>{onDirtyChange?.(dirty);return()=>onDirtyChange?.(false)},[dirty,onDirtyChange]);
 const unload=useUnsavedChanges(dirty,()=>{},mutation.isPending);
 const [cancel,setCancel]=useState(false);
 // «Enviar material»: add the chosen material once, as soon as a fresh draft is ready; an error stays visible and the picker remains available.
 // The ref guard makes it run once even though the effect re-runs whenever its inputs change; `mutateRef` keeps the latest submit without re-triggering.
 const mutateRef=useRef(mutate);mutateRef.current=mutate;
 useEffect(()=>{if(!initialMaterialId||autoMaterial.current||m.status!=='draft'||staleDraft||draftConflict||dirty||mutation.isPending)return;autoMaterial.current=true;if(materials.some(x=>x.materialId===initialMaterialId))return;void mutateRef.current({action:'material_add',id:m.id,revision:m.revision,materialId:initialMaterialId,attach:false,...(taskId?{taskId}:{})});},[initialMaterialId,m.id,m.revision,m.status,materials,staleDraft,draftConflict,dirty,mutation.isPending,taskId]);
 const restartDraft=()=>{restartKey.current??=crypto.randomUUID();void mutate(restartDraftRequest(m,restartKey.current))};
 // After a concurrent change the local draft is stale: only the explanation is shown until the parent reloads it.
 const draft=m.status==='draft'&&!staleDraft&&!draftConflict;
 const preview=!dirty&&!!m.textBody;
 const materialBlock=dirty?'Guardá los cambios del mensaje antes de agregar o quitar material.':'';
 const retryable=m.channel==='email'&&m.status==='failed'&&materials.some(x=>x.attach&&!x.revokedAt);
 // Spec 96 §3.3: on a computer, a new WhatsApp or Instagram open needs the user script installed, current and connected to this user.
 const composerChannel=m.channel==='email'?'email' as const:ig?'instagram' as const:'whatsapp' as const;
 const scriptGate=useUserscriptContactBlock(),gated=composerChannel!=='email'&&!!scriptGate.reason;
 const saveFirst=!!actionSlot&&dirty;
 // Spec 101 §6.2: WhatsApp sends the saved body (its final text is the body); email and Instagram (D6 A, unchanged) still need their saved final text.
 const finalPending=m.channel!=='whatsapp'&&!m.textBody;
 // In the footer the button also works from the editor: it checks what «Guardar cambios» would check, then saves before opening.
 const editBlock=!actionSlot||(ig&&dirty)?'Guardá o descartá los cambios pendientes antes de continuar.':!body.trim()?'Escribí el mensaje antes de continuar.':missingVariables.length?'Completá o quitá las variables faltantes antes de continuar.':m.channel==='email'&&!subject.trim()?'Completá el asunto antes de continuar.':!dirty&&finalPending?FINAL_PENDING:'';
 const finalBlock=mutation.isPending?BUSY:gated?scriptGate.reason:blockReason||(editing||dirty?editBlock:finalPending?FINAL_PENDING:!m.body.trim()?'Escribí el mensaje antes de continuar.':'');
 /** Save the edits, then dispatch the saved revision. The WhatsApp tab opens inside the click, before any await; a failed save closes it and keeps the text. */
 const saveThenDispatch=async()=>{if(processing.current||mutation.isPending)return;
  const popup=m.channel==='whatsapp'?window.open('about:blank','_blank'):null;if(popup)popup.opener=null;
  processing.current=true;let saved:PreparedMessage|null=null;
  try{saved=await mutation.mutateAsync({action:'edit',id:m.id,revision:m.revision,...(taskId?{taskId}:{}),subject,body})}catch{}finally{processing.current=false}
  if(!saved?.id){if(popup&&!popup.closed)popup.close();return;}
  externalWindow.current=popup;void mutate({action:'dispatch',id:saved.id,revision:saved.revision,confirm:true,...(taskId?{taskId}:{})});};
 // Owner (28/10/2026): an email is final once Brevo takes it, so with unsaved edits the footer saves and shows the final view; sending is a second click.
 const reviewFirst=saveFirst&&m.channel==='email';
 const send=()=>{if(reviewFirst){mutate({action:'edit',id:m.id,revision:m.revision,...(taskId?{taskId}:{}),subject,body});return;}if(saveFirst){void saveThenDispatch();return;}if(m.channel==='whatsapp'||ig)dispatchMessage();else void mutate({action:'dispatch',id:m.id,revision:m.revision,confirm:true,...(taskId?{taskId}:{})});};
 const sendLabel=reviewFirst?(mutation.isPending&&mutation.variables?.action==='edit'?'Guardando mensaje…':'Guardar y revisar'):mutation.isPending&&mutation.variables?.action==='dispatch'?(m.channel==='email'?'Enviando email…':ig?'Abriendo Instagram…':'Abriendo WhatsApp…'):finalActionLabel({channel:composerChannel,recipient:m.recipient,recipientName:m.recipientName});
 const sendButton=<Button disabled={!!finalBlock} disabledReason={finalBlock} onClick={send}>{sendLabel}</Button>;
 const discardEdits=()=>{setSubject(m.subject);setBody(m.body);setEditorHtml(editorContent(m.channel,m.body));setEditing(false);};
 return <section className={styles.composer} aria-busy={mutation.isPending} data-unsaved={dirty?"true":undefined}>
 <>{mutation.isPending&&<p role="status">{mutation.variables?.action==='edit'?'Guardando mensaje…':mutation.variables?.action==='dispatch'?(m.channel==='email'?'Enviando email…':ig?'Abriendo Instagram…':'Abriendo WhatsApp…'):mutation.variables?.action==='cancel_draft'?'Cancelando borrador…':mutation.variables?.action==='prepare_general'?'Descartando el borrador anterior…':mutation.variables?.action==='material_add'?'Agregando material…':mutation.variables?.action==='material_remove'?'Quitando material…':mutation.variables?.action==='material_attach'?'Actualizando adjunto…':mutation.variables?.action==='material_retry_without_attachments'?'Preparando un borrador sin adjuntos…':'Registrando resultado…'}</p>}</>
 <header className={styles.messageHeader}><span className={styles.channelIcon}>{m.channel==='email'?<Mail size={18}/>:ig?<Instagram size={18} className={styles.instagramIcon}/>:<MessageCircle size={18}/>}</span><div><span className={styles.eyebrow}>{m.channel==='email'?'Email para':ig?'Instagram para':'WhatsApp para'} {m.recipientName||'el contacto seleccionado'}</span><strong className={styles.destination}>{m.recipient}</strong></div><span className={styles.statusBadge}>{messageLabels[m.status]??m.status}</span></header>
 {staleDraft&&m.status==='draft'&&<div role="group" aria-label="Borrador anterior" className={styles.editSection}><p><strong>Tenés un borrador del {formatDateTime(m.createdAt)}.</strong> Podés seguir con ese borrador o descartarlo y empezar de nuevo; nunca se suma un mensaje nuevo al anterior.</p><div className={styles.actions}><Button disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>setStaleDraft(false)}>Seguir con ese borrador</Button><Button variant="outline" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={restartDraft}>{mutation.isPending&&(mutation.variables?.action==='prepare_general')?'Descartando…':'Descartarlo y empezar de nuevo'}</Button></div></div>}
 {m.templateSnapshot&&<Disclosure className={styles.templateDetails}><DisclosureSummary>Modelo: {m.templateSnapshot.name}</DisclosureSummary><p className={styles.muted}>Versión conservada: {m.templateSnapshot.version.slice(0,12)}. Este borrador conserva el modelo usado al prepararlo.</p></Disclosure>}
 {draft&&editing&&<div className={styles.editSection}><div><h3>Personalizá el mensaje</h3><p className={styles.muted}>El destinatario ya está elegido. Revisá el saludo y ajustá el texto antes de continuar.</p></div>
 {m.channel==='email'&&<label>Asunto<Input aria-label="Asunto final" value={subject} disabled={mutation.isPending} onChange={e=>setSubject(e.target.value)}/></label>}
 <div inert={mutation.isPending}><React.Suspense fallback={<div aria-busy="true" className={editorStyles.loading}>Cargando editor…</div>}><RichTemplateEditor channel={ig?'instagram':m.channel==='email'?'email':'whatsapp'} ariaLabel="Mensaje final" showVariables={false} value={editorHtml} onChange={v=>{setEditorHtml(v);setBody(ig?htmlToPlainText(v):m.channel==='whatsapp'?htmlToWhatsApp(v):v)}}/></React.Suspense></div>
 {missingVariables.length>0&&<p role="alert">Faltan datos en este mensaje: {missingVariables.map(v=>`{{${v}}}`).join(', ')}. Completalos o quitá esas variables para continuar.</p>}
 {/* Spec 98 decision 2: Instagram drafts carry material too (link only, decision 3). */}<div className={materialStyles.materialSection}><div className={materialStyles.materialHeading}><h4>Material de venta</h4><HelpLink topic="salesMaterial" hint="messageMaterial"/></div>{materialWarnings.length>0&&<div role="status" aria-label="Material del modelo que no se agregó" className={materialStyles.warning}><p><strong>Material del modelo que no va en este mensaje</strong> <HelpLink topic="salesMaterial" hint="templateMaterialWarnings"/></p><ul>{materialWarnings.map(w=><li key={w.materialId+w.problem}>{w.message}</li>)}</ul></div>}<DraftMaterials materials={materials} channel={ig?"instagram":m.channel==="email"?"email":"whatsapp"} busy={mutation.isPending} blockedReason={materialBlock} onRemove={x=>void mutate({action:'material_remove',id:m.id,revision:m.revision,shareId:x.shareId,...(taskId?{taskId}:{})})} onAttach={(x,attach)=>void mutate({action:'material_attach',id:m.id,revision:m.revision,shareId:x.shareId,attach,...(taskId?{taskId}:{})})}/><div className={styles.actions}><Button variant="outline" disabled={mutation.isPending||!!materialBlock} disabledReason={mutation.isPending?'La operación está en curso. Esperá a que termine para continuar.':materialBlock} onClick={()=>setPicker(true)}>Agregar material de venta</Button></div><SalesMaterialPicker opened={picker} context={{accountId:m.accountId}} busy={mutation.isPending&&mutation.variables?.action==='material_add'} includedIds={materials.map(x=>x.materialId)} onClose={()=>{if(!mutation.isPending)setPicker(false)}} onPick={x=>void mutate({action:'material_add',id:m.id,revision:m.revision,materialId:x.id,attach:false,...(taskId?{taskId}:{})})} error={picker&&mutation.error&&mutation.variables?.action==='material_add'?mutation.error.message:''}/></div>
 <div className={styles.actionBar}><span className={styles.muted}>{dirty?'Cambios sin guardar':'Borrador guardado'}</span><Button disabled={mutation.isPending||!body.trim()||missingVariables.length>0||(m.channel==='email'&&!subject.trim())} disabledReason={(mutation.isPending) ? "La operación está en curso. Esperá a que termine para continuar." : "Completá o quitá las variables faltantes antes de continuar."} onClick={()=>mutate({action:'edit',id:m.id,revision:m.revision,...(taskId?{taskId}:{}),subject,body})}><Eye size={16}/>{mutation.isPending?'Guardando mensaje…':'Guardar cambios'}</Button>{!!m.textBody&&<Button variant="ghost" disabled={mutation.isPending} disabledReason={BUSY} onClick={discardEdits}>{dirty?'Descartar cambios':'Volver al mensaje final'}</Button>}</div></div>}
 {(!draft||!editing)&&!staleDraft&&!draftConflict&&preview&&<section className={styles.reviewSection}><div className={styles.reviewHeading}><div><h3>{draft?'Revisá el contenido final':'Contenido utilizado'}</h3><p className={styles.muted}>{draft?'Este es el contenido guardado que usará el canal.':'Se conserva el mensaje utilizado y su destinatario.'}</p></div>{draft&&<Button size="sm" variant="outline" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>setEditing(true)}><Pencil size={14}/>Editar</Button>}</div>
 {m.channel==='email'&&<p className={styles.subjectLine}><strong>Asunto</strong><span>{m.subject}</span></p>}
 {m.channel==='email'?<EmailReadingView text={m.textBody??''} html={m.htmlBody??''}/>:ig?<div className={styles.readableMessage} aria-label="Texto que se copia">{m.textBody||m.body}</div>:<div className={styles.whatsappCanvas}><div className={styles.whatsapp} dangerouslySetInnerHTML={{__html:whatsappTextToReadOnlyHtml(m.body)}}/></div>}
 {draft&&<MaterialSummary materials={materials}/>}
 </section>}
 {draft&&<div className={styles.confirmSection} hidden={editing}>{ig&&<InstagramReviewNotices username={m.recipient.replace(/^@/,'')} autoConfirm={igFlags.autoConfirm} shared={igFlags.shared}/>}<div className={styles.actionBar}><p className={styles.muted}>{m.channel==='email'?'Brevo acepta el email; la entrega se confirma por separado.':ig?'Se abrirá Instagram con el mensaje copiado. Instagram no permite cargar el texto en el chat: lo pegás vos.':'Se abrirá WhatsApp. Después podés registrar si efectivamente lo enviaste.'}</p>{!actionSlot&&sendButton}</div>{gated&&<UserscriptGateNotice gate={scriptGate}/>}</div>}
 {draft&&actionSlot&&createPortal(sendButton,actionSlot)}
 {draft&&actionSlot&&editing&&gated&&<UserscriptGateNotice gate={scriptGate}/>}
 {/* Outside the draft block: after the dispatch the message is no longer a draft, and the way to the same attempt must stay visible. */}
 {externalUrl&&<p role="alert">No se pudo abrir WhatsApp automáticamente. El intento quedó guardado como No confirmado. <a href={externalUrl} target="_blank" rel="noreferrer">Abrir el mismo intento en WhatsApp</a>.</p>}
 {!['draft','cancelled','submitting'].includes(m.status)&&<section className={styles.outcomeSection}><h3>Estado del contacto</h3><p className={styles.muted}>{m.status==='whatsapp_opened'?WHATSAPP_OPENED_HINT:ig&&m.status==='instagram_opened'?'Abrir Instagram no confirma el envío: lo confirma el aviso de Instagram o tu respuesta.':'Las respuestas recibidas se registran aparte, con su categoría y resumen.'}</p>
 {ig&&alreadySent&&<p role="status"><strong>Ya está enviado: Instagram confirmó este mensaje.</strong></p>}
 {igWaiting&&<div className={styles.instagramWaiting} role="status"><p><strong>{INSTAGRAM_WAITING_STATUS}</strong></p><p className={styles.muted}>{INSTAGRAM_WAITING_HINT}</p></div>}
 {ig&&m.status==='instagram_opened'&&<InstagramOpenedActions text={m.textBody||m.body} recipient={m.recipient} state={igState} threadId={igThread} onToast={message=>toast.info(message)}/>}
 {((m.channel==='whatsapp'&&m.status==='whatsapp_opened')||(ig&&m.status==='instagram_opened'))&&!hideWhatsAppResolution&&!igWaiting&&<p className={styles.muted}>Cuando lo mandes, el script confirma el envío. Después registrá cómo te fue con «Registrar comunicación».</p>}</section>}
 {retryable&&<div role="group" aria-label="Reintentar sin adjuntos" className={styles.editSection}><p>Brevo rechazó este email. Si fue por los adjuntos, podés preparar un borrador nuevo con el mismo texto y los mismos enlaces, sin adjuntar archivos. No se envía solo: lo revisás y lo mandás.</p><div className={styles.actions}><Button variant="outline" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>{retryKey.current??=crypto.randomUUID();void mutate({action:'material_retry_without_attachments',id:retryKey.current,messageId:m.id,...(taskId?{taskId}:{})})}}>{mutation.isPending&&mutation.variables?.action==='material_retry_without_attachments'?'Preparando…':'Reintentar sin adjuntos'}</Button></div></div>}
 {draft&&<Disclosure><DisclosureSummary>Opciones del borrador</DisclosureSummary><p>El borrador guardado se conserva al cerrar. Si ya no lo necesitás, podés cancelarlo.</p><label className={styles.check}><Checkbox  disabled={mutation.isPending} checked={cancel} onChange={e=>setCancel(e.target.checked)}/>Quiero cancelar este borrador</label><Button variant="outline" disabled={!cancel||mutation.isPending||dirty} disabledReason={(mutation.isPending) ? "La operación está en curso. Esperá a que termine para continuar." : "Guardá o descartá los cambios pendientes antes de continuar."} onClick={()=>mutate({action:'cancel_draft',id:m.id,revision:m.revision,...(taskId?{taskId}:{})})}>Cancelar borrador</Button></Disclosure>}
 {draftConflict?<p className={styles.errorBox} role="alert">Este borrador cambió en otra ventana. Revisalo antes de seguir.</p>:mutation.error&&<p className={styles.errorBox} role="alert">{mutation.error.message}</p>}
 </section>;
}

function EmailReadingView({text,html}:{text:string;html:string}){const [styled,setStyled]=useState(false);return <><p className={styles.muted}>Leé el mensaje completo junto con el asunto. La vista de diseño muestra cómo se presenta el email.</p><Button variant="outline" aria-pressed={styled} onClick={()=>setStyled(!styled)}>{styled?'Volver al texto completo':'Ver diseño del email'}</Button>{styled?<iframe sandbox="" title="Vista previa del email" srcDoc={html} className={styles.preview}/>:<div className={styles.readableMessage}>{text}</div>}</>;}
