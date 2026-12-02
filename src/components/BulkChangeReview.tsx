import { Checkbox } from './Checkbox';
import React,{useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {postLeadsBulk,type InputType} from '../endpoints/leads_bulk_POST.schema';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from './Dialog';
import {Button} from './Button';
import styles from './Commercial.module.css';
export function BulkChangeReview({input,onClose,onConfirm,pending,error}:{input:InputType;onClose:()=>void;onConfirm:(fingerprint:string)=>void;pending:boolean;error?:string}){
 const [confirmed,setConfirmed]=useState(false);
 const q=useQuery({queryKey:['bulk-preview',input],queryFn:()=>postLeadsBulk({...input,preview:true}),staleTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false});
 const p=q.data?.preview;
 return <Dialog open onOpenChange={v=>!v&&!pending&&onClose()}><DialogContent className={styles.editor}><DialogTitle>Revisar cambios antes de aplicar</DialogTitle><DialogDescription>Revisá todo lo que se va a cambiar. Cerrar esta ventana no modifica datos.</DialogDescription>
 <p>Cambio solicitado: {Object.entries(input.changes).map(([k,v])=>({assignedUserEmail:'Responsable',tipo:'Vertical',ciudad:'Localidad'}[k]??k)+': '+(v??'Sin valor')).join(' · ')}</p>
 {q.isPending&&<p role="status">Buscando todos los registros afectados…</p>}{q.error&&<p role="alert">{q.error.message}</p>}
 {p&&<><p><strong>{p.businesses.length} {p.businesses.length===1?'negocio afectado':'negocios afectados'}</strong>.</p>
 <div style={{maxHeight:'40dvh',overflow:'auto'}} aria-label="Registros afectados">{p.businesses.map(a=><article key={a.id}><strong>{a.nombre}{a.linked?' · vinculado a H'+a.linkedTo:''}</strong><p>H{a.id} · {a.ciudad||'Sin localidad'} · {a.assignedUserEmail||'Sin responsable'}</p></article>)}</div>
 <label className={styles.checkbox}><Checkbox  disabled={pending||q.isFetching} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Revisé los registros y quiero aplicar este cambio</label>
 {error&&<p role="alert">{error}</p>}
 <div className={styles.actions}><Button disabled={!confirmed||pending||q.isFetching||!p.businesses.length} disabledReason={(q.isFetching||pending) ? "La operación está en curso. Esperá a que termine para continuar." : (!confirmed?"Marcá la casilla de confirmación para aplicar el cambio.":"No hay nada para aplicar.")} onClick={()=>onConfirm(p.fingerprint)}>{pending?'Aplicando…':'Confirmar cambios'}</Button><Button variant="outline" disabled={pending} disabledReason={"La operación está en curso. Esperá a que termine para continuar."} onClick={()=>{setConfirmed(false);void q.refetch()}}>Volver a revisar</Button><Button variant="ghost" disabled={pending} disabledReason={"La operación está en curso. Esperá a que termine para continuar."} onClick={onClose}>Cancelar</Button></div></>}
 </DialogContent></Dialog>;
}
