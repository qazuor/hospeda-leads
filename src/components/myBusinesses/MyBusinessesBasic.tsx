import React from 'react';
import { ChevronDown, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button } from '../Button';
import { Input } from '../Input';
import { NativeSelect } from '../NativeSelect';
import { Skeleton } from '../Skeleton';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { BusinessStatusChip, CrmTag } from '../BusinessStatusChip';
import { CrmEmptyState } from '../ui/CrmEmptyState';
import { BusinessContactIcons } from './BusinessContactIcons';
import { BusinessNoteDialog, type NoteTarget } from './BusinessNoteDialog';
import { MyBusinessesFiltersSheet } from './MyBusinessesFiltersSheet';
import { getMyBusinesses } from '../../endpoints/my_businesses_GET.schema';
import { getSettings } from '../../endpoints/settings_GET.schema';
import { responsibleFilterUsers } from '../../helpers/operationalUsers';
import type { MyBusinessRow } from '../../helpers/myBusinesses';
import { MINE_RESPONSIBLE, MOBILE_ROW_CHIPS, RUBRO_OPTIONS, SELLER_MOBILE_ROW_CHIPS, SELLER_RESPONSIBLE_OPTIONS, SORT_OPTIONS, chipCount, chipEmptyText, chipOptionsFor, defaultChipFor, hasNarrowingFilters, listSubtitle, nextStepView, readBasicListState, selectChip, serverChip, writeBasicListState, type BasicListState } from '../../helpers/myBusinessesView';
import { useDebounce } from '../../helpers/useDebounce';
import { useIsMobile } from '../../helpers/useIsMobile';
import { localDay } from '../../helpers/workDates';
import { isListReturnState, readListReturn, saveListReturn } from '../../helpers/listReturn';
import { VOCAB } from '../../content/vocabulary';
import styles from './MyBusinesses.module.css';

/** Props of {@link MyBusinessesBasic}. */
export interface MyBusinessesBasicProps {
  readonly admin: boolean;
  /** «Básico | Avanzado» selector rendered in the header (desktop). */
  readonly modeSwitch: React.ReactNode;
}

/**
 * «Mis negocios», basic mode (spec 111 D10, tablero 2, M2, M3). Sellers start on their own businesses and, like admins, can switch
 * «Responsable» to all of them or the unassigned ones (owner decision 2026-12-19; the rows of others are read only). Chips, search, Ciudad, Rubro and «Ordenar por» live in the URL; 50 rows per page with «Ver más».
 */
