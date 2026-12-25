import {HelpLink} from "../components/HelpLink";
import {actorLabel} from '../helpers/crmLabels';
import {auditChanges} from '../helpers/auditChanges';
import {CrmDateInput} from '../components/ui/CrmDateInput';
import {QueryLoadingNotice} from '../components/QueryLoadingNotice';
import {QueryErrorNotice} from '../components/QueryErrorNotice';
import { Table } from '@mantine/core';
import { NativeSelect } from '../components/NativeSelect';
import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { SearchSelect } from "../components/SearchSelect";
import { Skeleton } from "../components/Skeleton";
import { getLeadJournal } from "../endpoints/lead_journal_GET.schema";
import { formatDate, journalValue, toDateInput } from "../helpers/crmDates";
import { useDebounce } from "../helpers/useDebounce";
import { INBOUND_HISTORY_LABELS } from "../helpers/inboundUnmatchedShared";
import styles from "./history.module.css";

const actionLabel:Record<string,string>={
  created:"Creado",updated:"Editado",inline_updated:"Cambio rápido",bulk_updated:"Edición masiva",
  note_added:"Nota agregada",bulk_assigned:"Asignación inicial",business_assignment_rebalanced:"Responsable actualizado por redistribución",account_seller_group_linked:"Negocios vinculados",account_seller_group_unlinked:"Negocios desvinculados",email_sent:"Email enviado",contact_logged:"Contacto registrado",
  soft_deleted:"Enviado a papelera",restored:"Restaurado",hard_deleted:"Eliminado definitivamente",deleted:"Eliminado",account_created:"Negocio creado",account_updated:"Negocio editado",account_deleted:"Negocio enviado a Papelera",account_restored:"Negocio restaurado",account_archived:"Negocio archivado",account_unarchived:"Negocio recuperado",contact_created:"Persona agregada",contact_updated:"Persona editada",contact_deleted:"Persona quitada",converted_to_client:"Conversión a cliente",business_state_changed:"Estado o indicador del negocio actualizado",business_status_changed:"Estado del negocio actualizado",client_marked:"Marcado como Cliente",client_unmarked:"Marca Cliente quitada",contact_policy:"No contactar actualizado",leandro_referral_changed:"Derivación al admin actualizada",hospeda_link_decided:"Vínculo con Hospeda decidido",account_merged:"Negocios fusionados",import_updated:"Actualizado desde lote",work_insert:"Tarea o actividad creada",work_update:"Tarea o actividad editada",work_delete:"Tarea o actividad eliminada",resource_insert:"Recurso creado",resource_update:"Recurso editado",resource_delete:"Recurso eliminado",business_metadata_recovered:"Datos históricos recuperados",configuration_updated:"Configuración editada",
  ...INBOUND_HISTORY_LABELS,
  // Spec 111 smoke N8: every journal action has a Spanish label (no raw keys in rows or the filter).
  account_classifications_changed:"Rubro o verticales actualizados",business_verified:"Negocio verificado",business_unverified:"Verificación quitada",
  draft_prepared:"Borrador de mensaje preparado",draft_cancelled:"Borrador descartado",draft_retry_without_attachments:"Borrador sin adjuntos",
  whatsapp_opened_unconfirmed:"WhatsApp abierto (envío sin confirmar)",instagram_opened_unconfirmed:"Instagram abierto (envío sin confirmar)",
  email_submission_started:"Envío de email iniciado",email_result_uncertain:"Resultado de email incierto",email_uncertain_resolved:"Email incierto resuelto",
  brevo_accepted:"Email aceptado por el proveedor",brevo_rejected:"Email rechazado por el proveedor",smtp_accepted:"Respuesta de email enviada",
  email_reply_under_restriction:"Respuesta con restricción de contacto",inbound_reply:"Respuesta por email",inbound_received:"Mensaje recibido",
  inbound_registered:"Mensaje registrado",inbound_dismissed:"Mensaje descartado",inbound_matched:"Mensaje asociado a un negocio",
  response_registered:"Respuesta registrada",contact_completed:"Contacto completado",contact_linked:"Mensaje vinculado a un contacto",contact_resolved:"Contacto resuelto",
  interaction_voided:"Contacto anulado",auto_registration_voided:"Registro automático anulado",audio_transcribed:"Audio transcripto",do_not_contact_activated:"Marcado No contactar",
  technical_restriction_added:"Restricción técnica de contacto",technical_restriction_lifted:"Restricción técnica levantada",
  material_file_attached:"Material adjuntado",material_link_revoked:"Link de material revocado",material_links_revoked:"Links de material revocados",
  material_retry_without_attachments:"Material reenviado sin adjuntos",template_materials_resolved:"Material del modelo resuelto",message_media_material:"Material de un mensaje"
};
/** Label of a journal action; an unknown or retired key never shows raw (smoke N8). */
export const historyActionLabel=(action:string):string=>actionLabel[action]??(action.startsWith('brevo_event_')?'Evento del proveedor de email':'Otro movimiento');
const fieldLabel:Record<string,string>={
  nombre:"Nombre",contactName:"Persona de contacto",tipo:"Vertical",subtipo:"Subtipo",commercialProfile:"Perfil comercial",ciudad:"Ciudad",
  estado:"Estado",suscripcion:"Suscripción",email:"Email",telefono:"Teléfono",sitioWeb:"Sitio web",urlGmap:"Google Maps",
  perfilInstagram:"Instagram",perfilFacebook:"Facebook",perfilAirbnb:"Airbnb",perfilBooking:"Booking",perfilTurismoEntreRios:"Turismo Entre Ríos",perfilMercadoLibre:"Mercado Libre",
  origen:"Origen",quienCargo:"Quién cargó",asignadoA:"Responsable",assignedUserEmail:"Responsable",fechaCreacion:"Fecha creación",
  fechaUltimoContacto:"Último contacto",medioContactoPreferido:"Medio preferido",resultadoUltimoContacto:"Resultado último contacto",
  prioridad:"Prioridad",fechaProximaAccion:"Próxima acción",fuenteReferencia:"Fuente de referencia",
  clientePotencialRecurrente:"Potencial recurrente",archivoAdjunto:"Archivo adjunto",note:"Nota"
};
const dateAgo=(days:number)=>{const d=new Date();d.setDate(d.getDate()-days);return toDateInput(d)};

