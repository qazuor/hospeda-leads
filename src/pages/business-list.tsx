import {PageHeader} from '../components/PageHeader';
import {TABLE_SCROLL_MEDIA,isHeightLimited,observerRoot,pickAnchor} from '../helpers/listScrollContainer';
import {pluralWord} from '../content/vocabulary';
import { SegmentedControl,SimpleGrid,Table } from '@mantine/core';
import { Checkbox } from '../components/Checkbox';
import { Input } from '../components/Input';
import { NativeSelect } from '../components/NativeSelect';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useInfiniteQuery,useQuery,useQueryClient} from '@tanstack/react-query';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {Button} from '../components/Button';
import {Dialog,DialogContent,DialogTitle} from '../components/Dialog';
import {Tooltip,TooltipTrigger,TooltipContent} from '../components/Tooltip';
import {BusinessCard,BusinessCardSkeleton} from '../components/BusinessCard';
import {BusinessContactIcons} from '../components/myBusinesses/BusinessContactIcons';
import {BusinessNoteDialog,type NoteTarget} from '../components/myBusinesses/BusinessNoteDialog';
import {MyBusinessesBasic} from '../components/myBusinesses/MyBusinessesBasic';
import {readListMode,writeListMode} from '../helpers/myBusinessesView';
import {VOCAB} from '../content/vocabulary';
import {BusinessQuickFilters} from '../components/BusinessQuickFilters';
import {BusinessLastContactCell} from '../components/BusinessLastContactCell';
import {groupBusinessRows} from '../helpers/businessListQuickFilters';
import {shouldPreviewFromTarget} from '../helpers/businessActionGates';
import {canModifyBusiness} from '../helpers/businessPermissions';
import {BusinessColumnGroupCell} from '../components/BusinessColumnGroupCell';
import {BusinessStickyHeader} from '../components/BusinessStickyHeader';
import {Skeleton} from '../components/Skeleton';
import {CURRENT_USER_FILTER_VALUE,USER_FILTER_FIELDS} from '../helpers/filterRules';
import {businessStatusLabels} from '../helpers/businessStatus';
import {ValueBadge,type BadgeCategory} from '../components/ValueBadge';
import {BusinessStatusChip} from '../components/BusinessStatusChip';
import {BusinessClassificationBadges} from '../components/BusinessClassificationBadges';
import {ArrowUp,ArrowDown,ArrowUpDown,Search,SlidersHorizontal,Table2,LayoutGrid,Maximize2,Minimize2,Plus,RefreshCw,X} from 'lucide-react';
import {BusinessChannel} from '../components/BusinessChannel';
import {readSearchOrCreate,SEARCH_OR_CREATE_FILTERS_HINT,SEARCH_OR_CREATE_PARAMS,type SearchOrCreate} from '../helpers/businessSearchOrCreate';
import type {BusinessPrefill} from '../helpers/businessSearchOrCreate';
import {DataImportDialog} from '../components/DataImportDialog';
import {FilterBuilderDialog,FilterLegend,type FilterFieldDefinition} from '../components/FilterBuilderDialog';
import {manualViewFilterDelta} from '../helpers/businessViewSelection';
import {BusinessListTools} from '../components/BusinessListTools';
import {BusinessListOptions} from '../components/BusinessListOptions';
import {getLeads,type OutputType} from '../endpoints/leads_GET.schema';
import {getSettings} from '../endpoints/settings_GET.schema';
import {getBusinessListDefaults} from '../endpoints/business_list_defaults.schema';
import {getBusinessColumnGroups} from '../endpoints/business_column_groups.schema';
import {LIVE_MANUAL_WHEN_PAGED,useLivePendingRefresh} from '../helpers/liveMode';
import {useAuth} from '../helpers/useAuth';
import {useIsMobile} from '../helpers/useIsMobile';
import {formatDate,formatDay} from '../helpers/crmDates';
import {useDebounce} from '../helpers/useDebounce';
import {ACTIONS_MIN_WIDTH,columnWidthFor,BUSINESS_PAGINATION_CONTROLS_ENABLED,BUSINESS_RESULTS_CONTROL_ENABLED,availableListPreferences,BUSINESS_COLUMNS as NORMAL_BUSINESS_COLUMNS,BUSINESS_FILTER_COLUMNS,legacyFilterLabels,effectivePins,initialPreferences,listPreferencesSchema,readPersonalPreferences,restoredListContext,savePersonalPreferences,type ListPreferences,type ListContext} from '../helpers/businessListPreferences';
import {pruneDeletedGroupPreferences,resolveBusinessColumnGroups,resolveBusinessColumnSort,type BusinessColumnGroup} from '../helpers/businessColumnGroups';
import {refreshDateViewSelection,readSellerDefaultMarker,sellerDefaultSelection,useBusinessViewSelection,writeSellerDefaultMarker} from '../helpers/useBusinessViewSelection';
import {useCallbackRef} from '../helpers/useCallbackRef';
import {viewPreferencesFingerprint,readBusinessViewSelection,saveBusinessViewSelection} from '../helpers/businessViewSelection';
import {resolveSystemViews} from '../helpers/businessSystemViews';
import {useViewportFill} from '../hooks/useViewportFill';
import styles from './business-list.module.css';
type ListMode='basic'|'advanced';
/** Smoke 3 m10: widths (768–1279 px) where the advanced list folds its saved-views row behind a toggle. */
/** Smoke 3 m12: the «Teléfono» column shows the generic phone, or the WhatsApp number when there is none (new businesses store it there). */
export function phoneColumnValue({telefono,whatsapp}:{telefono?:string|null;whatsapp?:string|null}):{kind:'phone'|'whatsapp';value:string|null}{
 return telefono?.trim()||!whatsapp?.trim()?{kind:'phone',value:telefono??null}:{kind:'whatsapp',value:whatsapp};
}
export const isFoldingWidth=(width:number):boolean=>width>=768&&width<1280;
/** «Básico | Avanzado» selector of Mis negocios. */
function ListModeSwitch({mode,onChange}:{mode:ListMode;onChange:(mode:ListMode)=>void}){return <SegmentedControl aria-label="Modo de la lista" value={mode} onChange={value=>onChange(value as ListMode)} data={[{value:'basic',label:'Básico'},{value:'advanced',label:'Avanzado'}]}/>;}

/**
 * «Mis negocios» (spec 111 D10, T-303/T-402): «Básico» by default, «Avanzado» on demand, remembered per user. Phones always get the basic
 * list (M2), except when an admin tool (`adminTool=import|duplicates`) asks for the advanced list, where those tools live.
 */
export default function BusinessListPage(){
 const {authState}=useAuth();const [searchParams]=useSearchParams();const mobile=useIsMobile();
 const userId=authState.type==='authenticated'?authState.user.id:0;
 const [adminTool]=useState(()=>!!searchParams.get('adminTool'));
 const [mode,setMode]=useState<ListMode>(()=>adminTool?'advanced':readListMode({userId}));
 if(authState.type!=='authenticated')return null;
 const choose=(next:ListMode)=>{setMode(next);writeListMode({userId,mode:next});};
 const modeSwitch=<ListModeSwitch mode={mode} onChange={choose}/>;
 return mode==='advanced'&&(!mobile||adminTool)?<AdvancedBusinessList modeSwitch={modeSwitch}/>:<MyBusinessesBasic admin={authState.user.role==='admin'} modeSwitch={modeSwitch}/>;
}