export function MyBusinessesBasic({ admin, modeSwitch }: MyBusinessesBasicProps) {
  const [params, setParams] = useSearchParams();
  const defaultResponsible = admin ? 'all' : MINE_RESPONSIBLE;
  const defaultChip = defaultChipFor({ admin }), chipOptions = chipOptionsFor({ admin }), mobileChips = admin ? MOBILE_ROW_CHIPS : SELLER_MOBILE_ROW_CHIPS;
  const state = readBasicListState({ params, defaultResponsible, defaultChip });
  const mobile = useIsMobile();
  const [search, setSearch] = React.useState(state.q);
  const debounced = useDebounce(search, 300);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [note, setNote] = React.useState<NoteTarget | null>(null);
  const update = React.useCallback((next: BasicListState) => setParams(current => writeBasicListState({ params: current, state: next, defaultResponsible, defaultChip }), { replace: true }), [setParams]);
  React.useEffect(() => { if (debounced !== state.q) update({ ...state, q: debounced }); }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps
  const request = { chip: serverChip({ chip: state.chip }), q: state.q.trim() || undefined, city: state.city || undefined, rubro: state.rubro || undefined, sort: state.sort, responsible: state.responsible === MINE_RESPONSIBLE ? undefined : (state.responsible as 'all') };
  const list = useInfiniteQuery({
    queryKey: ['my-businesses', request],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => getMyBusinesses({ ...request, page: pageParam }, { signal }),
    getNextPageParam: (last, pages) => pages.reduce((sum, page) => sum + page.rows.length, 0) < last.total ? pages.length + 1 : undefined,
    placeholderData: previous => previous,
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings, enabled: admin, staleTime: 300_000 });
  const responsibles = !admin ? SELLER_RESPONSIBLE_OPTIONS : [{ value: 'all', label: 'Todos' }, { value: 'none', label: 'Sin responsable' }, ...responsibleFilterUsers({ users: settings.data?.users ?? [], applied: [state.responsible] }).map(user => ({ value: user.email, label: user.displayName || user.email }))];
  const first = list.data?.pages[0], rows = list.data?.pages.flatMap(page => page.rows) ?? [], total = first?.total ?? 0, counts = first?.counts, cities = first?.cities ?? [];
  const today = localDay(), loading = list.isPending, stale = list.isPlaceholderData;
  // Smoke 3 M3: remember the filters and scroll, and restore them after browser Back or the record's «volver» link.
  const location = useLocation(), navigationType = useNavigationType();
  const restoreTarget = React.useRef(isListReturnState(location.state) || navigationType === 'POP' ? readListReturn() : null);
  React.useEffect(() => {
    let frame = 0;
    const save = () => { if (!restoreTarget.current) saveListReturn({ search: window.location.search, scrollY: window.scrollY }); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; save(); }); };
    save();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
  }, [location.search]);
  React.useLayoutEffect(() => {
    const target = restoreTarget.current;
    if (!target || loading || stale) return;
    restoreTarget.current = null;
    if (target.search === window.location.search) window.scrollTo(0, target.scrollY);
    saveListReturn({ search: window.location.search, scrollY: window.scrollY });
  }, [loading, stale]);
  const allCount = counts?.all;
  const chipButton = (value: BasicListState['chip'], label: string) => { const count = chipCount({ counts, chip: value, responsible: state.responsible, admin }); return <button key={value} type="button" className={`${styles.chip} ${state.chip === value ? styles.chipOn : ''}`} aria-pressed={state.chip === value} onClick={() => update(selectChip({ state, chip: value, admin }))}>{label}{count !== undefined && <span className={styles.chipCount}>{count.toLocaleString('es-AR')}</span>}</button>; };
  return <main className={styles.page} onClickCapture={() => { if (!restoreTarget.current) saveListReturn({ search: window.location.search, scrollY: window.scrollY }); }}>
    <header className={styles.header}>
      <div><h1>{VOCAB.myBusinesses}</h1><p>{allCount === undefined ? ' ' : listSubtitle({ total: allCount })}</p></div>
      <div className={styles.headerActions}>{modeSwitch}<Button asChild className={styles.addButton}><Link to="/accounts/new"><Plus size={18} aria-hidden="true"/>{VOCAB.addBusiness}</Link></Button></div>
    </header>

    {mobile ? <div className={styles.mobileControls}>
      <label className={styles.searchBox}><Search size={18} aria-hidden="true"/><Input aria-label="Buscar negocio" value={search} placeholder="Buscar negocio" onChange={event => setSearch(event.target.value)}/></label>
      <div className={styles.chipsScroll}><button type="button" className={styles.chip} onClick={() => setSheetOpen(true)}><SlidersHorizontal size={15} aria-hidden="true"/>Filtros</button>{mobileChips.map(value => chipButton(value, chipOptions.find(option => option.value === value)!.label))}{!mobileChips.includes(state.chip) && chipButton(state.chip, chipOptions.find(option => option.value === state.chip)!.label)}</div>
      <div className={styles.sortRow}><span>Ordenar:</span><button type="button" className={styles.sortButton} onClick={() => setSheetOpen(true)}>{SORT_OPTIONS.find(option => option.value === state.sort)!.label}<ChevronDown size={15} aria-hidden="true"/></button></div>
    </div> : <>
      <div className={styles.chips} role="group" aria-label="Filtrar por">{chipOptions.map(option => chipButton(option.value, option.label))}</div>
      <div className={styles.filters}>
        <label className={styles.searchBox}><Search size={18} aria-hidden="true"/><Input aria-label="Buscar por nombre, código, teléfono o calle" value={search} placeholder="Buscar por nombre, código, teléfono o calle" onChange={event => setSearch(event.target.value)}/></label>
        <label className={styles.inlineSelect}><span>Ciudad</span><NativeSelect aria-label="Ciudad" value={state.city} onChange={event => update({ ...state, city: event.target.value })}><option value="">Todas</option>{cities.map(city => <option key={city} value={city}>{city}</option>)}</NativeSelect></label>
        <label className={styles.inlineSelect}><span>Rubro</span><NativeSelect aria-label="Rubro" value={state.rubro} onChange={event => update({ ...state, rubro: event.target.value as BasicListState['rubro'] })}><option value="">Todos</option>{RUBRO_OPTIONS.map(rubro => <option key={rubro} value={rubro}>{rubro}</option>)}</NativeSelect></label>
        {responsibles && <label className={styles.inlineSelect}><span>Responsable</span><NativeSelect aria-label="Responsable" value={state.responsible} onChange={event => update({ ...state, responsible: event.target.value })}>{responsibles.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect></label>}
        {hasNarrowingFilters({ state, defaultChip }) && <Button size="sm" variant="ghost" onClick={() => { setSearch(''); update({ ...selectChip({ state, chip: defaultChip, admin }), q: '', city: '', rubro: '' }); }}>Limpiar</Button>}
        <label className={`${styles.inlineSelect} ${styles.sort}`}><span>Ordenar por:</span><NativeSelect aria-label="Ordenar por" value={state.sort} onChange={event => update({ ...state, sort: event.target.value as BasicListState['sort'] })}>{SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect></label>
      </div>
    </>}

    {list.error && !list.data ? <QueryErrorNotice error={list.error} onRetry={() => void list.refetch()} busy={list.isFetching} backTo="/"/>
      : loading ? <ListSkeleton mobile={mobile}/>
      : rows.length === 0 ? <CrmEmptyState role="status"><h2>{state.q.trim() || state.city || state.rubro ? 'Sin resultados con estos filtros' : chipEmptyText({ chip: state.chip, admin })}</h2>{(state.q.trim() || state.city || state.rubro) && <p>Probá con otra búsqueda o tocá «Limpiar».</p>}</CrmEmptyState>
      : <section aria-label="Negocios" aria-busy={stale || list.isFetchingNextPage} className={stale ? styles.stale : undefined}>
        {mobile ? <ul className={styles.cards}>{rows.map(row => <BusinessCardRow key={row.id} row={row} admin={admin} today={today} onNote={() => setNote(row)}/>)}</ul>
          : <div className={styles.tableBox}><table className={styles.table}><thead><tr><th scope="col">Negocio</th><th scope="col">Estado</th><th scope="col">Último contacto</th><th scope="col">Próximo paso</th><th scope="col" className={styles.right}>Contactar</th></tr></thead>
            <tbody>{rows.map(row => <BusinessTableRow key={row.id} row={row} admin={admin} today={today} onNote={() => setNote(row)}/>)}</tbody></table></div>}
        <div className={styles.pager}><span role="status">Mostrando {rows.length.toLocaleString('es-AR')} de {total.toLocaleString('es-AR')}</span>
          {list.hasNextPage && <Button size="sm" variant="outline" disabled={list.isFetchingNextPage} disabledReason="Estamos cargando más negocios." onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}</Button>}
          {list.isFetchNextPageError && <Button size="sm" variant="ghost" onClick={() => void list.fetchNextPage()}>Reintentar</Button>}</div>
      </section>}

    <Link to="/accounts/new" className={styles.fab} aria-label={VOCAB.addBusiness}><Plus size={24} aria-hidden="true"/></Link>
    {mobile && <MyBusinessesFiltersSheet opened={sheetOpen} state={state} counts={counts} cities={cities} responsibles={responsibles} admin={admin} defaultResponsible={defaultResponsible} onApply={update} onClose={() => setSheetOpen(false)}/>}
    {note && <BusinessNoteDialog target={note} onClose={() => setNote(null)}/>}
  </main>;
}

