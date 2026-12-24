import {templateCompatibility,orderTemplatesBySpecificity,businessComposerTemplates,composerDraftPurpose,composerScopeLine,suggestedTemplateId} from '../helpers/messageTemplatePolicy';
import {recentActivityActor,recentActivityText,recentRegisteredContact} from '../helpers/recentContact';
import {channelRecipientChoice,confirmSendBlockReason} from '../helpers/communicationRecipient';
import {canLogContactOutcome} from '../helpers/contactOutcome';
import {canModifyBusiness} from '../helpers/businessPermissions';
import {contactPurposeLabel,composerTemplatePurposes,type ContactPurpose} from '../helpers/contactPurpose';
import {generalRecipientChoice} from '../helpers/generalRecipient';
import {actorLabel,channelLabel} from '../helpers/crmLabels';
import {canPrepareDelegatedMessage} from '../helpers/delegatedMessagePolicy';
import { NativeSelect } from './NativeSelect';
import {ContactTemplateList} from './ContactTemplateList';
import {canRewordTemplate} from '../helpers/templateRewording';
import {useUnsavedChanges} from './UnsavedChanges';
import React,{useEffect,useMemo,useState,useRef,useId,type ReactNode} from 'react';import {useMutation,useQuery} from '@tanstack/react-query';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,pickerOpen,useDialogState} from './Dialog';import {Button} from './Button';import {MessageComposer} from './MessageComposer';
import {getCommercialDetail} from '../endpoints/commercial.schema';import {getCommunication,postCommunication,type PreparedMessage} from '../endpoints/communication.schema';
import {htmlToPlainText,renderMessageTemplate} from '../helpers/renderMessageTemplate';
import {templatePreviewSource,type TemplateMaterialRef} from '../helpers/templateMaterials';
import {useAuth} from '../helpers/useAuth';
import {sentStatusLabel} from '../helpers/communicationTimeline';
import {formatDateTime} from '../helpers/crmDates';
import {Mail,MessageCircle,Minus,Maximize2,X,Instagram,PenLine,RefreshCw} from 'lucide-react';
import {contactDestination} from '../helpers/contactDestination';
import {normalizeInstagramUsername} from '../helpers/instagramChat';
import styles from './ContactTemplateDialog.module.css';
import {messageSender} from '../helpers/messageSender';
import {VOCAB} from '../content/vocabulary';
import {PersonPhoneDncNotice} from './PersonPhoneDncWarning';
import {buildMessageTemplateContext} from '../helpers/messageTemplateContext';
type Template={id:string;channel:string;name:string;subject:string|null;body:string;vertical:string|null;commercialProfile:string|null;purpose?:string|null;active?:boolean;materialRefs?:TemplateMaterialRef[]};
/** Business contact scope (spec 96 D5; since spec 111 every contact is about the business): the business, its purpose and the aclaración of «Otro». */
export type GeneralContactScope={accountId:string;purpose:ContactPurpose;otherPurpose:string;confirmedClient?:boolean};
/**
 * The contact step and its composer (spec 96 §2.3–2.6): who it goes to, the template list and, once a template or «Escribir desde
 * cero» (footer) prepared the draft, the composer on its final view. `lead` is the pre-111 management source (no caller passes it since spec 111); `general` is the business
 * contact (it wins over `lead`); neither shows only `pickers` with `blockReason` (e.g. «Elegí sobre qué es el contacto»). `pickers` renders the parent's inline
 * choices (channel, «Sobre», purpose) above the recipient. Without `onLog` the composer closes with a toast once the channel surely opened
 * (no chained outcome); with `onLog` (a task's completion path) it stays open with «Registrar comunicación».
 * The context is one «Para: …» line; «Cambiar» expands `pickers` and the person select. They start expanded when `contextRequired` or the
 * person must be chosen, and stay open once expanded. `contextNotices` (parent statuses and blocks) are never collapsed. The draft's final
 * button is portaled into the sticky footer.
 */
