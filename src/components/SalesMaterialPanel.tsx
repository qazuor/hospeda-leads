import {useEffect,useRef,useState,type ReactNode} from 'react';
import {toast} from 'sonner';
import {keepPreviousData,useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Loader,SegmentedControl} from '@mantine/core';
import {ChevronDown,Fingerprint,ImagePlus,Square,Tags,Upload} from 'lucide-react';
import {Link} from 'react-router-dom';
import {getSalesMaterials,postSalesMaterial,type SalesMaterial,type SalesMaterialLimits} from '../endpoints/salesMaterials.schema';
import {runDhashBackfill} from '../helpers/materialDhash';
import {failedAutoCoverIds,needsAutoCover,saveMissingAutoCover} from '../helpers/salesMaterialAutoCover';
import {EMPTY_SALES_MATERIAL_FILTERS,filterSalesMaterials,groupSalesMaterials,hasSalesMaterialFilters,salesMaterialQuery,type SalesMaterialFilters} from '../helpers/salesMaterialGroups';
import {useDebounce} from '../helpers/useDebounce';
import {QueryErrorNotice} from './QueryErrorNotice';
import {QueryLoadingNotice} from './QueryLoadingNotice';
import {CrmEmptyState} from './ui/CrmEmptyState';
import {Badge} from './Badge';
import {Button} from './Button';
import {SalesMaterialCard,SALES_MATERIAL_BUSY as BUSY,type MaterialSendChannel} from './SalesMaterialCard';
import {PickBusinessComposer} from './PickBusinessComposer';
import {CrmDialog} from './ui/CrmDialog';
import dialogStyles from './business/Business.module.css';
import {SalesMaterialFiltersBar} from './SalesMaterialFilters';
import {SalesMaterialForm,type SalesMaterialFormMode,type SalesMaterialSavedNotice} from './SalesMaterialForm';
import {SalesMaterialPreview} from './SalesMaterialPreview';
import styles from './SalesMaterial.module.css';
import layout from './ui/CrmLayout.module.css';

export {SalesMaterialCard} from './SalesMaterialCard';
const VIEW_KEY='crm-sales-material-view-v1';
function readView(): 'grid'|'list'{try{return window.localStorage.getItem(VIEW_KEY)==='list'?'list':'grid'}catch{return 'grid'}}
/**
 * «Material» (spec 89 §12, spec 111 D18): every user lists, views, sends deliverable material («Mandar ▾»: business first, then the composer)
 * and downloads «Para tus redes»; admins also upload, edit, replace the file, change covers, hide from / show to sellers and delete (soft).
 * Spec 95: filter bar in one row, list grouped by category in collapsible sections and «Generar portadas faltantes» for admins.
 * `selectedId` highlights the material a search result pointed at.
 */