/** Advanced mode: filter builder, saved views, columns and order over `/_api/leads` (spec 111 §Mis negocios modo avanzado). */
function AdvancedBusinessList({modeSwitch}:{modeSwitch:React.ReactNode}){const {authState}=useAuth();const defaults=useQuery({queryKey:['business-list-defaults'],queryFn:getBusinessListDefaults,refetchOnWindowFocus:false}),groupsQuery=useQuery({queryKey:['business-column-groups'],queryFn:getBusinessColumnGroups,refetchOnWindowFocus:false});const [ready,setReady]=useState(false);useEffect(()=>{if(defaults.isSuccess&&!defaults.isFetching)setReady(true);},[defaults.isSuccess,defaults.isFetching]);if(authState.type!=='authenticated')return null;
 return <>{defaults.isPending||!ready&&!defaults.error?<main className={styles.shell} aria-busy="true"><PageHeader eyebrow="MODO AVANZADO" title={VOCAB.myBusinesses} description="Modo avanzado · filtros, columnas y orden a medida." topic="businesses" actions={modeSwitch}/><Skeleton className={styles.skeleton}/></main>:defaults.error?<main className={styles.shell}><p role="alert">No pude cargar las configuraciones por defecto: {defaults.error.message}</p><Button onClick={()=>defaults.refetch()}>Reintentar</Button></main>:<BusinessList key={authState.user.id} modeSwitch={modeSwitch} userId={authState.user.id} userEmail={authState.user.email} admin={authState.user.role==='admin'} defaults={defaults.data!} groups={groupsQuery.data?resolveBusinessColumnGroups(groupsQuery.data.groups):[]} groupsResolved={groupsQuery.isSuccess&&!!groupsQuery.data}/>}</>;
}
function BusinessList({modeSwitch,userId,userEmail,admin,defaults,groups,groupsResolved}:{modeSwitch:React.ReactNode;userId:number;userEmail:string;admin:boolean;defaults:Awaited<ReturnType<typeof getBusinessListDefaults>>;groups:BusinessColumnGroup[];groupsResolved:boolean}){
 const BUSINESS_COLUMNS=[...NORMAL_BUSINESS_COLUMNS,...groups.map(group=>({key:'group:'+group.id,label:group.name}))];
 const [retryLoading,setRetryLoading]=useState(false);const retryLock=useRef(false);
 const navigate=useNavigate(),qc=useQueryClient();const [searchParams,setSearchParams]=useSearchParams();const [duplicatesOpen,setDuplicatesOpen]=useState(false);
 const persistPrunedPreferences=useRef(false),lastPrunedPreferenceWrite=useRef<string|null>(null),lastSavedPreferenceSnapshot=useRef<string|null>(null);
 const [initial]=useState(()=>{const personal=readPersonalPreferences(userId),storedValue=readBusinessViewSelection(userId),stored=storedValue?(groupsResolved?{...storedValue,baseline:pruneDeletedGroupPreferences(storedValue.baseline,groups)}:storedValue):null,marker=readSellerDefaultMarker(userId),team=defaults.defaults?{...defaults.defaults,preferences:groupsResolved?pruneDeletedGroupPreferences(defaults.defaults.preferences,groups):defaults.defaults.preferences,systemViews:groupsResolved?defaults.defaults.systemViews?.map(view=>{const parsed=listPreferencesSchema.safeParse(view.preferences);return parsed.success?{...view,preferences:pruneDeletedGroupPreferences(parsed.data,groups)}:view;}):defaults.defaults.systemViews}:undefined,systemViews=team?.systemViews,rawBase=personal?.preferences??initialPreferences(team,window.innerWidth<768),base=groupsResolved?pruneDeletedGroupPreferences(rawBase,groups):rawBase,context=personal?.context??{page:1,scrollY:0,scrollX:0} as ListContext;
  if(personal&&groupsResolved)persistPrunedPreferences.current=true;if(stored&&groupsResolved)saveBusinessViewSelection(userId,stored);
  const seller=sellerDefaultSelection({admin,hasSelection:!!stored,hasMarker:marker,base,systemViews,email:userEmail});if(!admin&&!marker)writeSellerDefaultMarker(userId);
  if(seller)return {preferences:seller.preferences,context,defaultSelection:seller.selection};
  const fresh=personal?refreshDateViewSelection({selection:stored,preferences:base,email:userEmail}):null;if(fresh)saveBusinessViewSelection(userId,fresh.selection);
  return {preferences:fresh?.preferences??base,context,defaultSelection:null};});
 const [prefs,setPrefs]=useState(()=>availableListPreferences(initial.preferences)),[page,setPage]=useState(initial.context.page),[viewport,setViewport]=useState(window.innerWidth),[containerWidth,setContainerWidth]=useState(window.innerWidth);
 const resolvedSystemViews=defaults.defaults?.systemViews?.map(view=>{if(!groupsResolved)return view;const parsed=listPreferencesSchema.safeParse(view.preferences);return parsed.success?{...view,preferences:pruneDeletedGroupPreferences(parsed.data,groups)}:view;});
 const viewSelection=useBusinessViewSelection(userId,prefs,resolvedSystemViews,initial.defaultSelection,groupsResolved);
 useEffect(()=>{if(!groupsResolved)return;const next=pruneDeletedGroupPreferences(prefs,groups);if(JSON.stringify(next)!==JSON.stringify(prefs)){persistPrunedPreferences.current=true;setPrefs(next);}const active=viewSelection.active;if(active){const baseline=pruneDeletedGroupPreferences(active.baseline,groups);if(JSON.stringify(baseline)!==JSON.stringify(active.baseline))viewSelection.select(active.kind,active.id,active.name,baseline);}},[groupsResolved,groups]);
 const visibleAppliedFilters=viewSelection.active?manualViewFilterDelta(prefs,viewSelection.active.baseline):{filters:prefs.filters,visibleRuleIndexes:undefined,query:prefs.query,extraLabels:[],legacyFilters:prefs.legacyFilters};
 const [tableEpoch,setTableEpoch]=useState(0);const resultsBar=useRef<HTMLDivElement>(null);const [stickyHeader,setStickyHeader]=useState(false);
 const [saveViewOpen,setSaveViewOpen]=useState(false);
 // Smoke 3 m10: between 768 and 1279 px the saved-views row folds behind a toggle so the table stays above the fold. Filters and
 // their applied badges never fold (CI 47028156384: users edit those badges at 1024).
 const [controlsOpen,setControlsOpen]=useState(()=>typeof window==='undefined'||!isFoldingWidth(window.innerWidth));
 const [note,setNote]=useState<NoteTarget|null>(null);const [restoreTick,setRestoreTick]=useState(0),restoreWait=useRef(0);const [importOpen,setImportOpen]=useState(false),[filterOpen,setFilterOpen]=useState(false),[selected,setSelected]=useState<string[]>([]),[fullscreen,setFullscreen]=useState(false),[storageError,setStorageError]=useState(false);
 // Spec 98 §17: «Buscar o crear en el CRM» from the user script panels. The search is applied and the creation prefill kept for the empty state; the params leave the URL so a reload does not repeat it.
 const [searchOrCreate,setSearchOrCreate]=useState<SearchOrCreate|null>(null);
 /** «Agregar negocio» lives on its own page (T-306); a search-or-create prefill travels as query params. */
 const addBusiness=(prefill?:BusinessPrefill)=>navigate('/accounts/new'+(prefill?'?'+new URLSearchParams(Object.entries(prefill).filter((entry):entry is [string,string]=>!!entry[1])).toString():''));
 useEffect(()=>{const found=readSearchOrCreate(searchParams);if(!found)return;setSearchOrCreate(found.prefill?found:null);restore.current=null;lastAnchor.current=undefined;setPrefs(previous=>{const next={...previous,query:found.query};return availableListPreferences(groupsResolved?pruneDeletedGroupPreferences(next,groups):next);});setSelected([]);lastContext.current={page:1,scrollY:0,scrollX:0};setPage(1);const next=new URLSearchParams(searchParams);for(const key of SEARCH_OR_CREATE_PARAMS)next.delete(key);setSearchParams(next,{replace:true});},[searchParams,setSearchParams,groupsResolved,groups]);
 useEffect(()=>{const tool=searchParams.get('adminTool');if(!tool)return;if(admin){if(tool==='import')setImportOpen(true);if(tool==='duplicates')setDuplicatesOpen(true);}const next=new URLSearchParams(searchParams);next.delete('adminTool');setSearchParams(next,{replace:true});},[admin,searchParams,setSearchParams]);
 const scroll=useRef<HTMLDivElement>(null),sentinel=useRef<HTMLDivElement>(null),restore=useRef<ListContext|null>(initial.context),lastAnchor=useRef(initial.context.anchorId),lastContext=useRef(initial.context);
 const resultsFrame=useRef<HTMLDivElement>(null),fullscreenButton=useRef<HTMLButtonElement>(null),horizontalPosition=useRef(initial.context.scrollX);
 const tableObserver=useRef<ResizeObserver|null>(null),captureRef=useRef<()=>boolean>(()=>true),detachTableScroll=useRef<()=>void>(()=>{});
 // Smoke 3 M3: scrolling inside the table container (not the window) also keeps the restore context current.
 const attachTable=React.useCallback((node:HTMLDivElement|null)=>{tableObserver.current?.disconnect();detachTableScroll.current();detachTableScroll.current=()=>{};scroll.current=node;if(!node)return;{let frame=0;const onScroll=()=>{if(!restore.current&&!frame)frame=requestAnimationFrame(()=>{frame=0;captureRef.current();});};node.addEventListener('scroll',onScroll,{passive:true});detachTableScroll.current=()=>{cancelAnimationFrame(frame);node.removeEventListener('scroll',onScroll);};}setTableEpoch(v=>v+1);const position=horizontalPosition.current;node.scrollLeft=position;requestAnimationFrame(()=>{if(scroll.current===node)node.scrollLeft=position;});tableObserver.current=new ResizeObserver(()=>setContainerWidth(node.clientWidth));tableObserver.current.observe(node);},[]);
 // Smoke 2: the table ends at the viewport bottom and scrolls inside, so its horizontal scrollbar is always on screen.
 useViewportFill({element:scroll.current,enabled:prefs.presentation==='table'&&!fullscreen});
 const state=useRef({prefs,page,fullscreen});state.current={prefs,page,fullscreen};
 const resizing=useRef<{key:string;startX:number;width:number;pointerId:number}|null>(null);
 const minWidth=(key:string)=>key==='actions'?ACTIONS_MIN_WIDTH:key.startsWith('group:')?180:100,columnWidth=(key:string)=>columnWidthFor(prefs.widths,key);
 const resizeColumn=(key:string,width:number)=>setPrefs(previous=>({...previous,widths:{...previous.widths,[key]:Math.max(minWidth(key),Math.min(600,Math.round(width)))}}));

 const query=useDebounce(prefs.query,300);
 const effectiveSortBy=resolveBusinessColumnSort(prefs.sortBy,groupsResolved?groups:[]);
 const headerSortBy=groupsResolved&&prefs.sortBy.startsWith('group:')&&groups.some(group=>'group:'+group.id===prefs.sortBy)&&prefs.columns.includes(prefs.sortBy)?prefs.sortBy:effectiveSortBy;
 const request={...prefs.legacyFilters,entity:'business' as const,q:query,filterGroups:prefs.filters,sortBy:effectiveSortBy as Parameters<typeof getLeads>[0]['sortBy'],sortDir:prefs.sortDir,pageSize:prefs.pageSize};
 const resultKey=['leads','business-list',userId,request,prefs.loadMode,prefs.loadMode==='pages'?page:0];
 const requestSignature=JSON.stringify(resultKey);const settledRequest=useRef(requestSignature);
 const results=useInfiniteQuery({queryKey:resultKey,initialPageParam:prefs.loadMode==='pages'?page:1,queryFn:({pageParam})=>getLeads({...request,page:pageParam,anchorAccountId:prefs.loadMode==='pages'||pageParam===1?restore.current?.anchorId:undefined,alignAnchorPage:prefs.loadMode==='pages'&&!!restore.current?.anchorId}),getNextPageParam:(last)=>last.page*last.pageSize<last.total?last.page+1:undefined,meta:LIVE_MANUAL_WHEN_PAGED});
 const livePending=useLivePendingRefresh(resultKey);const [liveRefreshing,setLiveRefreshing]=useState(false);const liveRefreshLock=useRef(false);
 const settings=useQuery({queryKey:['settings'],queryFn:getSettings});
 const rows=results.data?.pages.flatMap(p=>p.rows)??[],total=results.data?.pages[0]?.total??0;
 useEffect(()=>{if(!results.isFetching)settledRequest.current=requestSignature;},[requestSignature,results.isFetching]);
 const busy=results.isPending||query!==prefs.query||((retryLoading||liveRefreshing||settledRequest.current!==requestSignature)&&results.isFetching&&!results.isFetchingNextPage);
 const refreshLiveChanges=async()=>{if(liveRefreshLock.current)return;liveRefreshLock.current=true;setLiveRefreshing(true);livePending.clear();try{await results.refetch();}finally{liveRefreshLock.current=false;setLiveRefreshing(false);}};
 const retryResults=async()=>{if(retryLock.current)return;retryLock.current=true;setRetryLoading(true);try{if(results.isFetchNextPageError)await results.fetchNextPage();else await results.refetch();}finally{retryLock.current=false;setRetryLoading(false);}};
 const persistPreferences=(preferences:ListPreferences,context:ListContext)=>{const snapshot=JSON.stringify({preferences,context});if(lastSavedPreferenceSnapshot.current===snapshot)return true;const ok=savePersonalPreferences(userId,preferences,context);if(ok)lastSavedPreferenceSnapshot.current=snapshot;return ok;};
 const capture=()=>{const {prefs,page,fullscreen}=state.current;if(fullscreen){const ok=persistPreferences(prefs,{...lastContext.current,page,anchorId:lastAnchor.current??lastContext.current.anchorId,scrollX:scroll.current?.scrollLeft??horizontalPosition.current});setStorageError(!ok);return ok;}const anchors=Array.from(document.querySelectorAll<HTMLElement>('[data-business-id]'));if(!anchors.length){const ok=persistPreferences(prefs,{...lastContext.current,page});setStorageError(!ok);return ok;}
  // Review of ac1001ca: when the table container is the scroller, keep its scrollTop and measure the anchor from its top edge.
  const box=prefs.presentation==='table'&&isHeightLimited({element:scroll.current,wide:window.matchMedia(TABLE_SCROLL_MEDIA).matches})?scroll.current:null,top=box?box.getBoundingClientRect().top:0;
  const picked=pickAnchor({anchors,rect:e=>e.getBoundingClientRect(),top}),opened=lastAnchor.current?document.querySelector<HTMLElement>(`[data-business-id="${lastAnchor.current}"]`):null;
  const context={page,scrollY:window.scrollY,scrollX:scroll.current?.scrollLeft??0,...(box?{scrollTop:box.scrollTop}:{}),anchorId:lastAnchor.current??picked?.anchor.dataset.businessId,anchorOffset:lastAnchor.current?(opened?opened.getBoundingClientRect().top-top:undefined):picked?.offset};lastContext.current=context;const ok=persistPreferences(prefs,context);setStorageError(!ok);return ok;};
 captureRef.current=capture;
 useEffect(()=>{const resize=()=>setViewport(window.innerWidth);window.addEventListener('resize',resize);window.addEventListener('pagehide',capture);let frame=0;const onScroll=()=>{if(!restore.current&&!frame)frame=requestAnimationFrame(()=>{frame=0;capture();});};window.addEventListener('scroll',onScroll,{passive:true});return()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',onScroll);capture();window.removeEventListener('resize',resize);window.removeEventListener('pagehide',capture);};},[userId]);
 useEffect(()=>{if(!restore.current){const context=restoredListContext(lastContext.current,page),snapshot=JSON.stringify({preferences:prefs,context});if(lastPrunedPreferenceWrite.current===snapshot)return;if(lastPrunedPreferenceWrite.current)lastPrunedPreferenceWrite.current=null;if(groupsResolved&&JSON.stringify(pruneDeletedGroupPreferences(prefs,groups))!==JSON.stringify(prefs))return;persistPrunedPreferences.current=false;capture();}},[prefs,page,groupsResolved,groups]);
 useLayoutEffect(()=>{
  if(prefs.loadMode!=='pages'||busy||results.error||!results.data)return;
  const lastPage=Math.min(results.data.pages[0].page,Math.max(1,Math.ceil(total/prefs.pageSize)));
  if(page!==lastPage){if(restore.current)restore.current={...restore.current,page:lastPage};setPage(lastPage);}
 },[prefs.loadMode,prefs.pageSize,busy,results.error,results.data,page,total]);
 // Leaving before the lazy business page loads only hides this list inside the route Suspense; a shell link back
 // reveals the same instance instead of remounting it. Hiding runs layout cleanups and revealing re-runs layout
 // effects, so re-arm the restore here to scroll and focus the opened business again.
 useLayoutEffect(()=>()=>{restore.current=lastContext.current;restoreWait.current=0;},[]);
 useLayoutEffect(()=>{
  const target=restore.current;if(!target||busy||!results.data)return;
  if(prefs.loadMode==='pages'&&(page!==target.page||results.data.pages[0].page!==target.page))return;
  if(prefs.loadMode==='continuous'&&results.data.pages[0].anchorPage)target.page=results.data.pages[0].anchorPage;
  if(prefs.loadMode==='continuous'&&results.data.pages.at(-1)!.page<target.page&&results.hasNextPage){if(!results.isFetchingNextPage)void results.fetchNextPage();return;}
  const box=scroll.current;
  // Smoke 3 M3: the table only scrolls inside once `useViewportFill` limits its height (next frame); restoring before that clamps scrollTop to 0.
  if(target.scrollTop!==undefined&&box&&!box.style.getPropertyValue('--viewport-fill-height')&&restoreWait.current<30){
   restoreWait.current+=1;
   const frame=requestAnimationFrame(()=>{if(restore.current===target)setRestoreTick(tick=>tick+1);});
   return()=>cancelAnimationFrame(frame);
  }
  const anchor=target.anchorId?document.querySelector<HTMLElement>(`[data-business-id="${target.anchorId}"]`):null;
  if(target.scrollTop!==undefined&&box){
   // Saved inside the table container: restore its own scroll, then line the anchor up with its saved offset from the container top.
   window.scrollTo(0,target.scrollY);box.scrollLeft=target.scrollX;box.scrollTop=target.scrollTop;
   if(anchor&&box.contains(anchor))box.scrollTop+=anchor.getBoundingClientRect().top-box.getBoundingClientRect().top-(target.anchorOffset??0);
  }else{window.scrollTo(0,anchor?window.scrollY+anchor.getBoundingClientRect().top-(target.anchorOffset??0):target.scrollY);if(box)box.scrollLeft=target.scrollX;if(anchor&&box?.contains(anchor))anchor.scrollIntoView?.({block:'center'});}
  if(anchor)anchor.querySelector<HTMLElement>('a[data-business-open],a.'+styles.businessName+',button[data-business-open]')?.focus({preventScroll:true});
  if(persistPrunedPreferences.current){persistPrunedPreferences.current=false;const context=restoredListContext(lastContext.current,target.page);lastContext.current=context;lastPrunedPreferenceWrite.current=JSON.stringify({preferences:prefs,context});persistPreferences(prefs,context);}
  restore.current=null;restoreWait.current=0;
 },[busy,results.data,results.isFetchingNextPage,prefs.loadMode,restoreTick]);
 useEffect(()=>{if(prefs.loadMode!=='continuous'||busy||restore.current||results.error||results.isFetching||!results.hasNextPage)return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)&&!results.isFetchingNextPage)void results.fetchNextPage();},{root:prefs.presentation==='table'?observerRoot({element:scroll.current,wide:window.matchMedia(TABLE_SCROLL_MEDIA).matches}):fullscreen?resultsFrame.current?.querySelector<HTMLElement>('[aria-label="Resultados de negocios"]'):null,rootMargin:'150px'});if(sentinel.current)observer.observe(sentinel.current);return()=>observer.disconnect();},[prefs.loadMode,busy,results.hasNextPage,results.isFetchingNextPage,results.isFetching,results.data,results.error,fullscreen,prefs.presentation,tableEpoch]);
 useEffect(()=>{if(prefs.loadMode==='continuous'&&results.data&&!restore.current)setPage(results.data.pages.at(-1)!.page);},[results.data,prefs.loadMode]);
 const change=(next:ListPreferences,reset=false)=>{restore.current=null;lastAnchor.current=undefined;setPrefs(availableListPreferences(groupsResolved?pruneDeletedGroupPreferences(next,groups):next));if(reset){setSelected([]);lastContext.current={page:1,scrollY:0,scrollX:0};setPage(1);}};
 /** Opens the preview, or (record) remembers the business as the restore anchor before its name link navigates to the record. */
 const open=useCallbackRef((row:Row,focus?:HTMLElement|null,record?:boolean)=>{if(record){lastAnchor.current=String(row.accountId);capture();return;}lastAnchor.current=String(row.accountId);capture();navigate('/accounts/'+row.accountId);});
 const toggleSelected=React.useCallback((id:string)=>setSelected(v=>v.includes(id)?v.filter(item=>item!==id):[...v,id]),[]);
 const fields:FilterFieldDefinition[]=BUSINESS_FILTER_COLUMNS.map(c=>({key:c.key as FilterFieldDefinition['key'],label:c.label,kind:['fechaCreacion','fechaUltimoContacto','fechaProximaAccion','createdAt','updatedAt'].includes(c.key)?'date':c.key==='id'?'number':['businessStatus','tipo','subtipo'].includes(c.key)?'category':c.key==='notes'?'notes':'text'}));
 for(const field of fields){if(USER_FILTER_FIELDS.has(field.key)){field.kind='category';field.options=[{value:CURRENT_USER_FILTER_VALUE,label:'Usuario autenticado'},...(settings.data?.users.map(u=>({value:u.email,label:u.displayName||u.email}))??[])];}if(field.key==='ciudad'){field.kind='category';field.options=settings.data?.cities.map(c=>({value:c.name,label:c.name}))??[];}}
 for(const field of fields){const choices=field.key==='businessStatus'?Object.entries(businessStatusLabels).map(([value,label])=>({value,label})):field.key==='tipo'?settings.data?.types:field.key==='subtipo'?settings.data?.subtypes.map(v=>v.name):undefined;if(choices){field.kind='category';field.options=choices.map(v=>typeof v==='string'?{value:v,label:v}:v);}}
 const toggleFullscreen=(open:boolean)=>{horizontalPosition.current=scroll.current?.scrollLeft??horizontalPosition.current;if(open)capture();setFullscreen(open);};
 // Rows are memoized: keep pins, columns and users referentially stable while their content is unchanged.
 const visibleColumns=groupsResolved?prefs.columns.filter(key=>!key.startsWith('group:')||groups.some(group=>'group:'+group.id===key)):prefs.columns.filter(key=>!key.startsWith('group:'));
 const visualPreferences={...prefs,columns:visibleColumns,widths:Object.fromEntries(Object.entries(prefs.widths).filter(([key])=>!key.startsWith('group:')||visibleColumns.includes(key))),pins:Object.fromEntries(Object.entries(prefs.pins).filter(([key])=>!key.startsWith('group:')||visibleColumns.includes(key)))};
 const currentPins=effectivePins(visualPreferences,Math.min(viewport,containerWidth)),pinsKey=JSON.stringify(currentPins);const pins=React.useMemo(()=>currentPins,[pinsKey]);const columns=React.useMemo(()=>visibleColumns,[visibleColumns.join('\n')]);const users=settings.data?.users;
 const pinnedStyle=(key:string)=>pinnedStyleFor(pins,key),columnClass=(key:string)=>columnClassFor(pins,key);
 const hasFilters=Boolean(prefs.query.trim()||prefs.filters.length||(prefs.legacyFilters&&legacyFilterLabels(prefs.legacyFilters).length));
 // Spec 98 §17: «Crear negocio con este…» only when the search alone found nothing; active filters (a saved or default view) could be hiding the business.
 const onlySearch=!prefs.filters.length&&!(prefs.legacyFilters&&legacyFilterLabels(prefs.legacyFilters).length);
 const renderRows=busy?[]:rows;
 const selectableIds=rows.filter(row=>row.canModify!==false).map(row=>String(row.accountId));
 const tableHeader=(floating=false)=>(<thead aria-hidden={floating?undefined:stickyHeader||undefined}><tr><th scope="col" className={columnClass('selection')} style={pinnedStyle('selection')}><Checkbox className={styles.squareCheckbox} indeterminate={selected.length>0&&!selectableIds.every(id=>selected.includes(id))}  aria-label={selected.length?'Deseleccionar todos':'Seleccionar todos los negocios cargados'} disabled={busy||!selectableIds.length} checked={selectableIds.length>0&&selectableIds.every(id=>selected.includes(id))} onChange={()=>setSelected(selected.length?[]:selectableIds)}/></th>{visibleColumns.map(k=><th key={k} className={columnClass(k)} style={pinnedStyle(k)} scope="col" aria-sort={k==='actions'?undefined:headerSortBy===k?(prefs.sortDir==='asc'?'ascending':'descending'):'none'}><>{k==='actions'?<span className={styles.headerLabel}>{BUSINESS_COLUMNS.find(c=>c.key===k)!.label}</span>:<Button size="sm" variant="ghost" onClick={()=>change({...prefs,sortBy:k as ListPreferences['sortBy'],sortDir:headerSortBy===k&&prefs.sortDir==='asc'?'desc':'asc'},true)}><span className={styles.headerLabel}>{BUSINESS_COLUMNS.find(c=>c.key===k)!.label}</span>{headerSortBy===k?(prefs.sortDir==='asc'?<ArrowUp size={14} aria-hidden="true"/>:<ArrowDown size={14} aria-hidden="true"/>):<ArrowUpDown size={13} className={styles.sortHint} aria-hidden="true"/>}</Button>}</><div className={styles.resizeHandle} role="separator" tabIndex={0} aria-label={'Cambiar ancho de '+BUSINESS_COLUMNS.find(c=>c.key===k)!.label} aria-orientation="vertical" aria-valuemin={minWidth(k)} aria-valuemax={600} aria-valuenow={columnWidth(k)} onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();resizing.current={key:k,startX:e.clientX,width:columnWidth(k),pointerId:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{const drag=resizing.current;if(drag?.key===k&&drag.pointerId===e.pointerId)resizeColumn(k,drag.width+e.clientX-drag.startX);}} onPointerUp={()=>{resizing.current=null;}} onPointerCancel={()=>{resizing.current=null;}} onLostPointerCapture={()=>{resizing.current=null;}} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();resizeColumn(k,e.key==='Home'?minWidth(k):e.key==='End'?600:columnWidth(k)+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?50:10));}}}/></th>)}</tr></thead>);
 const loadControls=(BUSINESS_PAGINATION_CONTROLS_ENABLED&&prefs.loadMode==='pages'?<nav aria-label="Paginación de negocios" className={styles.pagination}><Button variant="outline" disabled={page<=1||busy} disabledReason={(busy) ? "La operación está en curso. Esperá a que termine para continuar." : "Ya estás en la primera página."} onClick={()=>{lastAnchor.current=undefined;setPage(p=>p-1);}}>Anterior</Button><span>Página {page} de {Math.max(1,Math.ceil(total/prefs.pageSize))}</span><Button variant="outline" disabled={page*prefs.pageSize>=total||busy} disabledReason={(busy) ? "La operación está en curso. Esperá a que termine para continuar." : "Ya estás en la última página."} onClick={()=>{lastAnchor.current=undefined;setPage(p=>p+1);}}>Siguiente</Button></nav>:<div ref={sentinel} className={styles.pagination}>{/* Smoke 3 C8: nothing more to load → no disabled button next to «No hay más resultados». */}{results.hasNextPage&&<Button variant="outline" disabled={results.isFetching||busy} disabledReason={(results.isFetching || busy) ? "La operación está en curso. Esperá a que termine para continuar." : "No hay más negocios para cargar."} onClick={()=>results.fetchNextPage()}>{results.isFetchingNextPage?'Cargando más negocios…':'Cargar más'}</Button>}</div>);
 const skeletons=Array.from({length:prefs.pageSize},(_,i)=>i);
 // Placeholder shapes follow the real cells: a checkbox, a two-line name, three action buttons, text elsewhere.
 const skeletonCell=(k:string)=>k==='selection'?<Skeleton className={styles.skeletonCheck}/>:k==='actions'?<div className={styles.skeletonActions}><Skeleton className={styles.skeletonButton}/><Skeleton className={styles.skeletonButton}/><Skeleton className={styles.skeletonDot}/></div>:k==='nombre'?<><Skeleton className={styles.skeletonName}/><Skeleton className={styles.skeletonSub}/></>:<Skeleton className={styles.skeleton}/>;
 return <NoteContext.Provider value={row=>setNote({id:String(row.accountId),code:row.code,name:row.nombre})}><main className={styles.shell}>
 <PageHeader eyebrow="MODO AVANZADO" title={VOCAB.myBusinesses} description="Modo avanzado · filtros, columnas y orden a medida." topic="businesses" actions={<>{modeSwitch}<Button onClick={()=>addBusiness()}><Plus size={17} aria-hidden="true"/>{VOCAB.addBusiness}</Button></>}/>
 {!admin&&<p className={styles.lockedScope}><span className={styles.lockedChip}>Responsable: vos (fijo)</span>Ves solo los negocios a tu nombre, también los que tienen un pedido de ayuda al admin; los que le pasaste al admin ya no aparecen. Los filtros se suman a esta condición.</p>}
 {storageError&&<p role="alert">No pude guardar las preferencias en este navegador. Podés seguir trabajando, pero al volver podrían perderse.</p>}
 <section className={styles.listControls} aria-label="Búsqueda y presentación de negocios">
   <div className={styles.searchRow}>
   <div className={styles.searchBox}><Search size={18} aria-hidden="true"/><Input aria-label="Buscar negocios" value={prefs.query} onChange={e=>change({...prefs,query:e.target.value},true)} placeholder="Buscar negocios…"/>{prefs.query&&<Button size="icon-sm" variant="ghost" aria-label="Borrar búsqueda" onClick={()=>change({...prefs,query:''},true)}><X size={16} aria-hidden="true"/></Button>}</div>
   <Button variant="outline" onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={16} aria-hidden="true"/>{hasFilters?'Editar filtros':'Filtrar negocios'}</Button>
   {isFoldingWidth(viewport)&&<Button variant="ghost" aria-expanded={controlsOpen} aria-controls="business-list-more-controls" onClick={()=>setControlsOpen(open=>!open)}>{controlsOpen?'Ocultar vistas':`Vistas${viewSelection.active?' · 1 activa':''}`}</Button>}
   <BusinessQuickFilters groups={prefs.filters} fields={fields} onChange={filters=>change({...prefs,filters},true)}/>
  </div>
  {/* Review of bc0f83ee: BusinessListTools also renders the bulk bar, so this row never folds while rows are selected. */}
  <div id="business-list-more-controls" className={`${styles.viewsRow} ${!isFoldingWidth(viewport)||controlsOpen||selected.length>0?'':styles.folded}`}><BusinessListTools saveDialog={saveViewOpen} onSaveDialogChange={setSaveViewOpen} onReset={()=>{viewSelection.clear();change(initialPreferences(defaults.defaults??undefined,viewport<768),true);}} userId={userId} systemViews={resolveSystemViews(defaults.defaults?.systemViews)} groups={groups} groupsResolved={groupsResolved} admin={admin} prefs={prefs} fields={fields} onChange={p=>change(p,true)} selected={selected} onClear={()=>setSelected([])} duplicatesOpen={duplicatesOpen} onDuplicatesOpenChange={setDuplicatesOpen} userEmail={userEmail} activeView={viewSelection.active} viewModified={viewSelection.dirty} onViewSelect={viewSelection.select} onViewSaved={viewSelection.saved}/>
   {(defaults.defaults?.presets.length??0)>0&&<label className={styles.compactField}><span>Filtros preestablecidos</span><NativeSelect value="" onChange={e=>{const preset=defaults.defaults!.presets.find(p=>p.id===e.target.value);if(preset)change({...prefs,filters:preset.filters,query:preset.query??'',legacyFilters:undefined},true);}}><option value="">Elegir un filtro…</option>{defaults.defaults!.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></label>}
  </div>
  <div className={styles.appliedFilters} aria-label="Filtros aplicados"><FilterLegend groups={prefs.filters} search={prefs.query} displaySearch={visibleAppliedFilters.query} visibleRuleIndexes={viewSelection.active?visibleAppliedFilters.visibleRuleIndexes:undefined} fields={fields} extraLabels={viewSelection.active?visibleAppliedFilters.extraLabels:prefs.legacyFilters?legacyFilterLabels(prefs.legacyFilters):[]} status={viewSelection.active&&<span className={styles.activeViewStatus} role="status" title={viewSelection.active.name}>Vista: <strong>{viewSelection.active.name}</strong></span>} hideClear={!!viewSelection.active} emptyLabel={viewSelection.active?'Sin filtros agregados manualmente':'Sin filtros aplicados'} compact onChange={(filters,query)=>change({...prefs,filters,query},true)} onEdit={()=>setFilterOpen(true)} onClear={()=>change({...prefs,query:'',filters:[],legacyFilters:undefined},true)} actions={<Button size="sm" variant="ghost" disabled={!!viewSelection.active&&!viewSelection.dirty} disabledReason={"Guardá o descartá los cambios pendientes antes de continuar."} onClick={()=>setSaveViewOpen(true)}><Plus size={15} aria-hidden="true"/>{viewSelection.active?.kind==='personal'?'Guardar vista':'Guardar como vista'}</Button>}/></div>
  {viewSelection.storageError&&<p role="alert">No pude conservar la vista activa en este navegador.</p>}
 </section>
 <Dialog open={fullscreen} onOpenChange={toggleFullscreen}><DialogContent fullScreen inline={!fullscreen} showCloseButton={false} ref={resultsFrame} className={fullscreen?styles.fullscreenResults:styles.resultsFrame} aria-describedby={undefined} onOpenAutoFocus={event=>{event.preventDefault();fullscreenButton.current?.focus();}} onCloseAutoFocus={event=>{event.preventDefault();requestAnimationFrame(()=>fullscreenButton.current?.focus({preventScroll:true}));}}>
 {fullscreen&&<DialogTitle className={styles.screenReaderOnly}>Resultados de negocios en pantalla completa</DialogTitle>}
 <div ref={resultsBar} className={styles.resultsBar}>
 {(()=>{const statusText=busy?'Cargando negocios…':`${results.isFetchingNextPage?'Cargando más negocios… · ':''}${rows.length} de ${total} ${pluralWord(total,'negocio cargado','negocios cargados')}${!busy&&prefs.loadMode==='continuous'&&!results.hasNextPage?' · No hay más resultados':''}`;
 // Smoke 3 m10: between 768 and 1279 px the line is cut with an ellipsis; the title keeps the whole text.
 return <p role="status" aria-live="polite" className={styles.status} title={statusText}>{statusText}</p>;})()}
 {livePending.pending&&!busy&&<Button size="sm" variant="secondary" className={styles.liveChanges} title="Hay cambios nuevos en los negocios de este listado. Actualizá para verlos." onClick={()=>void refreshLiveChanges()}><RefreshCw size={14} aria-hidden="true"/>Hay cambios · Actualizar</Button>}
 <div className={styles.controlRow}>
   <div className={styles.presentation} role="group" aria-label="Presentación del listado"><Button size="sm" variant="ghost" aria-pressed={prefs.presentation==='table'} onClick={()=>change({...prefs,presentation:'table'})}><Table2 size={16} aria-hidden="true"/>Tabla</Button><Button size="sm" variant="ghost" aria-pressed={prefs.presentation==='grid'} onClick={()=>change({...prefs,presentation:'grid'})}><LayoutGrid size={16} aria-hidden="true"/>Grilla</Button></div>
   <BusinessListOptions value={prefs} onChange={v=>change(v)}/>
   {BUSINESS_RESULTS_CONTROL_ENABLED&&<label className={styles.compactField}><span>Resultados</span><NativeSelect aria-label="Resultados por lote" value={prefs.pageSize} onChange={e=>change({...prefs,pageSize:Number(e.target.value)},true)}>{Array.from(new Set([10,25,50,100,prefs.pageSize])).sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n}</option>)}</NativeSelect></label>}
   {BUSINESS_PAGINATION_CONTROLS_ENABLED&&<label className={styles.compactField}><span>Forma de carga</span><NativeSelect value={prefs.loadMode} onChange={e=>change({...prefs,loadMode:e.target.value as ListPreferences['loadMode']},true)}><option value="pages">Paginación</option><option value="continuous">Carga continua</option></NativeSelect></label>}
   <Button ref={fullscreenButton} data-autofocus={fullscreen || undefined} size="sm" variant="ghost" className={styles.fullscreen} aria-label={fullscreen?'Salir de pantalla completa':'Pantalla completa'} onClick={()=>toggleFullscreen(!fullscreen)}>{fullscreen?<Minimize2 size={17} aria-hidden="true"/>:<Maximize2 size={17} aria-hidden="true"/>}<span>{fullscreen?'Salir':'Pantalla completa'}</span></Button>
 </div></div>
 {results.error&&<div className={styles.error} role="alert">No pude cargar los negocios: {results.error.message} <Button disabled={results.isFetching} disabledReason="La operación está en curso. Esperá a que termine para continuar." onClick={retryResults}>Reintentar</Button></div>}
 <BusinessStickyHeader enabled={false} tableViewport={scroll} toolbar={resultsBar} onVisibleChange={setStickyHeader}><Table className={styles.table} style={{width:visibleColumns.reduce((sum,k)=>sum+columnWidth(k),44),minWidth:'100%'}}><colgroup><col style={{width:44}}/>{visibleColumns.map(k=><col key={k} style={{width:columnWidth(k)}}/>)}</colgroup>{tableHeader(true)}</Table></BusinessStickyHeader>
 <section className={styles.resultsSection} aria-label="Resultados de negocios" aria-busy={busy||results.isFetchingNextPage}>
 {prefs.presentation==='grid'?containerWidth>0&&containerWidth<=600&&!busy?<div className={styles.phoneGroups}>{groupBusinessRows(renderRows).map(group=><section key={group.label}><h2>{group.label}</h2><SimpleGrid minColWidth="min(100%, 300px)" autoFlow="auto-fit" spacing={12}>{group.rows.map(row=><BusinessGridCard key={row.accountId} row={row} columns={columns} groups={groups} selected={selected.includes(String(row.accountId))} admin={admin} users={users} onToggle={toggleSelected} onOpen={open}/>)}</SimpleGrid></section>)}</div>:<SimpleGrid minColWidth="min(100%, 300px)" autoFlow="auto-fit" spacing={16} className={styles.grid}>{busy?skeletons.map(i=><BusinessCardSkeleton key={i} columns={visibleColumns}/>):renderRows.map(row=><BusinessGridCard key={row.accountId} row={row} columns={columns} groups={groups} selected={selected.includes(String(row.accountId))} admin={admin} users={users} onToggle={toggleSelected} onOpen={open}/>)}{results.isFetchingNextPage&&skeletons.map(i=><BusinessCardSkeleton key={'next'+i} columns={visibleColumns}/>)}</SimpleGrid>:<div ref={attachTable} className={styles.scroll} onScroll={()=>capture()}><Table className={styles.table} style={{width:visibleColumns.reduce((sum,k)=>sum+columnWidth(k),44),minWidth:'100%'}}><colgroup><col style={{width:44}}/>{visibleColumns.map(k=><col key={k} style={{width:columnWidth(k)}}/>)}</colgroup>{tableHeader()}<tbody>{busy?skeletons.map(i=><tr key={i} aria-hidden="true">{['selection',...visibleColumns].map(k=><td key={k} className={columnClass(k)} style={pinnedStyle(k)}>{skeletonCell(k)}</td>)}</tr>):renderRows.map(row=><BusinessTableRow key={row.accountId} row={row} columns={columns} groups={groups} pins={pins} selected={selected.includes(String(row.accountId))} admin={admin} users={users} onToggle={toggleSelected} onOpen={open}/>)}{results.isFetchingNextPage&&skeletons.map(i=><tr key={'next'+i} aria-hidden="true">{['selection',...visibleColumns].map(k=><td key={k} className={columnClass(k)} style={pinnedStyle(k)}>{skeletonCell(k)}</td>)}</tr>)}</tbody></Table>{loadControls}</div>}
 {fullscreen&&prefs.presentation==='grid'&&loadControls}
 </section>
 {!busy&&(!results.error||!!results.data)&&rows.length===0&&<section className={styles.panel}><h2>{hasFilters?'Sin resultados por los filtros actuales':'Sin negocios cargados'}</h2><p>{hasFilters?'Revisá la búsqueda y los filtros.':'Un negocio es el establecimiento al que le querés ofrecer algo, por ejemplo «Hostería Los Sauces, Colón». Cargá el primero para empezar.'}</p>{!hasFilters&&<Button onClick={()=>addBusiness()}>{VOCAB.addBusiness}</Button>}{searchOrCreate?.prefill&&prefs.query===searchOrCreate.query&&!results.error&&!results.isFetching&&(onlySearch?<Button onClick={()=>addBusiness(searchOrCreate.prefill??undefined)}>{searchOrCreate.prefill.instagram?'Crear negocio con este Instagram':'Crear negocio con este teléfono'}</Button>:<><p>{SEARCH_OR_CREATE_FILTERS_HINT}</p><Button variant="outline" onClick={()=>change({...prefs,filters:[],legacyFilters:undefined},true)}>Buscar en todos los negocios</Button></>)}</section>}
 {!fullscreen&&prefs.presentation==='grid'&&loadControls}
 </DialogContent></Dialog>
 <FilterBuilderDialog open={filterOpen} onOpenChange={setFilterOpen} fields={fields} value={prefs.filters} search={prefs.query} title="Filtrar negocios" additionalFilters={prefs.legacyFilters?legacyFilterLabels(prefs.legacyFilters):[]} onApplyAndSave={(filters,query,clear)=>{const next={...prefs,filters,query,legacyFilters:clear?undefined:prefs.legacyFilters};change(next,true);if(!viewSelection.active||viewPreferencesFingerprint(next)!==viewPreferencesFingerprint(viewSelection.active.baseline))setSaveViewOpen(true);}} onApply={(filters,query,clear)=>change({...prefs,filters,query,legacyFilters:clear?undefined:prefs.legacyFilters},true)}/>
 {note&&<BusinessNoteDialog target={note} onClose={()=>setNote(null)}/>}
 {importOpen&&<DataImportDialog onClose={()=>setImportOpen(false)}/>}
 </main></NoteContext.Provider>;
}
type Row=OutputType['rows'][number];type Users=Awaited<ReturnType<typeof getSettings>>['users']|undefined;type Pins=ReturnType<typeof effectivePins>;
const badgeCategories:Record<string,BadgeCategory>={tipo:'vertical',subtipo:'subtype',ciudad:'city',assignedUserEmail:'person',commercialProfile:'profile',medioContactoPreferido:'contact',quienCargo:'person',creadoPor:'person',origen:'generic'};
const pinnedStyleFor=(pins:Pins,key:string):React.CSSProperties=>key==='selection'?{left:0}:pins[key]?{[pins[key].side]:pins[key].offset}:{};
const columnClassFor=(pins:Pins,key:string)=>[pins[key]||key==='selection'?styles.pinned:'',pins[key]?.side==='right'?styles.pinnedRight:'',key==='selection'?styles.selectionPinned:'',key==='actions'?styles.actionsPinned:''].filter(Boolean).join(' ');
/** Only the next-step due day is a SQL DATE; creation and last contact are instants shown on their Argentina day (smoke 3 M1). */
const DATE_ONLY_KEYS=['fechaProximaAccion'];
export const dateCell=(key:string,v:unknown)=>DATE_ONLY_KEYS.includes(key)?formatDate(v):formatDay(v);
/** Inline status that names the responsible when a recontact task would go to someone else. */
/** Opens the «Nota» dialog for a row; provided by the advanced list. */
const NoteContext=React.createContext<(row:Row)=>void>(()=>undefined);
/** Channels of an advanced-list row in the shape of the «Contactar» icons. */
const contactRow=(row:Row)=>({id:String(row.accountId),name:row.nombre,doNotContact:!!row.doNotContact,channels:{whatsapp:row.whatsapp,phone:row.telefono||row.contactPhone,instagram:row.perfilInstagram,email:row.email||row.contactEmail}});
function ContactCell({row,admin}:{row:Row;admin:boolean}){const openNote=React.useContext(NoteContext);return <BusinessContactIcons row={contactRow(row)} admin={admin} onNote={()=>openNote(row)}/>;}
function cellValue(row:Row,key:string,admin:boolean,users:Users):React.ReactNode{if(key==='fechaUltimoContacto')return <BusinessLastContactCell value={row.fechaUltimoContacto}/>;if(key==='telefono'){const phone=phoneColumnValue(row);return <BusinessChannel kind={phone.kind} value={phone.value} blocked={!!row.doNotContact}/>;}if(key==='contactPhone')return <BusinessChannel kind="phone" value={row.contactPhone} blocked={!!row.doNotContact}/>;if(key==='email')return <BusinessChannel kind="email" value={row.email} blocked={!!row.doNotContact}/>;if(key==='contactEmail')return <BusinessChannel kind="email" value={row.contactEmail} blocked={!!row.doNotContact}/>;if(key==='whatsapp')return <BusinessChannel kind="whatsapp" value={row.whatsapp} blocked={!!row.doNotContact}/>;if(key==='perfilInstagram')return <BusinessChannel kind="instagram" value={row.perfilInstagram} blocked={!!row.doNotContact}/>;if(key==='sitioWeb')return <BusinessChannel kind="web" value={row.sitioWeb} blocked={!!row.doNotContact}/>;
 if(key==='businessStatus')return <BusinessStatusChip status={row.businessStatus}/>;
 if(key==='subtipo')return <BusinessClassificationBadges verticals={[]} subtypes={row.accountSubtipos??[]}/>;
 if(key==='tipo'){const verticals=row.accountTipos??[];return <BusinessClassificationBadges compact verticals={verticals} subtypes={row.accountSubtipos??[]} displayPair={{tipo:row.tipo??verticals[0]??'',subtipo:row.subtipo}}/>;}
 if(key==='actions')return <ContactCell row={row} admin={admin}/>;
 if(key==='assignedUserEmail')return <ValueBadge category="person" value={users?.find(u=>u.email===row.assignedUserEmail)?.displayName||row.assignedUserEmail||'Sin responsable'} className={styles.valueBadge} nativeTooltip={false}/>;
 if(key==='fechaProximaAccion')return row.fechaProximaAccion?`${row.nextTaskTitle||'Próximo paso'} · ${formatDate(row.fechaProximaAccion)}`:'Sin próximo paso';
 const v=row[key as keyof typeof row];
 if(key==='nombre')return <><Link to={`/accounts/${row.accountId}`} data-business-open className={styles.businessName}>{row.nombre}</Link><small style={{display:'block'}}>{[row.code,row.ciudad].filter(Boolean).join(' · ')}</small></>;
 if(badgeCategories[key]&&v)return <ValueBadge category={badgeCategories[key]} value={String(v)} className={styles.valueBadge} nativeTooltip={false}/>;
 if(v instanceof Date)return dateCell(key,v);
 if(Array.isArray(v))return v.join(' · ')||'—';
 return v===true?'Sí':v===false?'No':String(v??'—');
}
function describeCellValue(row:Row,key:string,users:Users){if(key==='telefono'){const phone=phoneColumnValue(row);return phone.value?phone.kind==='whatsapp'?`${phone.value} (WhatsApp)`:phone.value:'—';}if(key==='businessStatus')return businessStatusLabels[row.businessStatus??'new'];if(key==='assignedUserEmail')return users?.find(user=>user.email===row.assignedUserEmail)?.displayName||row.assignedUserEmail||'Sin responsable';if(key==='fechaProximaAccion')return row.fechaProximaAccion?`${row.nextTaskTitle||'Próximo paso'} · ${formatDate(row.fechaProximaAccion)}`:'Sin próximo paso';const raw=row[key as keyof typeof row];return raw instanceof Date?dateCell(key,raw):raw===true?'Sí':raw===false?'No':String(raw??'—');}
function describeGroup(row:Row,group:BusinessColumnGroup,users:Users){return group.members.map(key=>`${BUSINESS_COLUMNS_LABELS[key]??key}: ${describeCellValue(row,key,users)}`).join(' · ')||'—';}
const BUSINESS_COLUMNS_LABELS:Record<string,string>={...Object.fromEntries(NORMAL_BUSINESS_COLUMNS.map(column=>[column.key,column.label]))};
function groupMemberHasValue(row:Row,key:string){const value=row[key as keyof typeof row];return value!==null&&value!==undefined&&String(value).trim()!=='';}
function renderBusinessColumnValue(row:Row,key:string,groups:BusinessColumnGroup[],admin:boolean,users:Users,open:(row:Row)=>void,compact=false):React.ReactNode{
 const group=groups.find(item=>'group:'+item.id===key);if(!group)return cellValue(row,key,admin,users);
 const hasContent=group.members.some(member=>groupMemberHasValue(row,member));return hasContent?<BusinessColumnGroupCell group={compact?group:{...group,maxVisible:undefined}} compact={compact} labelFor={member=>BUSINESS_COLUMNS_LABELS[member]??member} describeMember={member=>describeCellValue(row,member,users)} renderMember={member=>cellValue(row,member,admin,users)}/>:'—';
}
type RowProps={row:Row;columns:string[];groups:BusinessColumnGroup[];selected:boolean;admin:boolean;users:Users;onToggle:(id:string)=>void;onOpen:(row:Row,focus?:HTMLElement|null,record?:boolean)=>void};
/** Table row of the business list; memoized so list-level state changes (scroll, resize, sticky header, paging) skip unchanged rows. */
export const BusinessTableRow=React.memo(function BusinessTableRow({row,columns,groups,pins,selected,admin,users,onToggle,onOpen}:RowProps&{pins:Pins}){
 return <tr data-business-id={row.accountId} className={styles.previewRow} onClick={event=>{if(!event.currentTarget.contains(event.target as Node))return;if(event.target instanceof Element&&event.target.closest('a[data-business-open]')){onOpen(row,null,true);return;}if(window.getSelection()?.toString()||event.target instanceof Element&&event.target.closest('td:first-child'))return;if(shouldPreviewFromTarget(event.target as Element))onOpen(row,event.currentTarget.querySelector<HTMLElement>('a[data-business-open],a[href^="/accounts/"]'));}}><td className={columnClassFor(pins,'selection')} style={pinnedStyleFor(pins,'selection')}><Checkbox className={styles.squareCheckbox} aria-label={'Seleccionar '+row.nombre} disabled={row.canModify===false} checked={selected} onChange={()=>onToggle(String(row.accountId))}/></td>{columns.map(key=>{const value=renderBusinessColumnValue(row,key,groups,admin,users,onOpen,true);return <td key={key} className={columnClassFor(pins,key)} style={pinnedStyleFor(pins,key)}>{key==='actions'?<div className={styles.cellActions}>{value}</div>:<Tooltip><TooltipTrigger asChild><div tabIndex={key==='nombre'?undefined:0} className={key.startsWith('group:')?styles.groupCellValue:styles.cellValue}>{value}</div></TooltipTrigger><TooltipContent className={styles.cellTooltip}>{key.startsWith('group:')?(groups.find(group=>'group:'+group.id===key)?describeGroup(row,groups.find(group=>'group:'+group.id===key)!,users):'—'):key==='nombre'?row.nombre:describeCellValue(row,key,users)}</TooltipContent></Tooltip>}</td>;})}</tr>;
});
/** Grid card of the business list, memoized like {@link BusinessTableRow}. */
const BusinessGridCard=React.memo(function BusinessGridCard({row,columns,groups,selected,admin,users,onToggle,onOpen}:RowProps){
 return <BusinessCard row={row} columns={columns} groups={groups} selected={selected} onSelect={()=>onToggle(String(row.accountId))} onOpen={()=>onOpen(row)} onOpenRecord={()=>onOpen(row,null,true)} renderValue={key=>renderBusinessColumnValue(row,key,groups,admin,users,onOpen)} isEditable={()=>false} describeValue={key=>{const group=groups.find(item=>'group:'+item.id===key);return group?describeGroup(row,group,users):describeCellValue(row,key,users);}}/>;
});
