import {useEffect,useMemo,useState} from 'react';
import {plural,pluralWord} from '../content/vocabulary';
import {keepPreviousData,useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {ArrowRightLeft,RefreshCw,Scale} from 'lucide-react';
import {toast} from 'sonner';
import {Badge} from './Badge';
import {Button} from './Button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from './Dialog';
import {QueryErrorNotice} from './QueryErrorNotice';
import {QueryLoadingNotice} from './QueryLoadingNotice';
import {businessStatusLabels} from '../helpers/businessStatus';
import {NEW_WITH_CONTACT} from '../content/reassignment';
import {executeBusinessReassignment,getBusinessReassignmentPreview} from '../endpoints/business_reassignment.schema';
import styles from '../pages/settings.module.css';

export const EXCLUDED_STORAGE_KEY='crm.reassignment.excluded';
function readExcluded():string[]{try{const value=JSON.parse(window.localStorage.getItem(EXCLUDED_STORAGE_KEY)??'[]');return Array.isArray(value)?value.filter((email):email is string=>typeof email==='string'):[];}catch{return [];}}
export function BusinessReassignment(){
 const client=useQueryClient();
 const [confirmOpen,setConfirmOpen]=useState(false);
 const [excluded,setExcluded]=useState<string[]>(readExcluded);
 const [candidates,setCandidates]=useState<{email:string;displayName:string}[]|null>(null);
 // Stored emails that are no longer candidates are ignored; new sellers default to included. Until candidates are known the first request omits the selection (all).
 const activeExcluded=useMemo(()=>candidates?candidates.filter(user=>excluded.includes(user.email)).map(user=>user.email):[],[candidates,excluded]);
 const selected=useMemo(()=>candidates&&activeExcluded.length?candidates.filter(user=>!activeExcluded.includes(user.email)).map(user=>user.email):undefined,[candidates,activeExcluded]);
 const noneSelected=!!selected&&selected.length===0;
 const preview=useQuery({queryKey:['business-reassignment-preview',selected??'all'],queryFn:()=>getBusinessReassignmentPreview(selected),enabled:!noneSelected,placeholderData:keepPreviousData});
 useEffect(()=>{if(preview.data?.candidates&&!preview.isPlaceholderData)setCandidates(preview.data.candidates);},[preview.data,preview.isPlaceholderData]);
 const toggle=(email:string,include:boolean)=>{const next=include?excluded.filter(item=>item!==email):[...new Set([...excluded,email])];setExcluded(next);try{window.localStorage.setItem(EXCLUDED_STORAGE_KEY,JSON.stringify(next));}catch{/* Storage is optional. */}};
 const execute=useMutation({mutationFn:()=>executeBusinessReassignment(preview.data!.fingerprint,selected),onSuccess:async result=>{
  setConfirmOpen(false);
  toast.success(result.moved?`${result.moved===1?'Se reasignó':'Se reasignaron'} ${plural(result.moved,'negocio nuevo','negocios nuevos')}.`:'No había negocios para reasignar.');
  await Promise.all([client.invalidateQueries({queryKey:['business-reassignment-preview']}),client.invalidateQueries({queryKey:['leads']}),client.invalidateQueries({queryKey:['commercial']})]);
 }});
 const data=preview.data;
 const refresh=()=>{execute.reset();void preview.refetch();};
 return <section className={styles.content}>
  <article className={styles.card}>
   <div className={styles.cardTitle}><Scale/><div><h2>Redistribuir negocios nuevos</h2><p>Equilibra la carga total entre los usuarios vendedores. Solo cambia la persona responsable de negocios en estado Nuevo que nadie contactó.</p></div></div>
   <div className={styles.reassignmentNotice}><strong>Qué se conserva</strong><p>Los negocios en Nuevo con un mensaje enviado, un chat abierto desde el CRM o una actividad registrada, los que están en cualquier otro estado, los de Papelera y los archivados mantienen su responsable y forman parte de la carga fija. Los fusionados tampoco cambian, aunque no se cuentan porque ya no son negocios canónicos.</p></div>
   {candidates&&<fieldset className={styles.reassignmentHelp} disabled={execute.isPending}><legend><strong>Vendedores que participan</strong></legend><p>Solo ellos reciben negocios nuevos. Los negocios nuevos sin contacto de quienes quedan afuera se reparten entre los que participan; el resto de sus negocios no cambia.</p>{candidates.map(user=><label key={user.email} style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={!activeExcluded.includes(user.email)} onChange={event=>toggle(user.email,event.target.checked)}/>{user.displayName} <small>{user.email}</small></label>)}{noneSelected&&<p role="alert" className={styles.error}>Elegí al menos un vendedor para ver el reparto.</p>}</fieldset>}
   {noneSelected?null:preview.isPending?<QueryLoadingNotice/>:preview.error?<QueryErrorNotice error={preview.error} onRetry={refresh} busy={preview.isFetching}/>:data&&<>
    <div className={styles.reassignmentSummary}><Badge variant="outline">{data.eligibleCount.toLocaleString('es-AR')} {pluralWord(data.eligibleCount,'negocio nuevo','negocios nuevos')}</Badge><Badge variant="outline">{data.moves.length.toLocaleString('es-AR')} cambiarían de responsable</Badge>{data.unassignedLocked>0&&<Badge variant="warning">{data.unassignedLocked.toLocaleString('es-AR')} fijos sin responsable</Badge>}</div>
    {data.groups.length>0&&<div className={styles.reassignmentHelp}><h3>Negocios vinculados</h3><p>{data.groups.filter(group=>group.kind==='together'||group.kind==='anchored').length} grupos se mueven juntos</p>{data.groups.filter(group=>group.kind!=='conflict').map(group=><p key={group.groupId}>{group.accountIds.map(id=>`H${id}`).join(' + ')} → {data.users.find(user=>user.email===group.toEmail)?.displayName??group.toEmail??'sin responsable'}</p>)}{data.groups.some(group=>group.kind==='conflict')&&<><h4>Grupos en conflicto (no se mueven)</h4>{data.groups.filter(group=>group.kind==='conflict').map(group=><p key={group.groupId}>{group.accountIds.map((id,index)=><span key={id}>{index?' + ':''}<a href={`/accounts/${id}`}>H{id}</a></span>)}</p>)}</>}</div>}
    <div className={styles.reassignmentTableWrap}><table className={styles.reassignmentTable}><thead><tr><th>Usuario</th><th>Trabajo fijo</th><th>Nuevo actual</th><th>Nuevo después</th><th>Total actual</th><th>Total después</th></tr></thead><tbody>{data.users.map(user=><tr key={user.email}><th scope="row"><strong>{user.displayName}</strong><small>{user.email}</small></th><td>{user.locked.toLocaleString('es-AR')}<small>{Object.entries(user.lockedByStatus).map(([status,count])=>`${status===NEW_WITH_CONTACT?'Nuevo con contacto':businessStatusLabels[status as keyof typeof businessStatusLabels]??status}: ${count}`).join(' · ')}{user.lockedDeleted?` · Papelera: ${user.lockedDeleted}`:''}</small></td><td>{user.newBefore.toLocaleString('es-AR')}</td><td><strong>{user.newAfter.toLocaleString('es-AR')}</strong></td><td>{user.before.toLocaleString('es-AR')}</td><td><strong>{user.after.toLocaleString('es-AR')}</strong></td></tr>)}</tbody></table></div>
    <p className={styles.reassignmentHelp}>“Trabajo fijo” agrupa por estado los negocios que no se pueden mover, incluidos los nuevos ya contactados. Se prioriza en cada paso al usuario con menor total proyectado; la diferencia final depende también de las cargas fijas.</p>
    <div className={styles.reassignmentActions}><Button variant="outline" onClick={refresh} disabled={preview.isFetching||execute.isPending} disabledReason={(preview.isFetching || execute.isPending) ? "La operación está en curso. Esperá a que termine para continuar." : "Estamos calculando los cambios. Esperá a que termine."}><RefreshCw size={15}/>{preview.isFetching?'Actualizando…':'Actualizar vista previa'}</Button><Button onClick={()=>setConfirmOpen(true)} disabled={!data.moves.length||noneSelected||preview.isFetching||preview.isPlaceholderData||execute.isPending} disabledReason={(preview.isFetching || execute.isPending) ? "La operación está en curso. Esperá a que termine para continuar." : "No hay negocios para reasignar."}><ArrowRightLeft size={16}/>Revisar y ejecutar</Button></div>
   </>}
   {execute.error&&<p role="alert" className={styles.error}>{execute.error.message}<Button variant="outline" size="sm" onClick={refresh}>Actualizar vista previa</Button></p>}
  </article>
  <Dialog open={confirmOpen} onOpenChange={open=>{if(!execute.isPending)setConfirmOpen(open)}}><DialogContent><DialogHeader><DialogTitle>¿Ejecutar esta redistribución?</DialogTitle><DialogDescription>Se cambiará el responsable de {data?.moves.length.toLocaleString('es-AR')} {pluralWord(data?.moves.length??0,'negocio','negocios')} en estado Nuevo y sin contacto. Los demás negocios conservarán su responsable. Esta acción se registrará en el historial de cada negocio.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" disabled={execute.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>setConfirmOpen(false)}>Volver a la vista previa</Button><Button disabled={execute.isPending} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={()=>execute.mutate()}>{execute.isPending?'Redistribuyendo…':'Confirmar redistribución'}</Button></DialogFooter></DialogContent></Dialog>
 </section>;
}