export function ContactTemplateDialog({open,onOpenChange,channel,lead,general,pickers,contextRequired=false,contextNotices,blockReason='',templates,initialContactId,onLog,onAddChannel,onFinished,presentation='dialog',returnFocusTo,onFloatingClose,onFloatingOpen,taskId,initialMaterialId}:{open:boolean;general?:GeneralContactScope;pickers?:ReactNode;/** Something in `pickers` must be chosen (no «Sobre», purpose incomplete, channel without data): they start expanded. */contextRequired?:boolean;/** Parent statuses and blocks shown above the collapsible context, never inside it. */contextNotices?:ReactNode;/** Keeps templates and the final button off with this reason (permission, archived, «No contactar» or a purpose still incomplete). */blockReason?:string;/** Sales material added once to the prepared draft (spec 89 §8.2). */initialMaterialId?:string;onOpenChange:(v:boolean)=>void;/** `instagram` (spec 92) always writes to the business username; there is no person to pick. */channel:'email'|'whatsapp'|'instagram';/** Gone with spec 111 (no managements); kept optional so old callers compile. */lead?:null;templates:Template[];initialContactId?:string;onLog?:(contactId:string,channel:string)=>void;onAddChannel?:()=>void;onFinished?:()=>void;presentation?:'dialog'|'floating';returnFocusTo?:HTMLElement|null;onFloatingClose?:(floating:boolean)=>void;/** Called once when the composer opens as a floating panel (its presentation is fixed while open). */onFloatingOpen?:()=>void;taskId?:string}){
 const {authState}=useAuth();
 const [contactId,setContactId]=useState<string|null>(null),[message,setMessage]=useState<PreparedMessage|null>(null),[search,setSearch]=useState('');
 const leadId=general?'':'',accountKey=general?.accountId??'',scoped=!!general;
 const q=useQuery({queryKey:['commercial-detail',accountKey,leadId],queryFn:()=>getCommercialDetail(accountKey),enabled:open&&scoped});
 const history=useQuery({queryKey:general?['communication','account',accountKey]:['communication',leadId],queryFn:()=>getCommunication(accountKey),enabled:open&&scoped});
 useEffect(()=>{if(open){setContactId(initialContactId??null);setMessage(null);setSearch('')}},[open,channel,leadId,accountKey,initialContactId]);
 const account=q.data?.account;
 // The business contact reads the business itself for the preview and the general channel.
 const src=general?(account?{id:account.id,accountId:account.id,nombre:account.nombre,ciudad:account.ciudad,email:account.email,telefono:account.whatsapp||account.telefono,tipo:account.tipo,subtipo:account.subtipo,sitioWeb:account.sitioWeb,commercialProfile:null,assignedUserEmail:account.assignedUserEmail}:null):lead;
 const contacts=q.data?.contacts.filter(c=>!c.deletedAt)??[];const opp=undefined as {primaryContactId?:string|null;opportunityName?:string|null;assignedUserEmail?:string|null;createdAt?:Date|null}|undefined;const preferred=contacts.find(c=>String(c.id)===String(opp?.primaryContactId))||(contacts.length===1?contacts[0]:contacts.find(c=>c.isPrimary));const legacy=false;
 const instagram=channel==='instagram',storedChannel=instagram?'social':channel,instagramUsername=instagram?normalizeInstagramUsername(account?.perfilInstagram):null;
 // Without `general` the spec 91 rule applies; the business contact chooses among the people with this channel, or uses the business value when nobody has it.
 const candidates=general&&!instagram?contacts.filter(c=>String((channel==='email'?c.email:c.phone)??'').trim()):[];
 // The business option: its email, or its WhatsApp, else its landline, as stored (`src.telefono`); the server applies the same order and the 9 rule.
 const businessValue=general&&!instagram?String((channel==='email'?src?.email:src?.telefono)??'').trim():'';
 const choice=general?generalRecipientChoice({candidates,requestedId:initialContactId,businessValue}):channelRecipientChoice({contacts,channel:instagram?'whatsapp':channel,requestedId:initialContactId,legacy,generalValue:channel==='email'?src?.email:src?.telefono});
 const effective=instagram?'':contactId??choice.recipientId;
 const mustChooseRecipient=!instagram&&choice.mustChoose&&contactId===null;
 const person=contacts.find(c=>String(c.id)===effective);const recipient=instagram?(instagramUsername?'@'+instagramUsername:null):mustChooseRecipient||(general&&!effective&&candidates.length>0&&!businessValue)?null:effective?(channel==='email'?person?.email:person?.phone):general?businessValue||null:(channel==='email'?src?.email:src?.telefono);
 const currentUser=authState.type==='authenticated'?authState.user:undefined;
 // Owner review of spec 96: one «Para: …» line. The controls start collapsed when everything is resolved and open (and stay open) once a choice is required.
 const [expanded,setExpanded]=useState(false),controlsId=useId(),[actionSlot,setActionSlot]=useState<HTMLDivElement|null>(null);
 const contextNeeded=mustChooseRecipient||contextRequired;
 useEffect(()=>{if(open)setExpanded(false)},[open]);
 useEffect(()=>{if(contextNeeded)setExpanded(true)},[contextNeeded]);
 const showControls=!scoped||expanded,canExpand=!!pickers||(!instagram&&contacts.length>0);
 const purposeLabel=general?(general.purpose==='other'&&general.otherPurpose.trim()?general.otherPurpose.trim():contactPurposeLabel(general.purpose)):null;
 const scopeSummary=general?purposeLabel??'':'';
 const delegated=!general&&canPrepareDelegatedMessage({taskPending:!!taskId,taskAssigneeEmail:taskId?currentUser?.email??null:null,managementOwnerEmail:opp?.assignedUserEmail??null,userEmail:currentUser?.email??null,admin:currentUser?.role==='admin',doNotContact:account?.doNotContact===true});
 const canPrepare=general?canModifyBusiness(currentUser,account):delegated;
 const restriction=history.data?.restrictions.find(r=>!r.liftedAt&&['all',storedChannel].includes(r.channel)&&((effective&&String(r.contactId)===effective)||(!r.contactId&&(general?r.leadId==null:String(r.leadId)===leadId))));
 const blocked=account?.doNotContact||!!restriction;const recent=history.data?.recentMessages.find(m=>((effective?m.contactId===effective:!m.contactId&&!!general)||(m.channel===storedChannel&&m.recipient===recipient))&&m.status!=='draft'&&m.status!=='cancelled'&&!!m.lastInteractionAt&&Date.now()-new Date(m.lastInteractionAt).getTime()<(history.data?.recentContactHours??72)*3600000);
 // Owner decision 2026-12-02: a contact logged with «Registrar comunicación» also counts; the newest of both is shown.
 const recentActivity=recentRegisteredContact({activities:history.data?.recentActivities??[],channel,contactId:effective||null,hours:history.data?.recentContactHours??72});
 const showActivity=!!recentActivity&&(!recent||new Date(recentActivity.occurredAt).getTime()>new Date(recent.lastInteractionAt!).getTime());
 const allowedPurposes=composerTemplatePurposes(account?.status);
 const applicable=general?businessComposerTemplates({templates,channel:storedChannel,verticals:account?[account.tipo,...(account.classifications??[]).map(c=>c.tipo)]:[],purpose:general.purpose,allowedPurposes}):orderTemplatesBySpecificity(templates.filter(t=>t.active!==false&&templateCompatibility(t,{channel:storedChannel,vertical:null,commercialProfile:null})===null));
 const excluded=templates.filter(t=>t.channel===storedChannel).length-applicable.length;
 const rendered=(source:string,templateId?:string)=>renderMessageTemplate(source,buildMessageTemplateContext({accountId:account?.id??src?.accountId??src?.id??'',contactId:effective||null,name:src?.nombre,contact:person?.name,city:src?.ciudad,type:src?.tipo??(general?account?.tipo:undefined),subtype:src?.subtipo??(general?account?.subtipo:undefined),verticals:general?(account?.classifications??[]).map(c=>c.tipo):src?.tipo?[src.tipo]:(account?.classifications??[]).map(c=>c.tipo),subtypes:general?(account?.classifications??[]).map(c=>c.subtipo).filter((v):v is string=>!!v):src?.tipo?(src.subtipo?[src.subtipo]:[]):(account?.classifications??[]).map(c=>c.subtipo).filter((v):v is string=>!!v),phone:person?.phone??src?.telefono,email:person?.email??src?.email,website:src?.sitioWeb,...messageSender({responsibleEmail:src?.assignedUserEmail,profiles:null,currentUser:authState.type==='authenticated'?authState.user:null}),commercialProfile:src?.commercialProfile,isClient:!!account?.isClient,channel:storedChannel,purpose:general?.purpose??null,variation:0,previousPicks:(history.data?.templatePicks?.[String(templateId??'')]??{})}));
 const options=applicable.map(t=>({id:String(t.id),name:t.name,vertical:t.vertical,commercialProfile:t.commercialProfile,subject:channel==='email'&&t.subject?rendered(t.subject,t.id):null,text:htmlToPlainText(rendered(templatePreviewSource(t),t.id)),searchText:[t.name,t.subject,t.vertical,t.commercialProfile,htmlToPlainText(t.body)].join(' ')}));
 const [dirty,setDirty]=useState(false);const [busy,setBusy]=useState(false),[composerNotice,setComposerNotice]=useState<string|null>(null);const [floating]=useState(()=>presentation==='floating'&&typeof window!=='undefined'&&window.matchMedia('(min-width: 768px)').matches);
 // Close notifications run only after the unsaved-changes guard approves the close; the inline (floating) container never fires Dialog's onOpenChange.
 const closeComposer=()=>{if(floating)onFloatingClose?.(true);onOpenChange(false)};
 const guard=useUnsavedChanges(dirty,closeComposer,busy);
 // Spec 96 §2.6: no chained outcome question; the composer closes itself (with its toast) once the channel surely opened.
 const requestClose=guard.requestClose;const finish=()=>{if(onFinished)onFinished();else closeComposer();};
 const [minimized,setMinimized]=useState(false);const panelRef=useRef<HTMLDivElement>(null),openerRef=useRef<HTMLElement|null>(null);const titleId=useId();
 useEffect(()=>{if(!open)return;openerRef.current=returnFocusTo??document.activeElement as HTMLElement;setMinimized(false)},[open,floating]);
 // The server rechecks this; here "Sí, se envió" just stays off while the business, the management or the person cannot be contacted.
 const sentBlock=message?(q.data&&history.data?confirmSendBlockReason({account:q.data.account,message,restrictions:history.data.activeRestrictions??history.data.restrictions}):'Cargando las restricciones de contacto…'):'';
 const preparing=useRef(false),requestKeys=useRef(new Map<string,string>());
 const prepare=useMutation({mutationFn:postCommunication,onSuccess:d=>setMessage(d as PreparedMessage)});
 useEffect(()=>{if(open&&floating)onFloatingOpen?.()},[open,floating]);
 useEffect(()=>{if(!open||!floating)return;panelRef.current?.focus();return()=>{if(openerRef.current?.isConnected)openerRef.current.focus({preventScroll:true})}},[open,floating]);
  useEffect(()=>{if(!open||!floating)return;const restore=()=>setMinimized(false);window.addEventListener('crm:restore-floating-composer',restore);return()=>window.removeEventListener('crm:restore-floating-composer',restore)},[open,floating]);
 const prepareMessage=async(templateId:string|null,variation=0)=>{if(preparing.current||!scoped)return;preparing.current=true;const draftPurpose=general?composerDraftPurpose({templatePurpose:templateId?templates.find(t=>t.id===templateId)?.purpose:null,fallback:general.purpose,allowedPurposes}):'other';const key=JSON.stringify([general?'general:'+general.accountId+':'+general.purpose:leadId,effective,channel,templateId,variation,taskId]);if(!requestKeys.current.has(key))requestKeys.current.set(key,crypto.randomUUID());try{await prepare.mutateAsync(general?{action:'prepare_general',id:requestKeys.current.get(key)!,accountId:general.accountId,contactId:effective||null,channel,purpose:draftPurpose,otherPurpose:draftPurpose==='other'?general.otherPurpose.trim():null,templateId,variation}:undefined as never);requestKeys.current.delete(key)}catch{}finally{preparing.current=false}};
 // One reason for the templates and «Escribir desde cero»; empty when a draft can be prepared.
 const pickReason=prepare.isPending?'Preparando el borrador. Esperá a que termine.':blockReason?blockReason:q.error||history.error?'Reintentá la carga de contactos y restricciones antes de continuar.':q.isPending||history.isPending?'Esperá a que se carguen los contactos y las restricciones.':!canPrepare?'Solo el responsable del negocio o un administrador puede preparar mensajes.':blocked?'El negocio o destinatario tiene una restricción de contacto activa.':!recipient?'Elegí un destinatario válido antes de continuar.':'';
 // «Otra redacción» only exists when it would change the text (phrases with alternatives); it prepares a new draft, like changing the template.
 const draftTemplate=message?.status==='draft'?message.templateSnapshot:null,hasRewording=useMemo(()=>draftTemplate?.id!=null&&canRewordTemplate({snapshot:draftTemplate}),[draftTemplate]);
 const draftBlocked=dirty||busy||prepare.isPending;
 // Owner review of spec 96: «Enviar material» skips the template list and opens a free draft with the material (once per channel), so the seller
 // sees the message and «Abrir WhatsApp» at once; the model can be changed above the draft. «Cambiar destinatario o modelo» still goes back to the list.
 const autoDraftKey=useRef('');
 const autoDraftReady=!!initialMaterialId&&open&&scoped&&!message&&!blockReason&&canPrepare&&!blocked&&!!recipient&&!!q.data&&!history.isPending&&!history.error&&!prepare.isPending;
 useEffect(()=>{const key=[channel,leadId,accountKey].join(':');if(!autoDraftReady||autoDraftKey.current===key)return;autoDraftKey.current=key;void prepareMessage(null);},[autoDraftReady,channel,leadId,accountKey]);
 return <Dialog open={open} onOpenChange={v=>{if(!v&&!busy&&!prepare.isPending)requestClose()}}><FloatingEscapeHandler open={open} floating={floating} busy={busy||prepare.isPending} requestClose={requestClose}/><DialogContent inline={floating} ref={panelRef} tabIndex={floating? -1:undefined} role={floating?'dialog':undefined} aria-modal={floating?'false':undefined} aria-labelledby={floating?titleId:undefined} className={floating?styles.floating:styles.dialog} showCloseButton={!floating}>
 <DialogHeader className={styles.header+(minimized?' '+styles.minimizedHeader:'')}><div className={styles.heading}><span className={styles.channelIcon}>{channel==='email'?<Mail size={20}/>:instagram?<Instagram size={20}/>:<MessageCircle size={20}/>}</span><div><DialogTitle id={floating?titleId:undefined}>{channel==='email'?'Preparar email':instagram?'Preparar Instagram':'Preparar WhatsApp'}</DialogTitle>{!minimized&&<DialogDescription>{src?.nombre}</DialogDescription>}</div></div>{floating&&<div className={styles.windowControls}><Button variant="ghost" aria-expanded={!minimized} aria-label={minimized?'Restaurar':'Minimizar'} onClick={()=>setMinimized(value=>!value)}>{minimized?<Maximize2 size={17}/>:<Minus size={17}/>}</Button><Button variant="ghost" aria-label="Cerrar" disabled={busy||prepare.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={requestClose}><X size={17}/></Button></div>}{minimized&&(composerNotice||prepare.error||q.error||history.error||(message?.status==='submitting'||message?.status==='unknown'||((message?.status==='whatsapp_opened'||message?.status==='instagram_opened')&&canLogContactOutcome(message.status))))&&<span role="status" className={styles.warningDot}>Aviso</span>}{message&&!minimized&&<p className={styles.subtitle}>Revisá el mensaje y abrí el canal desde el botón final.</p>}</DialogHeader>
 <div className={minimized?styles.hiddenContent:styles.content} aria-hidden={minimized||undefined}>
 <div className={styles.scrollBody}>
 {!message&&scoped&&<section className={styles.recipientBox} aria-label="Destino del mensaje">
 <p className={styles.summary}><span>{instagram?(q.isPending?'Cargando el negocio…':recipient?<>Para: <span>{recipient}</span></>:'El negocio no tiene un usuario de Instagram válido.'):q.isPending?'Cargando contactos…':mustChooseRecipient?'Elegí a quién enviar este mensaje.':recipient?<>Para: {person?.name?person.name+' · ':''}{recipient}</>:'Sin '+(channel==='email'?'email':'teléfono')+' cargado para este contacto'}</span>{scopeSummary&&<span className={styles.scope}> · {scopeSummary}</span>}{canExpand&&!expanded&&!q.isPending&&<> <Button size="sm" variant="ghost" className={styles.change} aria-expanded={false} aria-controls={controlsId} onClick={()=>setExpanded(true)}>Cambiar</Button></>}</p>
 {!recipient&&!q.isPending&&onAddChannel&&<Button variant="outline" onClick={onAddChannel}>{instagram?'Agregar o editar datos de contacto':'Agregar teléfono o email'}</Button>}</section>}
 {/* One position for both states and hidden, not unmounted: the parent's pickers keep their state while collapsed. */}
 {!message&&<div id={controlsId} className={styles.contextControls} hidden={!showControls}>{pickers}
 {scoped&&showControls&&!instagram&&contacts.length>0&&<label className={styles.recipient}>Contacto<NativeSelect aria-label="Destinatario" value={mustChooseRecipient?'__choose__':effective} disabled={prepare.isPending||q.isPending} onChange={e=>setContactId(e.target.value==='__choose__'?null:e.target.value)}>{mustChooseRecipient&&<option value="__choose__" disabled>Elegí una persona</option>}{(!general||!candidates.length||!!businessValue)&&<option value="">{general&&businessValue?`Del negocio · ${businessValue}`:'Canal general del negocio'}</option>}{(general?candidates:contacts).map(c=><option key={c.id} value={String(c.id)}>{c.name}{c.isPrimary?' · Principal':''}</option>)}</NativeSelect></label>}
 {scoped&&instagram&&<p className={styles.recipientHelp}>Instagram del negocio: es el mismo usuario que usamos para asociar los mensajes recibidos.</p>}</div>}
 {!message&&contextNotices}
 {!message&&!scoped&&blockReason&&<p className={styles.recipientHelp} role="status">{blockReason}</p>}
 {!message&&scoped&&<>
 {channel==='whatsapp'&&!mustChooseRecipient&&<PersonPhoneDncNotice businesses={person?.dncPhoneBusinesses}/>}
 {blocked&&<p className={styles.warning} role="alert"><strong>No contactar</strong><span>{restriction?.reason||'Restricción del negocio'}</span></p>}
 {q.data&&!canPrepare&&<p role="alert">{general?'Solo el responsable del negocio o un administrador puede contactarlo.':'Solo el responsable del negocio o un administrador puede preparar mensajes. Tener una tarea asignada no otorga ese permiso.'}</p>}
 {blockReason&&<p className={styles.recipientHelp} role="status">{blockReason}</p>}
 {showActivity&&recentActivity?<p className={styles.recentNotice} role="status"><strong>Contacto reciente:</strong> {recentActivityActor({activity:recentActivity})} «{recentActivityText({activity:recentActivity})}» el {formatDateTime(recentActivity.occurredAt)}. Revisalo antes de iniciar otro contacto.</p>
  :recent&&<p className={styles.recentNotice} role="status"><strong>Contacto reciente:</strong> {recent.recipientName||'Sin nombre informado'} · {formatDateTime(recent.lastInteractionAt!)} · {channelLabel(recent.channel)} · {sentStatusLabel(recent)} · {actorLabel(recent.lastActorEmail,null,currentUser?.email)}. Revisalo antes de iniciar otro contacto.</p>}
 <ContactTemplateList options={options} search={search} onSearch={setSearch} suggestedId={suggestedTemplateId({templates:applicable,purpose:general?.purpose??null})} busy={prepare.isPending} disabledReason={pickReason} onPick={id=>void prepareMessage(id)}
  scopeLine={composerScopeLine({verticals:account?[account.tipo,...(account.classifications??[]).map(c=>c.tipo)]:[src?.tipo],excluded})}/>
 {history.isPending&&<p className={styles.recipientHelp} role="status">Verificando restricciones y contactos recientes…</p>}{prepare.isPending&&<p className={styles.recipientHelp} role="status">Preparando borrador…</p>}</>}
 {message?.status==='draft'&&<div className={styles.modelPicker}><label className={styles.recipient}>Mensaje modelo<NativeSelect aria-label="Mensaje modelo" value={message.templateSnapshot?.id==null?'':String(message.templateSnapshot.id)} disabled={dirty||busy||prepare.isPending} onChange={e=>void prepareMessage(e.target.value||null)}><option value="">Mensaje libre</option>{message.templateSnapshot?.id!=null&&!applicable.some(t=>String(t.id)===String(message.templateSnapshot.id))&&<option value={String(message.templateSnapshot.id)}>{String(message.templateSnapshot.name??'Modelo actual')}</option>}{applicable.map(t=><option key={t.id} value={String(t.id)}>{t.name}</option>)}</NativeSelect></label>{hasRewording&&<Button size="sm" variant="outline" className={styles.rewording} disabled={draftBlocked} disabledReason={dirty?'Guardá o descartá los cambios para pedir otra redacción.':'La operación está en curso. Esperá a que termine para continuar.'} onClick={()=>void prepareMessage(String(draftTemplate.id),Number(draftTemplate.variation??0)+1)}><RefreshCw size={16} aria-hidden="true"/>Otra redacción</Button>}<p className={styles.recipientHelp}>{prepare.isPending?'Preparando el borrador con el modelo elegido…':dirty?'Guardá o descartá los cambios para cambiar el modelo.':initialMaterialId?'Al cambiarlo se arma un borrador nuevo con ese modelo; el material se agrega solo.':'Al cambiarlo se arma un borrador nuevo con ese modelo.'}</p></div>}
 {message&&<MessageComposer key={message.id} initial={message} taskId={taskId} initialMaterialId={initialMaterialId} onChange={setMessage} onDirtyChange={setDirty} onBusyChange={setBusy} onNoticeChange={setComposerNotice} hideWhatsAppResolution={!onLog} sentBlockReason={sentBlock} blockReason={blockReason||undefined} onOpened={onLog?undefined:finish} actionSlot={actionSlot}/>}
 {(prepare.error||q.error||history.error)&&<p className={styles.warning} role="alert">{prepare.error?.message||q.error?.message||history.error?.message}</p>}{(q.error||history.error)&&<Button variant="outline" onClick={()=>{void q.refetch();void history.refetch()}}>Reintentar carga de destinatarios y restricciones</Button>}
 </div></div>
 <DialogFooter className={[styles.footer,minimized?styles.hiddenContent:''].filter(Boolean).join(' ')}>{!message&&scoped&&<Button variant={!q.isPending&&!applicable.length?'primary':'outline'} disabled={!!pickReason} disabledReason={pickReason} onClick={()=>void prepareMessage(null)}><PenLine size={16} aria-hidden="true"/>Escribir desde cero</Button>}{onLog&&message&&!['draft','cancelled','submitting'].includes(message.status)&&<Button disabled={dirty||busy} disabledReason={(busy) ? "La operación está en curso. Esperá a que termine para continuar." : "Guardá o descartá los cambios pendientes antes de continuar."} onClick={()=>onLog(message.contactId??'',message.channel)}>{VOCAB.registerCommunication}</Button>}{message?.status==='draft'&&<Button variant="ghost" disabled={dirty||busy} disabledReason={(busy) ? "La operación está en curso. Esperá a que termine para continuar." : "Guardá o descartá los cambios pendientes antes de continuar."} onClick={()=>setMessage(null)}>Cambiar destinatario o modelo</Button>}<Button variant="outline" disabled={busy||prepare.isPending} disabledReason={(busy || prepare.isPending) ? "La operación está en curso. Esperá a que termine para continuar." : "Estamos preparando el mensaje. Esperá a que termine."} onClick={requestClose}>Cerrar</Button><div ref={setActionSlot} className={styles.footerAction}/></DialogFooter>{guard.confirmation}</DialogContent></Dialog>;
}

// Capture phase, like Dialog: a real key press commits a picker's close before bubbling document listeners run, so they would see no open picker.
function FloatingEscapeHandler({open,floating,busy,requestClose}:{open:boolean;floating:boolean;busy:boolean;requestClose:()=>void}){const ctx=useDialogState();useEffect(()=>{if(!open||!floating)return;const listener=(event:KeyboardEvent)=>{if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||pickerOpen(event)||ctx.hasOpenChild||busy||document.querySelector('[aria-modal=\"true\"]'))return;requestClose()};document.addEventListener('keydown',listener,true);return()=>document.removeEventListener('keydown',listener,true)},[open,floating,ctx.hasOpenChild,busy,requestClose]);return null}
