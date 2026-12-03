import {PageHeader} from '../components/PageHeader';
import {CrmEmptyState} from '../components/ui/CrmEmptyState';
import {QueryLoadingNotice} from '../components/QueryLoadingNotice';
import {QueryErrorNotice} from '../components/QueryErrorNotice';
import {useState} from 'react';
import {keepPreviousData,useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {Button} from '../components/Button';
import {getRemovedBusinesses,REMOVED_PAGE_SIZE} from '../endpoints/business_removed.schema';
import styles from '../components/Commercial.module.css';

/** Negocios archivados (admin): newest first; open one and choose «Desarchivar» to show it in the main list again. */
export default function ArchivedPage(){
 const [page,setPage]=useState(1);
 const q=useQuery({queryKey:['archived-businesses',page],queryFn:({signal})=>getRemovedBusinesses({kind:'archived',page},{signal}),placeholderData:keepPreviousData});
 return <main className={styles.shell}><PageHeader eyebrow="ADMINISTRACIÓN" title="Negocios archivados" description="Conservan sus contactos y tareas. Abrí un negocio y elegí «Desarchivar» en «Más acciones» para volver a mostrarlo en la lista principal." topic="archived"/>
  {q.isPending&&<QueryLoadingNotice/>}{q.error&&<QueryErrorNotice error={q.error} onRetry={q.refetch} busy={q.isFetching}/>}
  {q.data&&<><div className={styles.rows}>{q.data.rows.map(a=><article key={a.id}><Link to={'/accounts/'+a.id}>{a.nombre} {a.code}</Link><span>{a.ciudad||'Sin ciudad'}</span></article>)}{!q.data.total&&<CrmEmptyState>No hay negocios archivados.</CrmEmptyState>}</div>
   {q.data.total>REMOVED_PAGE_SIZE&&<div className={styles.actions}><Button variant="outline" disabled={page===1} disabledReason="Ya estás en la primera página." onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>Página {page}</span><Button variant="outline" disabled={page*REMOVED_PAGE_SIZE>=q.data.total} disabledReason="Ya estás en la última página." onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div>}</>}
 </main>;
}
