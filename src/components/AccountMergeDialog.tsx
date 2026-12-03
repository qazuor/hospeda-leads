import { Table } from '@mantine/core';
import { Disclosure, DisclosureSummary } from './Disclosure';
import { NativeSelect } from './NativeSelect';
import { Checkbox } from './Checkbox';
import React,{useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useNavigate} from 'react-router-dom';
import {qualityRequest,type MergePreview} from '../endpoints/dataQuality.schema';
import {businessFields,dataFieldLabels} from '../helpers/dataNormalization';
import {defaultMergeSelections,mergeDifferenceText} from '../helpers/mergeSelections';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './Dialog';
import {Button} from './Button';
import {Textarea} from './Textarea';
import {crmSuccess} from '../helpers/crmFeedback';
import styles from './DataQuality.module.css';
const relationLabels:Record<string,string>={crm_messages:'Mensajes e intentos',crm_auto_registrations:'Registros automáticos de WhatsApp',crm_contact_restrictions:'Restricciones de contacto',crm_communication_responses:'Respuestas recibidas',crm_communication_response_corrections:'Correcciones de respuestas',crm_communication_interaction_corrections:'Correcciones de contactos',crm_communication_journal:'Historial de comunicación',crm_documents:'Documentos',crm_sales_material_shares:'Envíos de material de venta',crm_document_links:'Vínculos de recursos',crmDocumentVersions:'Versiones de documentos',crmContacts:'Personas de contacto',crmTasks:'Tareas',crmActivities:'Actividades',crmDataEvidence:'Evidencias de datos',crmCommercialJournal:'Historial de negocios',crmWorkJournal:'Cambios registrados de tareas',emailOutbox:'Emails históricos'};
export function AccountMergeDialog({sourceId,destinationId,onClose}:{sourceId:string;destinationId:string;onClose:()=>void}){
 const qc=useQueryClient(),navigate=useNavigate();const [pair,setPair]=useState({sourceId,destinationId});
 const q=useQuery({queryKey:['merge-preview',pair.sourceId,pair.destinationId],queryFn:()=>qualityRequest<MergePreview>({action:'merge_preview',...pair}),refetchOnWindowFocus:false,staleTime:Infinity,retry:false});
 const [selections,setSelections]=useState<Record<string,'source'|'destination'>>(Object.fromEntries(businessFields.map(f=>[f,'destination']))),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[showAllFields,setShowAllFields]=useState(false);
 // Smoke N10: once the preview loads (also after «Invertir destino»), prefer the non-empty value of each field.
 useEffect(()=>{if(q.data)setSelections(defaultMergeSelections({fields:businessFields,source:q.data.source as unknown as Record<string,unknown>,destination:q.data.destination as unknown as Record<string,unknown>}));},[q.data]);
 async function merge(){if(!q.data)return;setBusy(true);setError('');try{const r=await qualityRequest<{id:string}>({action:'merge_confirm',...pair,token:q.data.token,selections,reason,confirm:true});onClose();crmSuccess(`Negocios fusionados: H${pair.sourceId} quedó dentro de H${r.id}`);navigate('/accounts/'+r.id);void qc.invalidateQueries({predicate:q=>q.queryKey[0]!=='merge-preview'});}catch(e){setError((e as Error).message);setConfirm(false);}finally{setBusy(false);}}
 return <Dialog open onOpenChange={o=>{if(!o&&!busy)onClose();}}><DialogContent className={styles.dialog}><DialogHeader><DialogTitle>Fusionar negocios</DialogTitle><DialogDescription>Acción definitiva, sin deshacer. Conserva todas las personas, notas, documentos y seguimiento; no deduplica personas.</DialogDescription></DialogHeader><div className={styles.content}>
 {q.isPending?<p>Cargando preview…</p>:q.error?<p role="alert">{q.error.message}</p>:q.data&&<><p>Origen: #{q.data.source.id} {q.data.source.nombre} → Destino: #{q.data.destination.id} {q.data.destination.nombre}</p><Button variant="outline" disabled={busy} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>{setPair({sourceId:pair.destinationId,destinationId:pair.sourceId});setConfirm(false);setShowAllFields(false);setSelections(Object.fromEntries(businessFields.map(f=>[f,'destination'])));}}>Invertir destino</Button>
 {q.data.sellerGroup&&<p role="note">Grupo resultante: {q.data.sellerGroup.members.map(m=>`H${m.id} · ${m.nombre}`).join(' + ')}{q.data.sellerGroup.destinationTakesSourcePlace?' (el destino ocupa el lugar del origen)':''}.</p>}
 {(()=>{const different=businessFields.filter(field=>q.data!.source[field]!==q.data!.destination[field]);const visible=showAllFields?businessFields:different;return <><p>{mergeDifferenceText({count:different.length})}</p>{different.length>0&&<Button variant="ghost" size="sm" onClick={()=>setShowAllFields(value=>!value)}>{showAllFields?'Mostrar solo campos distintos':`Ver todos los campos (${businessFields.length})`}</Button>}<div className={styles.scroll}><Table className={styles.table}><thead><tr><th>Campo</th><th>Origen</th><th>Destino</th><th>Conservar</th></tr></thead><tbody>{visible.map(f=><tr key={f}><th>{dataFieldLabels[f]}</th><td>{q.data!.source[f]||'Vacío'}</td><td>{q.data!.destination[f]||'Vacío'}</td><td><NativeSelect aria-label={'Conservar '+dataFieldLabels[f]} className={styles.select} value={selections[f]} onChange={e=>{setSelections(s=>({...s,[f]:e.target.value as 'source'|'destination'}));setConfirm(false);}}><option value="destination">Destino</option><option value="source">Origen</option></NativeSelect></td></tr>)}</tbody></Table></div></>})()}
 <Disclosure><DisclosureSummary>Relaciones conservadas (ambos negocios)</DisclosureSummary>{Object.entries(q.data.counts).map(([k,v])=><p key={k}>{relationLabels[k]||k}: {v}</p>)}</Disclosure><p className={styles.muted}>No contactar: {q.data.policy.doNotContact?'Sí':'No'}. El responsable se mantiene. Principal del destino prevalece; el del origen se conserva como persona. Los enlaces al origen abren el destino.</p>
 <label className={styles.field}>Motivo (mínimo 3 caracteres)<Textarea required minLength={3} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <label><Checkbox  checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> Verifiqué que son el mismo negocio y revisé los valores finales.</label>
 {error&&<p role="alert" className={styles.error}>{error}</p>}{error&&<Button variant="outline" onClick={()=>{void q.refetch();setConfirm(false);}}>Actualizar preview</Button>}
 <Button disabled={!confirm||reason.trim().length<3||busy} disabledReason={(busy) ? "La operación está en curso. Esperá a que termine para continuar." : "Completá el motivo obligatorio (mínimo 3 caracteres)."} onClick={()=>void merge()}>{busy?'Fusionando…':'Fusionar definitivamente'}</Button></>}
 </div></DialogContent></Dialog>;
}
