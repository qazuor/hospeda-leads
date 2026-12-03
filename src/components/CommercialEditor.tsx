import {useLocation} from 'react-router-dom';
import { Textarea } from './Textarea';
import { Input } from './Input';
import { NativeSelect } from './NativeSelect';
import { Checkbox } from './Checkbox';
import {PersonPhoneDncWarning} from './PersonPhoneDncWarning';
import {EditDuplicateWarning} from './EditDuplicateWarning';
import {findSimilarBusinesses,type DuplicateCandidate as LegacyDuplicateCandidate,type SimilarCandidate} from '../endpoints/business_duplicate_check.schema';
import {isDncPhoneMatch} from '../helpers/businessDuplicateMatch';
import {useDebounce} from '../helpers/useDebounce';
import {useUnsavedChanges} from "./UnsavedChanges";
import React, { useId, useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./Dialog";
import { Button } from "./Button";
import { getSettings } from "../endpoints/settings_GET.schema";
import { saveCommercial, type Account, type Contact, type CommercialDetail, type DuplicateBlockedError } from "../endpoints/commercial.schema";
import {CrmApiError} from '../helpers/apiClient';
import { useAuth } from "../helpers/useAuth";
import {crmSuccess} from '../helpers/crmFeedback';
import {crmError} from '../helpers/crmErrors';
import {isOperationalUser} from '../helpers/operationalUsers';
import {matchContactPosition} from '../helpers/contactPosition';
import {editedOtherLinks,isWebLink,joinOtherLinks,splitOtherLinks} from '../helpers/otherLinks';
import styles from "./Commercial.module.css";
import {CityInput} from './CityInput';
import {catalogCityNotice,cityToSave} from '../helpers/catalogCity';
import {canModifyBusiness} from '../helpers/businessPermissions';
import {sellerGroupNotice} from '../helpers/sellerGroupNotice';
import {BusinessClassificationsField,type BusinessClassification} from './BusinessClassificationsField';
import type {RecordChannelField} from '../helpers/businessRecord';

/**
 * What the editor edits. A new business is created in «Agregar negocio» (`/accounts/new`), never here. `focus` (the record's «Agregar …»
 * channel actions) is the business field that gets the focus when the editor opens.
 */
export type EditorTarget={kind:"account";item:Account;focus?:RecordChannelField}|{kind:"contact";item?:Contact}|{kind:"archive"}|{kind:"delete_account"}|{kind:"delete_contact";item:Contact};
/** Name and city head the business editor; the rubro (classifications) goes right after them. */
const accountFields=[['nombre','Nombre del negocio'],['ciudad','Ciudad']];
/** Owner decision (smoke B1): «Datos de contacto», all optional. */
const contactDataFields=[['whatsapp','WhatsApp'],['email','Email'],['direccion','Dirección'],['telefono','Teléfono fijo']];
/** Owner decision (smoke B1): «Links», all optional, plus «Otros links» (stored one per line in `verificationUrls`). */
const linkFields=[['perfilFacebook','Facebook'],['perfilInstagram','Instagram'],['urlGmap','Google Maps'],['perfilAirbnb','Airbnb'],['perfilBooking','Booking'],['perfilMercadoLibre','Mercado Libre'],['perfilTurismoEntreRios','Turismo Entre Ríos'],['sitioWeb','Sitio web propio']];
const contactFields=[['name','Nombre de la persona'],['position','Cargo'],['phone','Teléfono'],['email','Email'],['preferredChannel','Canal preferido'],['notes','Notas']];
/** Spec 104 (25): a stored value that is not in the current catalog is shown only while the record has it, named for what it is. */
export const OFF_LIST_HELP='Este valor no está en la lista actual. Elegí uno de la lista para corregirlo.';
const offListLabel=(value:string)=>value+' · no está en la lista';
/** «Ver negocio» on the saved toast, except when the user is already on that business (smoke 2). */
export function savedBusinessAction({id,pathname}:{id:string;pathname:string}):{label:string;href:string}|undefined {
  const href='/accounts/'+id;
  return pathname.replace(/\/$/,'')===href?undefined:{label:'Ver negocio',href};
}
const titles={account:"Datos del negocio",contact:"Persona de contacto",archive:"Archivar negocio",delete_account:"Mandar a la Papelera",delete_contact:"Quitar persona"};
type EditorProps={target:EditorTarget;detail?:CommercialDetail;onClose:()=>void;onSaved?:(id:string)=>void;/** After «Mandar a la Papelera»: leave the record (its queries would only answer 403). */onTrashed?:()=>void};
/** Business data, person, archive and trash dialogs of the business record (spec 111 §Ficha, pestaña Datos). */
export function CommercialEditor(props:EditorProps){
  return <CommercialEditorForm {...props}/>;
}
function CommercialEditorForm({target,detail,onClose,onSaved,onTrashed}:EditorProps){
  const {authState}=useAuth();
  const admin=authState.type==="authenticated"&&authState.user.role==="admin";
  /** Decision 8A: a seller with an open management (not the owner) only sees the contact fields; the server enforces the whitelist. */
  const contactOnly=!admin&&!!detail?.canEditContactData&&!!detail&&authState.type==="authenticated"&&!canModifyBusiness(authState.user,detail.account)&&(target.kind==="contact"||(target.kind==="account"&&!!target.item));
  const qc=useQueryClient();
  const settings=useQuery({queryKey:["settings"],queryFn:getSettings});
  const cities=(settings.data?.cities??[]).map(c=>c.name);const offListId=useId();
  const [draft,setDraft]=useState<Record<string,string>>(()=>{
    const item="item" in target?target.item:undefined;
    const entries=item?Object.entries(item).map(([k,v])=>[k,v==null?"":String(v)]):[];
    const initial=Object.fromEntries(entries);
    return initial;
  });
  const [originalLinks]=useState<string[]>(()=>target.kind==='account'?splitOtherLinks(target.item?.verificationUrls):[]);
  const [links,setLinks]=useState<string[]>(()=>originalLinks);
  const [primary,setPrimary]=useState(target.kind==="contact"?(target.item?.isPrimary??(!contactOnly&&!detail?.contacts.some(c=>c.isPrimary&&!c.deletedAt))):false);
  const [classifications,setClassifications]=useState<BusinessClassification[]>(()=>target.kind==='account'?(target.item?.classifications??(target.item?.tipo?[{tipo:target.item.tipo,subtipo:target.item.subtipo??null}]:[{tipo:'',subtipo:null}])):[]);
  const replacesPrimary=target.kind==="contact"&&!!detail?.contacts.some(c=>c.isPrimary&&!c.deletedAt&&String(c.id)!==String(target.item?.id??""));
  const [error,setError]=useState("");
  // Owner decision «opción 4»: the businesses the server reported with the same contact data, for the draft that was sent. While the
  // draft is unchanged it is listed and, when the server allows it (`confirmable`), the next save is «Guardar igual» (seller or admin).
  const [duplicateWarning,setDuplicateWarning]=useState<{draftKey:string;candidates:SimilarCandidate[];confirmable:boolean}|null>(null);
  const draftKey=JSON.stringify(draft),currentDuplicate=duplicateWarning?.draftKey===draftKey?duplicateWarning:null,confirmDuplicate=!!currentDuplicate?.confirmable;
  const effectiveSeller=target.kind==='account'?target.item?.assignedUserEmail:null;
  const linkedResponsibleNotice=target.kind==='account'&&target.item&&!target.item.archivedAt&&!target.item.deletedAt&&!target.item.mergedIntoId&&detail?.sellerGroup&&(draft.assignedUserEmail||null)!==(effectiveSeller??null)?sellerGroupNotice(detail.sellerGroup.members,String(target.item.id)):'';
  // Decision 13B: the person's phone matching a No contactar business only warns; the seller confirms she read it.
  const wantedPhoneQuery=target.kind==="contact"&&(draft.phone||"")!==(target.item?.phone??"")&&(draft.phone||"").replace(/\D/g,"").length>=6?(draft.phone||"").trim():"null";
  const phoneQuery=useDebounce(wantedPhoneQuery,400);
  const phoneCheck=useQuery({queryKey:["business-duplicate-check",phoneQuery],queryFn:({signal})=>findSimilarBusinesses({q:phoneQuery},{signal}),enabled:phoneQuery!=="null",staleTime:30000});
  // Decision 13B: another No contactar business with this phone only warns (spec 111 similarity search, phone mode).
  const personPhoneDnc:LegacyDuplicateCandidate[]=phoneQuery==="null"?[]:(phoneCheck.data?.candidates??[]).filter(c=>c.id!==String(detail?.account.id??"")&&isDncPhoneMatch({candidate:c})).map(c=>({id:c.id,nombre:c.name,ciudad:c.city,doNotContact:true,archived:c.relation==="archived",deleted:false,reasons:["person_phone"],canOpen:false,blocking:false}));
  const personKey=personPhoneDnc.map(c=>c.id).join(",");
  const [personAcknowledged,setPersonAcknowledged]=useState("");
  // Never save before the typed phone was checked (debounce lag or request in flight), nor before the warning was acknowledged.
  const phoneReviewReason=target.kind!=="contact"?"":wantedPhoneQuery!==phoneQuery||(phoneQuery!=="null"&&phoneCheck.isFetching)?"Revisando el teléfono…":personKey&&personAcknowledged!==personKey?"Leé el aviso del teléfono de la persona y marcá «Entendido» para seguir.":"";
  const submitting=useRef(false);
  const [baseline]=useState(()=>JSON.stringify({draft,primary,links:joinOtherLinks(links),classifications:(target.kind==='account'?(target.item?.classifications??(target.item?.tipo?[{tipo:target.item.tipo,subtipo:target.item.subtipo??null}]:[{tipo:'',subtipo:null}])):[]).filter(item=>item.tipo.trim())}));
  const location=useLocation();
  const mutation=useMutation({mutationFn:saveCommercial,onSuccess:async (result,input)=>{
    await qc.cancelQueries({queryKey:["leads"]});
    if(input.action==='account_trash'&&input.deleted){// Smoke N21: drop the trashed record's queries first so nothing refetches it, then leave.
     for(const id of input.accountIds){qc.removeQueries({queryKey:["commercial-detail",id]});qc.removeQueries({queryKey:["work","business",id]});}
     crmSuccess('Negocio mandado a la Papelera');onClose();onTrashed?.();
    }
    await Promise.all(["commercial","commercial-detail","leads","lead-stats","lead-journal","global-journal","analytics","myStats","trash-businesses","work","crm-search"].map(key=>qc.invalidateQueries({queryKey:[key],refetchType:"all"})));
    if(input.action==='contact_save')crmSuccess('Persona guardada',{label:'Ver persona',href:'/accounts/'+input.accountId+'?section=contacts&contactId='+result.id});
    else if(input.action==='account_archive')crmSuccess(input.archived?'Negocio archivado':'Negocio desarchivado');// Smoke 3 m5
    else if(input.action==='account_save')crmSuccess('Negocio guardado',savedBusinessAction({id:result.id,pathname:location.pathname}),input.ciudad&&input.ciudad!==(draft.ciudad||'').trim()?catalogCityNotice(input.ciudad):undefined);
    if(input.action==='account_trash'&&input.deleted)return;
    onSaved?.(result.id);onClose();
  }});
  const guard=useUnsavedChanges(JSON.stringify({draft,primary,links:joinOtherLinks(links),classifications:classifications.filter(item=>item.tipo.trim())})!==baseline,onClose,mutation.isPending);
  const focusKey=target.kind==="account"?target.focus:undefined;
  // «Agregar …» from the record: the field gets the focus through `data-autofocus` (Mantine's focus trap) and, once the drawer is open
  // (`onOpenAutoFocus` runs after the enter transition), it is scrolled to the middle of the drawer, which is long.
  const focusRef=useRef<HTMLInputElement>(null);
  const revealFocusField=focusKey?()=>focusRef.current?.scrollIntoView?.({block:'center'}):undefined;
  const field=(key:string,label:string)=> <label key={key}>{label}{key==="notes"||key==="reason"||key==="businessNotes"?<Textarea disabled={mutation.isPending} rows={3} required={key==="reason"} minLength={key==="reason"?(target.kind==="archive"||target.kind==="delete_account"?3:1):undefined} value={draft[key]||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}/>:key==="ciudad"?<CityInput disabled={mutation.isPending} cities={cities} value={draft.ciudad||""} onValueChange={value=>setDraft(d=>({...d,ciudad:value}))}/>:<Input ref={key===focusKey?focusRef:undefined} autoFocus={key===focusKey||undefined} disabled={mutation.isPending} type={key==="email"?"email":key==="telefono"||key==="phone"?"tel":"text"} required={["nombre","name"].includes(key)} value={draft[key]||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}/>}</label>;
  const offList=(key:string,offListed:boolean)=>offListed?<small id={offListId+key} className={styles.fullField}>{OFF_LIST_HELP}</small>:null;
  // While the catalog loads, a stored value stays selected as itself and is not flagged (`ready` is false until its options are known).
  // Smoke N3: a legacy free-text role that clearly means a catalog role («Dueña») shows and saves as that role.
  const legacyPosition=matchContactPosition({value:draft.position,positions:settings.data?.contactPositions??[]});
  const shown=(key:string)=>key==='position'&&legacyPosition?legacyPosition:draft[key];
  const select=(key:string,label:string,options:{value:string;label:string}[],ready=!!settings.data)=>{const missing=!!shown(key)&&!options.some(o=>o.value===shown(key)),offListed=missing&&ready;return <React.Fragment key={key}><label>{label}<NativeSelect disabled={mutation.isPending} aria-describedby={offListed?offListId+key:undefined} value={shown(key)||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}><option value="" >Sin asignar</option>{missing&&<option value={draft[key]}>{key==="assignedUserEmail"&&settings.data?.users.find(u=>u.email===draft[key]&&u.deactivatedAt)?`${settings.data.users.find(u=>u.email===draft[key])?.displayName||draft[key]} (inactivo)`:offListed?offListLabel(draft[key]):draft[key]}</option>}{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect></label>{offList(key,offListed)}</React.Fragment>;};
  const verticalMissing=!!draft.tipo&&!(settings.data?.types??[]).includes(draft.tipo),verticalOffList=verticalMissing&&!!settings.data;
  const submit=async(event:React.FormEvent)=>{
    event.preventDefault();if(submitting.current||phoneReviewReason)return;submitting.current=true;setError("");
    const accountId=String(detail?.account.id??"");
    const textFields=(fields:string[][])=>Object.fromEntries(fields.map(([k])=>[k,draft[k]||null]));
    try{
      if(target.kind==="account"&&contactOnly)await mutation.mutateAsync({action:"account_save",id:String(target.item!.id),nombre:target.item!.nombre,...textFields([['telefono'],['email'],['whatsapp']]),...(confirmDuplicate?{confirmDuplicate:true}:{})});
      else if(target.kind==="account"){
        // B-3: only rows the user typed are checked (a stored legacy link never blocks other fields), and the links go only when they changed.
        const badLink=editedOtherLinks({links,original:originalLinks}).find(link=>!isWebLink(link));
        if(badLink){setError(`Revisá «${badLink}» en Otros links: tiene que ser una dirección web completa (https://…).`);return;}
        const linksChanged=joinOtherLinks(links)!==joinOtherLinks(originalLinks);
        await mutation.mutateAsync({action:"account_save",...textFields([...accountFields,...contactDataFields,...linkFields]),...(linksChanged?{verificationUrls:joinOtherLinks(links)}:{}),ciudad:cityToSave({name:draft.ciudad||"",cities}).city,classifications:classifications.filter(item=>item.tipo.trim()),nombre:draft.nombre,id:target.item?String(target.item.id):undefined,...(admin?{assignedUserEmail:draft.assignedUserEmail||null}:{}),...(confirmDuplicate&&target.item?{confirmDuplicate:true}:{})});
      }
      if(target.kind==="contact")await mutation.mutateAsync({action:"contact_save",...textFields(contactFields),...(legacyPosition?{position:legacyPosition}:{}),accountId,id:target.item?String(target.item.id):undefined,name:draft.name,isPrimary:primary,...(personKey&&personAcknowledged===personKey?{personPhoneDncAcknowledged:true}:{})});
      if(target.kind==="delete_account")await mutation.mutateAsync({action:"account_trash",accountIds:[accountId],deleted:true,reason:draft.reason||""});
      if(target.kind==="archive")await mutation.mutateAsync({action:"account_archive",accountId,archived:!detail?.account.archivedAt,reason:draft.reason||""});
      if(target.kind==="delete_contact")await mutation.mutateAsync({action:"contact_delete",accountId,id:String(target.item.id)});
    }catch(e){setError(crmError(e));if(e instanceof CrmApiError&&e.code==='DUPLICATE_BLOCKED'){const body=e.body as DuplicateBlockedError|undefined;setDuplicateWarning({draftKey,candidates:body?.candidates??[],confirmable:!!body?.confirmable});}}finally{submitting.current=false;}
  };
  return <Dialog open onOpenChange={open=>{if(!open&&!mutation.isPending)guard.requestClose()}}><DialogContent side={target.kind==='account'||target.kind==='contact'} className={styles.editor} onOpenAutoFocus={revealFocusField}>
    <DialogTitle>{target.kind==="archive"&&detail?.account.archivedAt?"Desarchivar negocio":contactOnly&&target.kind==="account"?"Corregir datos de contacto":titles[target.kind]}</DialogTitle><DialogDescription>{target.kind==="delete_account"?"Mandar a la Papelera es para un registro inválido o cargado por error. El negocio dejará de aparecer en las listas habituales; se cancelan sus tareas pendientes y se conservan sus personas e historial. Solo un administrador puede restaurarlo desde Papelera, y al restaurarlo sus tareas vuelven a quedar pendientes. Si el negocio es válido y solo dejaste de trabajarlo, usá Archivar.":target.kind==="archive"?detail?.account.archivedAt?"El negocio volverá a aparecer en la lista, con su información, sus tareas pendientes y su historial; las tareas que se cancelaron al archivarlo no vuelven. Solo un administrador puede desarchivarlo.":"Archivar es para un negocio válido que no vas a trabajar por ahora. Lo oculta de la lista activa y cancela sus tareas automáticas de contacto pendientes; conserva sus personas, sus otras tareas y su historial. No lo envía a Papelera; solo un administrador puede recuperarlo desde Negocios archivados.":target.kind==="delete_contact"?"Conservaremos el historial. Deja de ser la persona principal si lo era.":contactOnly&&target.kind==="account"?"Podés corregir teléfono, email y WhatsApp del negocio. Queda registrado en el historial.":target.kind==="account"?"Los cambios quedan registrados en la historia del negocio.":"Cada persona tiene sus propios datos. Los teléfonos y emails genéricos del negocio se editan por separado."}</DialogDescription>
    <form onSubmit={submit} className={styles.form} aria-busy={mutation.isPending}>
      {contactOnly&&target.kind==="account"?<fieldset className={styles.formSection}><legend>Datos de contacto</legend>{field('telefono','Teléfono')}{field('email','Email')}{field('whatsapp','WhatsApp')}</fieldset>:target.kind==="account"?<><fieldset className={styles.formSection}><legend>Negocio</legend>{accountFields.map(([key,label])=>field(key,label))}<label>Rubro<BusinessClassificationsField value={classifications} settings={settings.data} disabled={mutation.isPending} onChange={setClassifications}/></label></fieldset><fieldset className={styles.formSection}><legend>Datos de contacto</legend>{contactDataFields.map(([key,label])=>field(key,label))}</fieldset><fieldset className={styles.formSection}><legend>Links</legend>{linkFields.map(([key,label])=>field(key,label))}<div className={`${styles.fullField} ${styles.linkGroup}`} role="group" aria-label="Otros links"><span>Otros links</span>{links.map((link,index)=><div key={index} className={styles.linkRow}><Input disabled={mutation.isPending} type="url" aria-label={`Otro link ${index+1}`} placeholder="https://…" value={link} onChange={e=>setLinks(list=>list.map((item,i)=>i===index?e.target.value:item))}/><Button variant="ghost" size="sm" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>setLinks(list=>list.filter((_,i)=>i!==index))}>Quitar</Button></div>)}<Button variant="outline" size="sm" disabled={mutation.isPending||links.length>=20} disabledReason={mutation.isPending?"La operación está en curso. Esperá a que termine para continuar.":"Podés cargar hasta 20 links."} onClick={()=>setLinks(list=>[...list,''])}>Agregar link</Button></div></fieldset></>:target.kind==="contact"?contactFields.map(([key,label])=>key==="position"||key==="preferredChannel"?select(key,label,(key==="position"?settings.data?.contactPositions:settings.data?.contactChannels)?.map(value=>({value,label:value}))??[]):field(key,label)):null}
      {target.kind==="contact"&&!contactOnly&&<label className={styles.checkbox}><Checkbox disabled={mutation.isPending}  checked={primary} onChange={e=>setPrimary(e.target.checked)}/>Principal del negocio{replacesPrimary?" (reemplaza al anterior)":""}</label>}
      {target.kind==="contact"&&<PersonPhoneDncWarning matches={personPhoneDnc} acknowledged={!!personKey&&personAcknowledged===personKey} onAcknowledge={v=>setPersonAcknowledged(v?personKey:"")} disabled={mutation.isPending}/>}
      {target.kind==="contact"&&<p className={styles.muted}>Cargo indica el rol de esta persona. Canal preferido registra su preferencia; no envía mensajes automáticamente. Marcar Principal reemplaza la referencia general anterior.</p>}
      {contactOnly&&<p className={styles.muted}>Queda registrado en el historial.</p>}
      {target.kind==="account"&&!contactOnly&&!admin&&<p className={styles.muted}>Solo un administrador puede cambiar el responsable.</p>}
      {linkedResponsibleNotice&&<p role="note">También cambia el responsable de: {linkedResponsibleNotice}.</p>}
      {admin&&target.kind==="account"&&select("assignedUserEmail","Responsable",(settings.data?.users??[]).filter(isOperationalUser).map(u=>({value:u.email,label:u.displayName})))}
      {target.kind==="delete_account"&&field("reason","Motivo para mandar a la Papelera (al menos 3 caracteres)")}{target.kind==="archive"&&<>{field("reason",detail?.account.archivedAt?"Motivo para desarchivar (al menos 3 caracteres)":"Motivo para archivar (al menos 3 caracteres)")}<p>{detail?.account.archivedAt?"El negocio volverá a la lista activa.":"Se conserva el negocio; se cancelan sus tareas automáticas de contacto pendientes. No se envía a Papelera."}</p></>}
      {target.kind==="delete_contact"&&<p>{target.item.name}</p>}
      {(error||mutation.error)&&<p role="alert" className={styles.error}>{error||crmError(mutation.error)}</p>}
      {target.kind==="account"&&currentDuplicate&&<EditDuplicateWarning candidates={currentDuplicate.candidates} admin={admin}/>}
      <div className={styles.actions}><Button variant="ghost" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={guard.requestClose}>Cancelar</Button><Button type="submit" variant={target.kind==="delete_account"?"destructive":"primary"} disabled={mutation.isPending||!!phoneReviewReason} disabledReason={mutation.isPending?"La operación está en curso. Esperá a que termine para continuar.":phoneReviewReason}>{target.kind==="delete_account"?(mutation.isPending?"Mandando a la Papelera…":"Mandar a la Papelera"):mutation.isPending?target.kind==="contact"?"Guardando contacto…":target.kind==="delete_contact"?"Quitando persona…":target.kind==="archive"?detail?.account.archivedAt?"Desarchivando negocio…":"Archivando negocio…":"Guardando negocio…":target.kind==="archive"?detail?.account.archivedAt?"Desarchivar negocio":"Archivar negocio":target.kind==="delete_contact"?"Confirmar y quitar":target.kind==="account"?confirmDuplicate?"Guardar igual":"Guardar cambios":"Guardar"}</Button></div>
    </form>
  </DialogContent>{guard.confirmation}</Dialog>;
}