export function SalesMaterialPanel({admin,selectedId,header}:{admin:boolean;selectedId?:string|null;/** Renders the page header with the admin actions; without it they get their own row. */header?:(actions:ReactNode)=>ReactNode}){
 const qc=useQueryClient();
 const [filters,setFilters]=useState<SalesMaterialFilters>(EMPTY_SALES_MATERIAL_FILTERS);
 const term=useDebounce(filters.search.trim(),250);
 const query=salesMaterialQuery({filters,search:term,admin});
 const q=useQuery({queryKey:['sales-materials',query],queryFn:()=>getSalesMaterials(query),placeholderData:keepPreviousData});
 const [form,setForm]=useState<SalesMaterialFormMode|null>(null),[preview,setPreview]=useState<SalesMaterial|null>(null),[error,setError]=useState(''),[pending,setPending]=useState('');
 const [collapsed,setCollapsed]=useState<ReadonlySet<string>>(new Set());
 const [send,setSend]=useState<{material:SalesMaterial;channel:MaterialSendChannel}|null>(null),[remove,setRemove]=useState<SalesMaterial|null>(null);
 const deletion=useMutation({mutationFn:postSalesMaterial,onSuccess:async(_data,input)=>{setRemove(null);toast.success('Material eliminado. Ya no aparece ni se puede mandar.');if(input.action==='delete')await qc.invalidateQueries({queryKey:['sales-materials']});}});
 const [view,setView]=useState<'grid'|'list'>(readView);
 useEffect(()=>{try{window.localStorage.setItem(VIEW_KEY,view)}catch{/* Storage is optional. */}},[view]);
 const lock=useRef(false);
 const archive=useMutation({mutationFn:postSalesMaterial,onSettled:()=>{void qc.invalidateQueries({queryKey:['sales-materials']})}});
 async function toggleArchive(material:SalesMaterial){
  if(lock.current)return;lock.current=true;setError('');const restore=material.status==='archived';setPending(restore?'Restaurando material…':'Archivando material…');
  try{await archive.mutateAsync({action:restore?'restore':'archive',id:material.id,revision:material.revision});toast.success(restore?`«${material.title}» volvió a estar disponible.`:`«${material.title}» quedó archivado. No se borró nada.`);}
  catch(e){setError((e instanceof Error?e.message:'No se pudo actualizar el material.')+' Podés reintentar.')}
  finally{lock.current=false;setPending('')}
 }
 const materials=q.data?filterSalesMaterials({materials:q.data.materials,filters}):[];
 const [backfilling,setBackfilling]=useState(false);
 const missingCovers=admin&&q.data?.limits.storageConfigured?materials.filter(m=>!failedAutoCoverIds.has(m.id)&&needsAutoCover({material:m})):[];
 // Leaving the page (or «Detener») aborts the backfill: the current download or render is cancelled and nothing is announced afterwards.
 const backfill=useRef<AbortController|null>(null);
 useEffect(()=>()=>backfill.current?.abort('unmount'),[]);
 /** One cover at a time, so a long list does not download many files at once; a failure only leaves that card with its placeholder. */
 async function generateMissingCovers(){
  if(lock.current||!missingCovers.length)return;lock.current=true;setError('');
  const controller=new AbortController();backfill.current=controller;setBackfilling(true);
  const list=[...missingCovers];let done=0,tried=0,limited=false;
  // Spec 102: link previews are capped per minute on the server; at the cap the run stops and the rest stays pending (not failed) for a later click.
  try{for(const [i,m] of list.entries()){if(controller.signal.aborted)break;setPending(`Generando portadas… ${i+1} de ${list.length}`);tried++;const result=await saveMissingAutoCover({material:m,signal:controller.signal});if(result.ok)done++;else if(result.rateLimited){limited=true;tried--;break;}}}
  finally{
   lock.current=false;backfill.current=null;
   const unmounted=controller.signal.reason==='unmount';
   if(!unmounted){
    setPending('');setBackfilling(false);await qc.invalidateQueries({queryKey:['sales-materials']});
    const stopped=controller.signal.aborted,failed=stopped?0:tried-done;
    const message=`${done===1?'Se generó 1 portada':`Se generaron ${done} portadas`}.${stopped?' Generación detenida.':''}${failed?` ${failed===1?'1 material no se pudo procesar y muestra':`${failed} materiales no se pudieron procesar y muestran`} el dibujo de su formato.`:''}${limited?' Llegamos al límite de portadas de enlaces por minuto: esperá un minuto y tocá de nuevo «Generar portadas faltantes» para seguir con el resto.':''}`;
    if(failed||stopped||limited)toast.warning(message,{duration:10000});else toast.success(message);
   }
  }
 }
 /** Spec 114 §6.3 (admin): fingerprints of the image versions that have none, so received photos can be matched to their material. Shares the cover run's lock and «Detener». */
 async function computeFingerprints(){
  if(lock.current)return;lock.current=true;setError('');
  const controller=new AbortController();backfill.current=controller;setBackfilling(true);setPending('Calculando huellas de imágenes…');
  let result:Awaited<ReturnType<typeof runDhashBackfill>>|null=null;
  try{result=await runDhashBackfill({signal:controller.signal,onProgress:({done,total})=>setPending(`Calculando huellas de imágenes… ${Math.min(done+1,total)} de ${total}`)});}
  catch(e){if(controller.signal.reason!=='unmount')setError((e instanceof Error?e.message:'No se pudieron calcular las huellas.')+' Podés reintentar.');}
  finally{
   lock.current=false;backfill.current=null;
   if(controller.signal.reason!=='unmount'){
    setPending('');setBackfilling(false);
    if(result){
     const {saved,failed,remaining,stopped}=result,text=saved===0&&failed===0&&!stopped?'No hay imágenes sin huella.':`${saved===1?'Se calculó 1 huella':`Se calcularon ${saved} huellas`}.${stopped?' Cálculo detenido.':''}${failed?` ${failed===1?'1 imagen no se pudo leer':`${failed} imágenes no se pudieron leer`}: revisá que el almacenamiento permita leer los archivos desde el CRM y volvé a intentar.`:''}${stopped&&remaining?` Faltan ${remaining}.`:''}`;
     if(failed||stopped)toast.warning(text,{duration:10000});else toast.success(text);
    }
   }
  }
 }
 const latest=useRef(q.data);latest.current=q.data;const openForm=useRef(form);openForm.current=form;
 /** The notice outlives the save: it never replaces an open form (an upload in flight) nor interrupts an operation holding the panel lock. */
 const coverBlocked=()=>openForm.current?'Cerrá la ventana abierta antes de elegir la portada.':lock.current?'Esperá a que termine la operación en curso antes de elegir la portada.':null;
 /** Spec 102: «Elegir portada» of a notice opens «Portada» of that material, read from the list or, when filtered out, fetched again. */
 async function chooseCover(materialId:string){
  let blocked=coverBlocked();if(blocked){toast.warning(blocked);return;}
  let target=latest.current?.materials.find(m=>m.id===materialId);
  if(!target){try{target=(await qc.fetchQuery({queryKey:['sales-materials','latest'],queryFn:()=>getSalesMaterials({includeArchived:true}),staleTime:0})).materials.find(m=>m.id===materialId);}catch{/* The toast below explains it. */}}
  blocked=coverBlocked();if(blocked){toast.warning(blocked);return;}
  if(target)setForm({type:'cover',material:target});else toast.warning('No encontramos ese material. Actualizá la página y usá «Portada» en su tarjeta.');
 }
 function saved(message:string,notice?:SalesMaterialSavedNotice){
  setForm(null);
  if(notice)toast.warning(message,{duration:10000,action:{label:'Elegir portada',onClick:()=>{void chooseCover(notice.coverMaterialId);}}});
  else if(message.includes('no se pudo'))toast.warning(message,{duration:10000});else toast.success(message);
 }
 useEffect(()=>{if(selectedId&&q.data)document.getElementById('material-'+selectedId)?.scrollIntoView({block:'center'});},[selectedId,q.data]);
 // A new search or filter opens every section again, so no result stays hidden in a section collapsed before.
 const filterKey=JSON.stringify([term,filters.categoryIds,filters.format,filters.status]);
 useEffect(()=>setCollapsed(new Set()),[filterKey]);
 const limits:SalesMaterialLimits|undefined=q.data?.limits;
 const filtered=hasSalesMaterialFilters(filters);
 const anchored=new Set<string>();
 const toggle=(key:string)=>setCollapsed(prev=>{const next=new Set(prev);if(next.has(key))next.delete(key);else next.add(key);return next;});
 const actions=admin?<>
   <Button variant="outline" asChild><Link to="/admin/settings?section=materialCategories"><Tags size={17} aria-hidden="true"/>Categorías</Link></Button>
   <Button disabled={!!pending||!limits} disabledReason={pending?BUSY:'Esperá a que cargue el material.'} onClick={()=>setForm({type:'create'})}><Upload size={17} aria-hidden="true"/>Subir material</Button>
   {/* «Detener» is a separate button next to the (disabled) one that started the run, so a double click never stops it. */}
   {(backfilling||missingCovers.length>0)&&<Button variant="outline" disabled={!!pending} disabledReason={BUSY} onClick={()=>void generateMissingCovers()}><ImagePlus size={17} aria-hidden="true"/>Generar portadas faltantes ({missingCovers.length})</Button>}
   {limits?.storageConfigured&&<Button variant="outline" disabled={!!pending} disabledReason={BUSY} onClick={()=>void computeFingerprints()}><Fingerprint size={17} aria-hidden="true"/>Calcular huellas</Button>}
   {backfilling&&<Button variant="outline" onClick={()=>backfill.current?.abort()}><Square size={15} aria-hidden="true"/>Detener</Button>}
  </>:null;
 return <>{header?header(actions):actions&&<div className={styles.toolbar}>{actions}</div>}<section className={layout.panel+' '+styles.stack} aria-busy={q.isFetching||!!pending}>
  {/* Owner request: search, filters and the view toggle stay pinned under the app header while the list scrolls. */}
  <div className={styles.stickyBar} data-testid="material-sticky-bar"><SalesMaterialFiltersBar admin={admin} categories={q.data?.categories??[]} verticals={q.data?.verticals??[]} value={filters} onChange={setFilters}/>
  <SegmentedControl className={styles.viewToggle} aria-label="Vista del material de venta" value={view} onChange={v=>setView(v as 'grid'|'list')} data={[{value:'grid',label:'Tarjetas'},{value:'list',label:'Lista'}]}/></div>
  {limits&&!limits.storageConfigured&&<p className={styles.warning} role="note">{admin?'Almacenamiento no configurado. Los archivos no se pueden subir ni abrir hasta que un administrador cargue las variables R2 en el servidor. Los enlaces externos siguen funcionando.':'Por ahora los archivos no se pueden abrir. Los enlaces externos siguen funcionando.'}</p>}
  {pending&&<p role="status" className={styles.status}><Loader size="xs" aria-hidden="true"/>{pending}</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
  {q.isPending?<QueryLoadingNotice>Cargando material de venta…</QueryLoadingNotice>:!q.data?<QueryErrorNotice error={q.error!} onRetry={q.refetch} busy={q.isFetching} label="Reintentar material"/>:<>
   {q.error&&<QueryErrorNotice error={q.error} onRetry={q.refetch} busy={q.isFetching} label="Reintentar material"/>}
   {q.data.truncated&&<p className={styles.warning} role="note">Hay más material del que se muestra. Buscá por título o filtrá por categoría o tipo para encontrar el resto.</p>}
   {materials.length===0?<CrmEmptyState>{filtered?<p>No hay material con esos filtros. Probá con otra búsqueda o categoría.</p>:<p>Todavía no hay material de venta.{admin?' Usá «Subir material» para subir el primero.':' Lo carga un administrador; si te falta alguno, pedíselo.'}</p>}</CrmEmptyState>:
    <div className={styles.kindSections}>{(['deliverable','internal','social'] as const).filter(kind=>!['deliverable','internal','social'].includes(filters.status)||filters.status===kind).map(kind=>{const sectionMaterials=materials.filter(m=>m.kind===kind);if(!sectionMaterials.length)return null;const sectionGroups=groupSalesMaterials({materials:sectionMaterials,categories:q.data.categories,onlyCategoryIds:filters.categoryIds});const title=kind==='deliverable'?'Para mandar a los negocios':kind==='internal'?'Uso interno · no se manda':'Para tus redes · Solo para vos';return <section key={kind} className={styles.kindSection}><header><h2>{title}</h2><Badge variant={kind==='deliverable'?'success':kind==='social'?'secondary':'warning'}>{sectionMaterials.length}</Badge><p>{kind==='deliverable'?'Tocá «Mandar» para elegir el negocio y el canal.':kind==='internal'?'Materiales exclusivos del equipo; no se mandan a clientes.':'Descargá estas piezas y publicalas en tus estados de WhatsApp, tu Instagram o tus historias. No se mandan a los negocios.'}</p></header><div className={styles.groups}>{sectionGroups.map(g=>{const open=!collapsed.has(kind+g.key);const id='material-group-'+kind+'-'+g.key;return <section key={g.key} className={styles.group} aria-labelledby={id+'-title'}>
     <h2 id={id+'-title'} className={styles.groupTitle}><button type="button" aria-expanded={open} aria-controls={id} onClick={()=>toggle(kind+g.key)}><ChevronDown size={18} aria-hidden="true" data-open={open||undefined}/>{g.name}<Badge variant="secondary">{g.materials.length}</Badge></button></h2>
     {open&&<div id={id} className={view==='grid'?styles.grid:styles.list}>{g.materials.map(m=>{const anchor=!anchored.has(m.id);anchored.add(m.id);return <SalesMaterialCard key={m.id} material={m} admin={admin} selected={m.id===selectedId} anchor={anchor} busy={!!pending} storageConfigured={q.data.limits.storageConfigured} view={view} onEdit={setForm} onArchive={m=>void toggleArchive(m)} onPreview={setPreview} onSend={(material,channel)=>setSend({material,channel})} onDelete={admin?setRemove:undefined}/>})}</div>}
    </section>})}</div></section>})}</div>}
  </>}
  {q.data&&<p className={styles.meta}>Desde la ficha o la bandeja también podés mandar material: queda anotado en la historia del negocio.</p>}
  {preview&&<SalesMaterialPreview material={preview} onClose={()=>setPreview(null)}/>}
  {send&&<PickBusinessComposer admin={admin} channel={send.channel} material={{id:send.material.id,title:send.material.title}} title="Mandar material" onClose={()=>setSend(null)}/>}
  {remove&&<CrmDialog opened busy={deletion.isPending} onClose={()=>setRemove(null)} title="Eliminar material" description={`«${remove.title}» deja de aparecer para todos y no se puede volver a mandar. Los mensajes que ya lo incluyeron quedan en la historia.`}>
   {deletion.error&&<p role="alert" className={dialogStyles.errorText}>{deletion.error.message}</p>}
   <div className={dialogStyles.dialogFoot}><Button variant="outline" disabled={deletion.isPending} disabledReason={BUSY} onClick={()=>setRemove(null)}>Cancelar</Button><Button variant="destructive" disabled={deletion.isPending} disabledReason={BUSY} onClick={()=>deletion.mutate({action:'delete',id:remove.id,revision:remove.revision})}>{deletion.isPending?'Eliminando…':deletion.error?'Reintentar':'Eliminar'}</Button></div>
  </CrmDialog>}
  {form&&limits&&q.data&&<SalesMaterialForm key={form.type+('material' in form?form.material.id:'')} mode={form} categories={q.data.categories} verticals={q.data.verticals??[]} limits={limits} onClose={()=>setForm(null)} onSaved={saved}/>}
 </section></>;
}
