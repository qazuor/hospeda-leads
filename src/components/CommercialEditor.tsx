import { Disclosure, DisclosureSummary } from './Disclosure';
import { Textarea } from './Textarea';
import { Input } from './Input';
import {CrmDateInput} from './ui/CrmDateInput';
import { NativeSelect } from './NativeSelect';
import { Checkbox } from './Checkbox';
import {PersonPhoneDncWarning} from './PersonPhoneDncWarning';
import {findSimilarBusinesses,type DuplicateCandidate as LegacyDuplicateCandidate} from '../endpoints/business_duplicate_check.schema';
import {isDncPhoneMatch} from '../helpers/businessDuplicateMatch';
import {useDebounce} from '../helpers/useDebounce';
import {useUnsavedChanges} from "./UnsavedChanges";
import React, { useId, useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./Dialog";
import { Button } from "./Button";
import { getSettings } from "../endpoints/settings_GET.schema";
import { saveCommercial, type Account, type Contact, type CommercialDetail } from "../endpoints/commercial.schema";
import { useAuth } from "../helpers/useAuth";
import {crmSuccess} from '../helpers/crmFeedback';
import styles from "./Commercial.module.css";
import {CityInput} from './CityInput';
import {catalogCityNotice,cityToSave} from '../helpers/catalogCity';
import {canModifyBusiness} from '../helpers/businessPermissions';
import {sellerGroupNotice} from '../helpers/sellerGroupNotice';
import {BusinessClassificationsField,type BusinessClassification} from './BusinessClassificationsField';

/** What the editor edits. A new business is created in «Agregar negocio» (`/accounts/new`), never here. */
export type EditorTarget={kind:"account";item:Account}|{kind:"contact";item?:Contact}|{kind:"archive"}|{kind:"delete_account"}|{kind:"delete_contact";item:Contact};
const accountFields=[['nombre','Negocio'],['ciudad','Ciudad'],['telefono','Teléfono genérico'],['email','Email genérico'],['sitioWeb','Sitio web'],['urlGmap','Google Maps'],['perfilInstagram','Instagram'],['perfilFacebook','Facebook'],['perfilAirbnb','Airbnb'],['perfilBooking','Booking'],['perfilTurismoEntreRios','Turismo Entre Ríos']];
const researchFields=[['provincia','Provincia'],['direccion','Dirección'],['whatsapp','WhatsApp comercial'],['discoverySource','Fuente de descubrimiento'],['verificationUrls','URLs de verificación'],['verifiedOn','Fecha de verificación'],['businessNotes','Notas del negocio']];
const contactFields=[['name','Nombre de la persona'],['position','Cargo'],['phone','Teléfono'],['email','Email'],['preferredChannel','Canal preferido'],['notes','Notas']];
/** Spec 104 (25): a stored value that is not in the current catalog is shown only while the record has it, named for what it is. */
export const OFF_LIST_HELP='Este valor no está en la lista actual. Elegí uno de la lista para corregirlo.';
const offListLabel=(value:string)=>value+' · no está en la lista';
const titles={account:"Datos del negocio",contact:"Persona de contacto",archive:"Archivar negocio",delete_account:"Enviar a Papelera",delete_contact:"Quitar persona"};
type EditorProps={target:EditorTarget;detail?:CommercialDetail;onClose:()=>void;onSaved?:(id:string)=>void};
/** Business data, person, archive and trash dialogs of the business record (spec 111 §Ficha, pestaña Datos). */
export function CommercialEditor(props:EditorProps){
  return <CommercialEditorForm {...props}/>;
}
function CommercialEditorForm({target,detail,onClose,onSaved}:EditorProps){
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
    if(target.kind==='account'&&target.item?.referredToLeandro)initial.assignedUserEmail=target.item.referredOriginalOwnerEmail||'';
    return initial;
  });
  const [primary,setPrimary]=useState(target.kind==="contact"?(target.item?.isPrimary??(!contactOnly&&!detail?.contacts.some(c=>c.isPrimary&&!c.deletedAt))):false);
  const [classifications,setClassifications]=useState<BusinessClassification[]>(()=>target.kind==='account'?(target.item?.classifications??(target.item?.tipo?[{tipo:target.item.tipo,subtipo:target.item.subtipo??null}]:[{tipo:'',subtipo:null}])):[]);
  const replacesPrimary=target.kind==="contact"&&!!detail?.contacts.some(c=>c.isPrimary&&!c.deletedAt&&String(c.id)!==String(target.item?.id??""));
  const [error,setError]=useState("");
  const effectiveSeller=target.kind==='account'&&target.item?.referredToLeandro?target.item.referredOriginalOwnerEmail:target.kind==='account'?target.item?.assignedUserEmail:null;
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
  const [baseline]=useState(()=>JSON.stringify({draft,primary,classifications:(target.kind==='account'?(target.item?.classifications??(target.item?.tipo?[{tipo:target.item.tipo,subtipo:target.item.subtipo??null}]:[{tipo:'',subtipo:null}])):[]).filter(item=>item.tipo.trim())}));
  const mutation=useMutation({mutationFn:saveCommercial,onSuccess:async (result,input)=>{
    await qc.cancelQueries({queryKey:["leads"]});
    await Promise.all(["commercial","commercial-detail","leads","lead-stats","lead-journal","global-journal","analytics","myStats","trash-businesses","work","crm-search"].map(key=>qc.invalidateQueries({queryKey:[key],refetchType:"all"})));
    if(input.action==='contact_save')crmSuccess('Persona guardada',{label:'Ver persona',href:'/accounts/'+input.accountId+'?section=contacts&contactId='+result.id});
    else if(input.action==='account_save')crmSuccess('Negocio guardado',{label:'Ver negocio',href:'/accounts/'+result.id},input.ciudad&&input.ciudad!==(draft.ciudad||'').trim()?catalogCityNotice(input.ciudad):undefined);
    onSaved?.(result.id);onClose();
  }});
  const guard=useUnsavedChanges(JSON.stringify({draft,primary,classifications:classifications.filter(item=>item.tipo.trim())})!==baseline,onClose,mutation.isPending);
  const field=(key:string,label:string)=> <label key={key}>{label}{key==="notes"||key==="reason"||key==="businessNotes"||key==="verificationUrls"?<Textarea disabled={mutation.isPending} rows={3} required={key==="reason"} minLength={key==="reason"?(target.kind==="archive"||target.kind==="delete_account"?3:1):undefined} value={draft[key]||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}/>:key==="ciudad"?<CityInput disabled={mutation.isPending} cities={cities} value={draft.ciudad||""} onValueChange={value=>setDraft(d=>({...d,ciudad:value}))}/>:key==="verifiedOn"?<CrmDateInput disabled={mutation.isPending} value={draft[key]||""} onValueChange={value=>setDraft(d=>({...d,[key]:value}))}/>:<Input disabled={mutation.isPending} type={key==="email"?"email":key==="telefono"||key==="phone"?"tel":"text"} required={["nombre","name","opportunityName"].includes(key)} value={draft[key]||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}/>}</label>;
  const offList=(key:string,offListed:boolean)=>offListed?<small id={offListId+key} className={styles.fullField}>{OFF_LIST_HELP}</small>:null;
  // While the catalog loads, a stored value stays selected as itself and is not flagged (`ready` is false until its options are known).
  const select=(key:string,label:string,options:{value:string;label:string}[],ready=!!settings.data)=>{const missing=!!draft[key]&&!options.some(o=>o.value===draft[key]),offListed=missing&&ready;return <React.Fragment key={key}><label>{label}<NativeSelect disabled={mutation.isPending} aria-describedby={offListed?offListId+key:undefined} value={draft[key]||""} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}><option value="" >Sin asignar</option>{missing&&<option value={draft[key]}>{key==="assignedUserEmail"&&settings.data?.users.find(u=>u.email===draft[key]&&u.deactivatedAt)?`${settings.data.users.find(u=>u.email===draft[key])?.displayName||draft[key]} (inactivo)`:offListed?offListLabel(draft[key]):draft[key]}</option>}{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect></label>{offList(key,offListed)}</React.Fragment>;};
  const verticalMissing=!!draft.tipo&&!(settings.data?.types??[]).includes(draft.tipo),verticalOffList=verticalMissing&&!!settings.data;
  const submit=async(event:React.FormEvent)=>{
    event.preventDefault();if(submitting.current||phoneReviewReason)return;submitting.current=true;setError("");
    const accountId=String(detail?.account.id??"");
    const textFields=(fields:string[][])=>Object.fromEntries(fields.map(([k])=>[k,draft[k]||null]));
    try{
      if(target.kind==="account"&&contactOnly)await mutation.mutateAsync({action:"account_save",id:String(target.item!.id),nombre:target.item!.nombre,...textFields([['telefono'],['email'],['whatsapp']])});
      else if(target.kind==="account")await mutation.mutateAsync({action:"account_save",...textFields([...accountFields,...researchFields]),ciudad:cityToSave({name:draft.ciudad||"",cities}).city,classifications:classifications.filter(item=>item.tipo.trim()),nombre:draft.nombre,id:target.item?String(target.item.id):undefined,...(admin?{assignedUserEmail:draft.assignedUserEmail||null}:{})});
      if(target.kind==="contact")await mutation.mutateAsync({action:"contact_save",...textFields(contactFields),accountId,id:target.item?String(target.item.id):undefined,name:draft.name,isPrimary:primary,...(personKey&&personAcknowledged===personKey?{personPhoneDncAcknowledged:true}:{})});
      if(target.kind==="delete_account")await mutation.mutateAsync({action:"account_trash",accountIds:[accountId],deleted:true,reason:draft.reason||""});
      if(target.kind==="archive")await mutation.mutateAsync({action:"account_archive",accountId,archived:!detail?.account.archivedAt,reason:draft.reason||""});
      if(target.kind==="delete_contact")await mutation.mutateAsync({action:"contact_delete",accountId,id:String(target.item.id)});
    }catch(e){setError(e instanceof Error?e.message:"Datos inválidos")}finally{submitting.current=false;}
  };
  return <Dialog open onOpenChange={open=>{if(!open&&!mutation.isPending)guard.requestClose()}}><DialogContent side={target.kind==='account'||target.kind==='contact'} className={styles.editor}>
    <DialogTitle>{target.kind==="archive"&&detail?.account.archivedAt?"Desarchivar negocio":contactOnly&&target.kind==="account"?"Corregir datos de contacto":titles[target.kind]}</DialogTitle><DialogDescription>{target.kind==="delete_account"?"Enviar a Papelera es para un registro inválido o cargado por error. El negocio dejará de aparecer en las listas habituales; sus personas, tareas e historial se conservan. Solo un administrador puede restaurarlo desde Papelera. Si el negocio es válido y solo dejaste de trabajarlo, usá Archivar.":target.kind==="archive"?detail?.account.archivedAt?"El negocio volverá a aparecer en la lista, con su información, tareas e historial. Solo un administrador puede desarchivarlo.":"Archivar es para un negocio válido que no vas a trabajar por ahora. Lo oculta de la lista activa, pero conserva sus personas, tareas e historial. No lo envía a Papelera; solo un administrador puede recuperarlo desde Negocios archivados.":target.kind==="delete_contact"?"Conservaremos el historial. Deja de ser la persona principal si lo era.":contactOnly&&target.kind==="account"?"Podés corregir teléfono, email y WhatsApp del negocio. Queda registrado en el historial.":target.kind==="account"?"Los cambios quedan registrados en la historia del negocio.":"Cada persona tiene sus propios datos. Los teléfonos y emails genéricos del negocio se editan por separado."}</DialogDescription>
    <form onSubmit={submit} className={styles.form} aria-busy={mutation.isPending}>
      {contactOnly&&target.kind==="account"?<fieldset className={styles.formSection}><legend>Datos de contacto</legend>{field('telefono','Teléfono')}{field('email','Email')}{field('whatsapp','WhatsApp')}</fieldset>:target.kind==="account"?<><fieldset className={styles.formSection}><legend>Lo necesario para empezar</legend>{accountFields.slice(0,2).map(([key,label])=>field(key,label))}<label>Verticales<BusinessClassificationsField value={classifications} settings={settings.data} disabled={mutation.isPending} onChange={setClassifications}/></label></fieldset><Disclosure className={styles.optionalFields}><DisclosureSummary>Ubicación y relevamiento (opcional)</DisclosureSummary><div className={styles.formSection}>{researchFields.map(([key,label])=>field(key,label))}<p>WhatsApp solo si el negocio lo publica como tal. Guardá las URLs consultadas y las dudas en las notas.</p></div></Disclosure><Disclosure className={styles.optionalFields}><DisclosureSummary>Teléfono, email y enlaces (opcional)</DisclosureSummary><div className={styles.formSection}>{accountFields.slice(2).map(([key,label])=>field(key,label))}</div></Disclosure></>:target.kind==="contact"?contactFields.map(([key,label])=>key==="position"||key==="preferredChannel"?select(key,label,(key==="position"?settings.data?.contactPositions:settings.data?.contactChannels)?.map(value=>({value,label:value}))??[]):field(key,label)):null}
      {target.kind==="contact"&&!contactOnly&&<label className={styles.checkbox}><Checkbox disabled={mutation.isPending}  checked={primary} onChange={e=>setPrimary(e.target.checked)}/>Principal del negocio{replacesPrimary?" (reemplaza al anterior)":""}</label>}
      {target.kind==="contact"&&<PersonPhoneDncWarning matches={personPhoneDnc} acknowledged={!!personKey&&personAcknowledged===personKey} onAcknowledge={v=>setPersonAcknowledged(v?personKey:"")} disabled={mutation.isPending}/>}
      {target.kind==="contact"&&<p className={styles.muted}>Cargo indica el rol de esta persona. Canal preferido registra su preferencia; no envía mensajes automáticamente. Marcar Principal reemplaza la referencia general anterior.</p>}
      {contactOnly&&<p className={styles.muted}>Queda registrado en el historial.</p>}
      {target.kind==="account"&&!contactOnly&&<p className={styles.muted}>Solo un administrador puede cambiar el responsable.</p>}
      {linkedResponsibleNotice&&<p role="note">También cambia el responsable de: {linkedResponsibleNotice}.</p>}
      {admin&&target.kind==="account"&&select("assignedUserEmail","Responsable",(settings.data?.users??[]).filter(u=>!u.deactivatedAt).map(u=>({value:u.email,label:u.displayName})))}
      {target.kind==="delete_account"&&field("reason","Motivo para enviar a Papelera (al menos 3 caracteres)")}{target.kind==="archive"&&<>{field("reason",detail?.account.archivedAt?"Motivo para desarchivar (al menos 3 caracteres)":"Motivo para archivar (al menos 3 caracteres)")}<p>{detail?.account.archivedAt?"El negocio volverá a la lista activa.":"Se conserva el negocio y sus tareas; no se envía a Papelera."}</p></>}
      {target.kind==="delete_contact"&&<p>{target.item.name}</p>}
      {(error||mutation.error)&&<p role="alert" className={styles.error}>{error||mutation.error?.message}</p>}
      <div className={styles.actions}><Button variant="ghost" disabled={mutation.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={guard.requestClose}>Cancelar</Button><Button type="submit" variant={target.kind==="delete_account"?"destructive":"primary"} disabled={mutation.isPending||!!phoneReviewReason} disabledReason={mutation.isPending?"La operación está en curso. Esperá a que termine para continuar.":phoneReviewReason}>{target.kind==="delete_account"?(mutation.isPending?"Enviando a Papelera…":"Enviar a Papelera"):mutation.isPending?target.kind==="contact"?"Guardando contacto…":target.kind==="delete_contact"?"Quitando persona…":target.kind==="archive"?detail?.account.archivedAt?"Recuperando negocio…":"Archivando negocio…":"Guardando negocio…":target.kind==="archive"?detail?.account.archivedAt?"Desarchivar negocio":"Archivar negocio":target.kind==="delete_contact"?"Confirmar y quitar":target.kind==="account"?"Guardar cambios":"Guardar"}</Button></div>
    </form>
  </DialogContent>{guard.confirmation}</Dialog>;
}