type RowProps = { row: MyBusinessRow; admin: boolean; today: string; onNote: () => void };

/** «Último contacto» (§Último contacto): one line plus its detail, or «Nunca contactado». */
function LastContact({ row }: { row: MyBusinessRow }) {
  if (!row.lastContact) return <span className={styles.muted}>Nunca contactado</span>;
  return <><span>{row.lastContact.text.line}</span>{row.lastContact.text.detail && <div className={styles.sub}>{row.lastContact.text.detail}</div>}</>;
}

/** «Próximo paso»: tag and task title (spec §Mis negocios columnas). */
function NextStep({ row, today }: { row: MyBusinessRow; today: string }) {
  const view = nextStepView({ row, today });
  if (view.tone === 'none') return <span className={styles.muted}>{view.title}</span>;
  return <span className={styles.nextStep}>{view.tag && <CrmTag tone={view.tone === 'plain' ? 'plain' : view.tone}>{view.tag}</CrmTag>}{view.title}</span>;
}

/** Name, code and «ciudad · rubro». */
function NameCell({ row }: { row: MyBusinessRow }) {
  return <><Link className={styles.name} to={`/accounts/${row.id}`}>{row.name}</Link><span className={styles.code}>{row.code}</span><div className={styles.sub}>{[row.city, row.rubro].filter(Boolean).join(' · ') || 'Sin ciudad ni rubro'}</div></>;
}

