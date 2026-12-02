import {useGuardedMutation} from '../helpers/useGuardedMutation';
import { Input } from './Input';
import { Checkbox } from './Checkbox';
import React,{useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {getWork,postWork} from '../endpoints/work.schema';
import {Button} from './Button';
import styles from './Commercial.module.css';
/** Admin catalog of task types (Ajustes del CRM → Tareas). Spec 111 removed the «interesados sin seguimiento» settings. */
export function WorkTypesSettings(){
 const qc=useQueryClient();const q=useQuery({queryKey:['work','types'],queryFn:()=>getWork()});
 const [draft,setDraft]=useState({id:'',name:'',agenda:false,active:true});const [editing,setEditing]=useState(false);
 const save=useGuardedMutation({mutationFn:postWork,onSuccess:async()=>{await qc.invalidateQueries({queryKey:['work']});setDraft({id:'',name:'',agenda:false,active:true});setEditing(false);}});
 return <article className={styles.panel}><h2>Tipos de tareas y actividades</h2><p className={styles.muted}>Los mismos tipos se usan para planificar y registrar. Marcá Agenda para incluir visitas, reuniones u otros encuentros en el calendario. Desactivar conserva el historial.</p>
  {q.error&&<p role="alert">{q.error.message}</p>}<div className={styles.rows}>{q.data?.types.map(t=><article key={t.id}><div><strong>{t.name}</strong><span>{t.agenda?'Incluido en agenda':'Seguimiento'} · {t.active?'Activo':'Desactivado'}</span></div><Button size="sm" variant="outline" onClick={()=>{setDraft(t);setEditing(true);}}>Editar</Button></article>)}</div>
  <form className={styles.form} onSubmit={e=>{e.preventDefault();save.mutate({action:'type_save',...draft});}}><fieldset disabled={save.isPending} style={{display:"contents"}}>
   <label>Identificador estable<Input required pattern="[a-z][a-z0-9_-]{0,79}" value={draft.id} disabled={editing} onChange={e=>setDraft({...draft,id:e.target.value})} placeholder="ej.: demostracion"/></label>
   <label>Nombre visible<Input required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
   <label className={styles.checkbox}><Checkbox  checked={draft.agenda} onChange={e=>setDraft({...draft,agenda:e.target.checked})}/>Mostrar en agenda</label>
   <label className={styles.checkbox}><Checkbox  checked={draft.active} disabled={draft.id==='followup'} onChange={e=>setDraft({...draft,active:e.target.checked})}/>Activo</label>
   {save.error&&<p role="alert">{save.error.message}</p>}<div className={styles.actions}><Button disabled={save.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." type="submit">{save.isPending?'Guardando…':editing?'Guardar tipo':'Agregar tipo'}</Button>{editing&&<Button variant="outline" type="button" onClick={()=>{setEditing(false);setDraft({id:'',name:'',agenda:false,active:true});}}>Volver</Button>}</div>
  </fieldset></form>
 </article>;
}
