import React,{useState} from 'react';
import {plural} from '../content/vocabulary';
import {Table} from '@mantine/core';
import {keepPreviousData,useQuery,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {RotateCcw} from 'lucide-react';
import {saveCommercial} from '../endpoints/commercial.schema';
import {getRemovedBusinesses,REMOVED_PAGE_SIZE,type RemovedBusiness} from '../endpoints/business_removed.schema';
import {useDebounce} from '../helpers/useDebounce';
import {useGuardedMutation} from '../helpers/useGuardedMutation';
import {Input} from './Input';
import {Button} from './Button';
import {Dialog,DialogContent,DialogTitle,DialogDescription,DialogFooter} from './Dialog';
import {QueryErrorNotice} from './QueryErrorNotice';
import {CrmEmptyState} from './ui/CrmEmptyState';
import {crmSuccess} from '../helpers/crmFeedback';
import {formatDateTime} from '../helpers/crmDates';
import styles from '../pages/trash.module.css';

const BUSY='La operación está en curso. Esperá a que termine para continuar.';
/** Papelera of businesses (admin): list, search and restore. Restoring keeps contacts, tasks and history. */
export function BusinessTrashPanel(){
 const qc=useQueryClient();
 const [q,setQ]=useState(''),[page,setPage]=useState(1),[target,setTarget]=useState<RemovedBusiness|null>(null);
 const query=useDebounce(q,250);
 const trash=useQuery({queryKey:['trash-businesses',query,page],queryFn:({signal})=>getRemovedBusinesses({kind:'deleted',q:query,page},{signal}),placeholderData:keepPreviousData});
 const restore=useGuardedMutation({mutationFn:saveCommercial,onSuccess:async()=>{const old=target;setTarget(null);await Promise.all(['trash-businesses','archived-businesses','my-businesses','leads','work','crm-search'].map(key=>qc.invalidateQueries({queryKey:[key]})));if(old)crmSuccess(old.archivedAt?'Negocio restaurado en Archivados':'Negocio restaurado',{label:old.archivedAt?'Ver archivados':'Ver negocio',href:old.archivedAt?'/archived':'/accounts/'+old.id});}});
 return <><p className={styles.description}>Negocios mal cargados o que no corresponden al CRM. Al mandarlos a la Papelera se cancelan sus tareas pendientes; al restaurarlos esas tareas vuelven a quedar pendientes y se conservan sus contactos e historial. Los negocios válidos que dejaste de trabajar están en <Link to="/archived">Archivados</Link>.</p>
 <section className={styles.toolbar}><Input aria-label="Buscar negocios en papelera" placeholder="Buscar por nombre, ciudad o email…" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/></section>
 {trash.error&&!trash.data?<QueryErrorNotice error={trash.error} onRetry={trash.refetch} busy={trash.isFetching}/>:!trash.data?<p role="status">Cargando negocios eliminados…</p>:<section className={styles.card}><div className={styles.meta}><strong>{plural(trash.data.total,'negocio','negocios')} en papelera</strong><span>Página {page}</span></div>
  {!trash.data.rows.length?<CrmEmptyState>No hay negocios en papelera.</CrmEmptyState>:<div className={styles.scroller}><Table><thead><tr><th>Negocio</th><th>Ciudad</th><th>Motivo</th><th>Eliminado</th><th>Por</th><th>Acciones</th></tr></thead><tbody>{trash.data.rows.map(account=><tr key={account.id}><td><strong>{account.nombre}</strong> <small>{account.code} · {plural(account.contactCount,'contacto conservado','contactos conservados')}</small></td><td>{account.ciudad||'—'}</td><td>{account.deletionReason||'—'}</td><td>{account.deletedAt?formatDateTime(account.deletedAt):'—'}</td><td>{account.deletedByName||account.deletedByEmail||'—'}</td><td><Button variant="ghost" size="sm" onClick={()=>{restore.reset();setTarget(account);}}><RotateCcw size={15}/>Restaurar</Button></td></tr>)}</tbody></Table></div>}
  <div className={styles.actions}><Button variant="ghost" disabled={page===1} disabledReason="Ya estás en la primera página." onClick={()=>setPage(p=>p-1)}>Anterior</Button><Button variant="ghost" disabled={page*REMOVED_PAGE_SIZE>=trash.data.total} disabledReason="Ya estás en la última página." onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div></section>}
 <Dialog open={!!target} onOpenChange={open=>{if(!open&&!restore.isPending)setTarget(null);}}><DialogContent><DialogTitle>Restaurar negocio</DialogTitle><DialogDescription>{target?.nombre} {target?.code}. {target?.archivedAt?'Volverá a Archivados.':'Volverá al listado de negocios.'} Sus contactos se conservan y las tareas que se cancelaron al mandarlo a la Papelera vuelven a quedar pendientes.</DialogDescription>{restore.error&&<p role="alert">{restore.error.message}</p>}<DialogFooter><Button variant="ghost" disabled={restore.isPending} disabledReason={BUSY} onClick={()=>setTarget(null)}>Cancelar</Button><Button disabled={restore.isPending} disabledReason={BUSY} onClick={()=>target&&restore.mutate({action:'account_trash',accountIds:[target.id],deleted:false,reason:'Restauración desde Papelera'})}>{restore.isPending?'Restaurando…':restore.error?'Reintentar':'Restaurar negocio'}</Button></DialogFooter></DialogContent></Dialog></>;
}