/** Status chip with «Te respondió», «No contactar» and «Sin verificar» under it. */
function StatusCell({ row }: { row: MyBusinessRow }) {
  return <div className={styles.statusCell}><BusinessStatusChip status={row.status}/>{(row.unreadCount > 0 || row.doNotContact || !row.verified) && <div className={styles.tags}>{row.unreadCount > 0 && <CrmTag tone="reply">Te respondió</CrmTag>}{row.doNotContact && <CrmTag tone="dnc">No contactar</CrmTag>}{!row.verified && <CrmTag tone="unverified">Sin verificar</CrmTag>}</div>}</div>;
}

const BusinessTableRow = React.memo(function BusinessTableRow({ row, admin, today, onNote }: RowProps) {
  return <tr data-business-id={row.id}><td><NameCell row={row}/></td><td><StatusCell row={row}/></td><td><LastContact row={row}/></td><td><NextStep row={row} today={today}/></td><td className={styles.right}><BusinessContactIcons row={row} admin={admin} onNote={onNote}/></td></tr>;
});

/** Phone card (M2): name + code, city + last contact, status and the most urgent signal, contact icons. */
const BusinessCardRow = React.memo(function BusinessCardRow({ row, admin, today, onNote }: RowProps) {
  const view = nextStepView({ row, today });
  const signal = row.unreadCount > 0 ? <CrmTag tone="reply">Te respondió</CrmTag> : view.tone === 'late' ? <CrmTag tone="late">Vencida</CrmTag> : view.tone === 'today' ? <CrmTag tone="today">Hoy</CrmTag> : null;
  return <li className={styles.card} data-business-id={row.id}>
    <Link to={`/accounts/${row.id}`} className={styles.cardLink}><div className={styles.cardTitle}><span title={row.name}>{row.name}</span><span className={styles.code}>{row.code}</span></div>
      <div className={styles.sub}>{[row.city, row.lastContact ? row.lastContact.text.line : 'Nunca contactado'].filter(Boolean).join(' · ')}</div>
      <div className={styles.tags}><BusinessStatusChip status={row.status}/>{signal}{row.doNotContact && <CrmTag tone="dnc">No contactar</CrmTag>}</div></Link>
    <BusinessContactIcons row={row} admin={admin} onNote={onNote} compact/>
  </li>;
});

const ListSkeleton = ({ mobile }: { mobile: boolean }) => <div className={mobile ? styles.cards : styles.tableBox} aria-busy="true" aria-label="Cargando negocios">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className={styles.skeletonRow}/>)}</div>;