export default function HistoryPage(){
  const [q,setQ]=useState("");
  const [action,setAction]=useState("_all"),[actor,setActor]=useState("_all"),[city,setCity]=useState("_all"),[type,setType]=useState("_all");
  const [leadLabel,setLeadLabel]=useState("");
  const [datePreset,setDatePreset]=useState("all");
  const [from,setFrom]=useState(""),[to,setTo]=useState("");
  const [page,setPage]=useState(1);
  const debounced=useDebounce(q,300);
  const effectiveFrom=datePreset==="today"?toDateInput(new Date()):datePreset==="7"?dateAgo(6):datePreset==="30"?dateAgo(29):datePreset==="custom"?from:"";
  const effectiveTo=datePreset==="today"||datePreset==="7"||datePreset==="30"?toDateInput(new Date()):datePreset==="custom"?to:"";

  const journal=useQuery({
    queryKey:["global-journal",debounced,action,actor,city,type,leadLabel,effectiveFrom,effectiveTo,page],
    queryFn:()=>getLeadJournal({q:debounced||undefined,action:action==="_all"?undefined:action,actor:actor==="_all"?undefined:actor,city:city==="_all"?undefined:city,type:type==="_all"?undefined:type,from:effectiveFrom||undefined,to:effectiveTo||undefined,page,pageSize:50}),
    placeholderData:previous=>previous
  });
  const data=journal.data;
  const leadOptions=useMemo(()=>data?.filters.accounts?.map(x=>x.name+" (#"+x.id+")")??[],[data?.filters.accounts]);
  const selectedLeadId=useMemo(()=>data?.filters.accounts?.find(x=>x.name+" (#"+x.id+")"===leadLabel)?.id,[data?.filters.accounts,leadLabel]);
  const filteredJournal=useQuery({
    queryKey:["global-journal-filtered",debounced,action,actor,city,type,selectedLeadId,effectiveFrom,effectiveTo,page],
    queryFn:()=>getLeadJournal({q:debounced||undefined,action:action==="_all"?undefined:action,actor:actor==="_all"?undefined:actor,city:city==="_all"?undefined:city,type:type==="_all"?undefined:type,accountId:selectedLeadId||undefined,from:effectiveFrom||undefined,to:effectiveTo||undefined,page,pageSize:50}),
    enabled:!!data&&!!selectedLeadId,placeholderData:previous=>previous
  });
  const shown=selectedLeadId?filteredJournal:journal,shownData=shown.data??data;
  const reset=()=>setPage(1);
  const clear=()=>{setLeadLabel("");setActor("_all");setCity("_all");setType("_all");setAction("_all");setQ("");setDatePreset("all");setFrom("");setTo("");setPage(1)};

  return <><main className={styles.shell}>
    <header className={styles.pageHeader}><div><div className={styles.eyebrow}>CAMBIOS REGISTRADOS</div><h1 aria-label="Historial global" style={{display:"flex",alignItems:"center",gap:5,width:"max-content",maxWidth:"100%"}}>Historial global<HelpLink topic="history"/></h1><p>Acciones sobre negocios, contactos, tareas y documentos, con usuario y fecha.</p></div><History size={30}/></header>
    <section className={styles.toolbar}>
      <div className={styles.search}><Search size={17}/><Input value={q} onChange={e=>{setQ(e.target.value);reset()}} placeholder="Buscar negocio, campo, valor o usuario…"/></div>
      <div className={styles.leadFilter}><SearchSelect value={leadLabel} options={leadOptions} onChange={v=>{setLeadLabel(v);reset()}} placeholder="Filtrar por negocio…"/></div>
      <NativeSelect value={datePreset} onChange={e=>{setDatePreset(e.target.value);reset()}}><option value="all">Todo el historial</option><option value="today">Hoy</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="custom">Rango personalizado</option></NativeSelect>
      {datePreset==="custom"&&<><CrmDateInput  value={from} onValueChange={e=>{setFrom(e);reset()}}/><CrmDateInput  value={to} onValueChange={e=>{setTo(e);reset()}}/></>}
      <NativeSelect value={actor} onChange={e=>{setActor(e.target.value);reset()}}><option value="_all">Todos los usuarios</option>{data?.filters.actors.map(x=><option key={x}>{x}</option>)}</NativeSelect>
      <NativeSelect value={city} onChange={e=>{setCity(e.target.value);reset()}}><option value="_all">Todas las ciudades</option>{data?.filters.cities.map(x=><option key={x}>{x}</option>)}</NativeSelect>
      <NativeSelect value={type} onChange={e=>{setType(e.target.value);reset()}}><option value="_all">Todas las verticales</option>{data?.filters.types.map(x=><option key={x}>{x}</option>)}</NativeSelect>
      <NativeSelect value={action} onChange={e=>{setAction(e.target.value);reset()}}><option value="_all">Todas las acciones</option>{data?.filters.actions.map(x=><option key={x} value={x}>{historyActionLabel(x)}</option>)}</NativeSelect>
      {(leadLabel||actor!=="_all"||city!=="_all"||type!=="_all"||action!=="_all"||q||datePreset!=="all")&&<Button variant="outline" onClick={clear}>Limpiar</Button>}
    </section>
    <section className={styles.card}>
      <div className={styles.meta}><strong>{(shownData?.total??0).toLocaleString("es-AR")} eventos</strong><span>Página {page} de {Math.max(1,Math.ceil((shownData?.total??0)/50))}</span></div>
      {shown.error&&<QueryErrorNotice error={shown.error} onRetry={shown.refetch} busy={shown.isFetching}/> }
      {shown.isLoading?<div className={styles.loading}><QueryLoadingNotice>Cargando historial…</QueryLoadingNotice>{Array.from({length:8}).map((_,i)=><Skeleton key={i} className={styles.skeleton}/>)}</div>:<div className={styles.scroller}><Table><thead><tr><th>Fecha</th><th>Negocio</th><th>Ciudad</th><th>Vertical</th><th>Usuario</th><th>Acción</th><th>Campo</th><th>Cambio</th></tr></thead><tbody>
        {(shownData?.rows??[]).map(row=><tr key={row.id}>
          <td>{formatDate(row.createdAt,true)}</td>
          <td>{row.accountId?<Link className={styles.leadLink} to={row.accountDeleted?"/trash":"/accounts/"+row.accountId}><strong>{row.accountName||row.leadName}</strong><small>{row.accountDeleted?"En Papelera":"H"+row.accountId}</small></Link>:<strong>{row.leadName}</strong>}</td>
          <td>{row.leadCity||"Vacío"}</td><td>{row.leadType||"Vacío"}</td>
          <td><strong>{actorLabel(row.actorName||row.actorEmail)}</strong><small>{row.actorEmail??""}</small></td>
          <td><Badge variant={["deleted","soft_deleted","hard_deleted"].includes(row.action)?"destructive":row.action==="created"||row.action==="restored"?"success":"outline"}>{historyActionLabel(row.action)}</Badge>{row.source&&<small>{{business:"Negocio / persona",work:"Tarea / actividad",resource:"Documento / comunicación",configuration:"Configuración"}[row.source]||row.source}</small>}</td>
          <td>{row.fieldName?fieldLabel[row.fieldName]??row.fieldName:"—"}</td>
          <td className={styles.change}>{row.fieldName?<><span>{journalValue(row.fieldName,row.oldValue)}</span><b>→</b><strong>{journalValue(row.fieldName,row.newValue)}</strong></>:auditChanges(row.metadata).length?<details><summary>Ver cambios</summary>{auditChanges(row.metadata).map((line,i)=><p key={i}>{line}</p>)}</details>:"—"}</td>
        </tr>)}
      </tbody></Table></div>}
      <div className={styles.pagination}><Button variant="outline" disabled={page<=1} disabledReason={"Ya estás en la primera página."} onClick={()=>setPage(p=>Math.max(1,p-1))}>Anterior</Button><span>{page} / {Math.max(1,Math.ceil((shownData?.total??0)/50))}</span><Button variant="outline" disabled={page>=Math.ceil((shownData?.total??0)/50)} disabledReason={"Ya estás en la última página."} onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div>
    </section>
  </main></>;
}
