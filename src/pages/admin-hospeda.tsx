import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { CrmNativeSelect } from '../components/ui/CrmNativeSelect';
import { CrmEmptyState } from '../components/ui/CrmEmptyState';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { BusinessStatusChip } from '../components/BusinessStatusChip';
import { SectionTab, SectionTabList, SectionTabPanel, SectionTabs } from '../components/SectionTabs';
import { HOSPEDA_LINKS_QUERY_KEY, HospedaLinkPanel } from '../components/admin/hospeda/HospedaLinkPanel';
import { HospedaDecisions } from '../components/admin/hospeda/HospedaDecisions';
import { HospedaEarnings } from '../components/admin/hospeda/HospedaEarnings';
import { HospedaPayouts } from '../components/admin/hospeda/HospedaPayouts';
import { HOSPEDA_PENDING_QUERY_KEY, getHospedaLinks, getHospedaPending, type HospedaLinkRow, type HospedaLinkStatus } from '../endpoints/admin_hospeda_links.schema';
import { hospedaVerticalLabel } from '../helpers/hospedaLinkRules';
import { attributionText, clientStateText, planText } from '../helpers/hospedaLinkView';
import layout from '../components/ui/CrmLayout.module.css';
import styles from '../components/admin/hospeda/HospedaLinks.module.css';

type Tab = 'pending' | 'decide' | 'linked' | 'earnings';
const TABS: readonly Tab[] = ['pending', 'decide', 'linked', 'earnings'];

/** One row of the list: the client, its plan / trial line and either its top candidates or the linked business and attribution. */
function LinkItem({ row, selected, onSelect }: { row: HospedaLinkRow; selected: boolean; onSelect: () => void }) {
  return <li><button type="button" className={styles.item} aria-current={selected || undefined} onClick={onSelect}>
    <b>{row.listingName ?? row.userName ?? 'Cliente sin nombre'}</b>
    <p className={styles.meta}>{[hospedaVerticalLabel({ vertical: row.vertical }), planText({ plan: row.plan }), row.city].filter(Boolean).join(' · ')}</p>
    <p className={styles.meta}>{clientStateText(row)}{row.contact.email || row.contact.phone ? ` · ${[row.contact.email, row.contact.phone].filter(Boolean).join(' · ')}` : ''}</p>
    {row.status === 'confirmed' && row.account ? <>
      <span className={styles.chips}><span className={styles.chip}>{row.account.code} · {row.account.name}</span><BusinessStatusChip status={row.account.status}/></span>
      <p className={styles.meta}>{attributionText(row)}</p>
    </> : row.status === 'suggested' ? <span className={styles.chips}>{row.candidates.length ? row.candidates.slice(0, 3).map(c => <span key={c.accountId} className={styles.chip}>{c.code} · {c.name}</span>) : <span className={styles.chip}>Sin candidatos</span>}</span>
      : <p className={styles.meta}>Descartado{row.note ? `: ${row.note}` : ''}</p>}
  </button></li>;
}

/** The list of one tab with search, seller filter (Vinculados) and the selected client's panel. */
function LinkList({ status, selected, onSelect }: { status: HospedaLinkStatus; selected: string | null; onSelect: (id: string) => void }) {
  const [q, setQ] = React.useState(''), [seller, setSeller] = React.useState('');
  const search = React.useDeferredValue(q.trim());
  const list = useQuery({ queryKey: [...HOSPEDA_LINKS_QUERY_KEY, status, search, seller], queryFn: ({ signal }) => getHospedaLinks({ status, ...(search ? { q: search } : {}), ...(seller ? { seller } : {}) }, { signal }), placeholderData: previous => previous });
  // Seller options come from the unfiltered rows, so picking one does not shrink the list of options.
  const sellers = React.useRef(new Map<string, string>());
  for (const row of list.data?.rows ?? []) if (row.sellerEmail) sellers.current.set(row.sellerEmail, row.sellerName ?? row.sellerEmail);
  const rows = list.data?.rows ?? [];
  const current = selected && rows.some(r => r.id === selected) ? selected : rows[0]?.id ?? null;
  return <>
    <div className={styles.tools}>
      <label>Buscar<Input value={q} onChange={event => setQ(event.target.value)} placeholder="Nombre, email, teléfono o H-número"/></label>
      {status === 'confirmed' && <label>Vendedor<CrmNativeSelect value={seller} onChange={event => setSeller(event.currentTarget.value)} data={[{ value: '', label: 'Todos' }, ...[...sellers.current].map(([value, label]) => ({ value, label }))]}/></label>}
    </div>
    {list.error && !list.data ? <QueryErrorNotice error={list.error} onRetry={list.refetch} busy={list.isFetching}/>
      : !list.data ? <p className={styles.meta} role="status">Cargando clientes de Hospeda…</p>
      : !rows.length ? <CrmEmptyState><p>{search || seller ? 'No hay clientes con ese filtro.' : status === 'suggested' ? 'No hay clientes por vincular. Cuando llegue una prueba o un pago de Hospeda, aparece acá.' : status === 'confirmed' ? 'Todavía no hay clientes vinculados.' : 'No hay clientes descartados.'}</p></CrmEmptyState>
      : <div className={styles.layout}>
        <ul className={styles.list} aria-label="Clientes de Hospeda">{rows.map(row => <LinkItem key={row.id} row={row} selected={row.id === current} onSelect={() => onSelect(row.id)}/>)}</ul>
        {current && <HospedaLinkPanel key={current} linkId={current}/>}
      </div>}
  </>;
}

/** «Clientes de Hospeda» (spec 113) at `/admin/hospeda`: Por vincular (and the discarded ones), Para decidir, Vinculados and Ganancias. Admins only. */
export default function AdminHospedaPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.find(t => t === requested) ?? 'pending';
  const dismissed = tab === 'pending' && params.get('view') === 'dismissed';
  const selected = params.get('link');
  const counts = useQuery({ queryKey: [...HOSPEDA_LINKS_QUERY_KEY, 'counts'], queryFn: ({ signal }) => getHospedaLinks({ status: 'suggested' }, { signal }), staleTime: 30_000 }).data?.counts;
  const toDecide = useQuery({ queryKey: HOSPEDA_PENDING_QUERY_KEY, queryFn: ({ signal }) => getHospedaPending({ signal }), staleTime: 60_000 }).data?.decisions;
  const go = (next: Record<string, string | null>) => setParams(previous => { const p = new URLSearchParams(previous); for (const [k, v] of Object.entries(next)) { if (v === null) p.delete(k); else p.set(k, v); } return p; }, { replace: true });
  const list = (status: HospedaLinkStatus) => <LinkList status={status} selected={selected} onSelect={id => go({ link: id })}/>;
  return <main className={styles.page}>
    <header className={layout.pageHeading}><div><span className={layout.eyebrow}>ADMINISTRACIÓN</span><h1>Clientes de Hospeda</h1>
      <p>Elegí qué negocio del CRM es cada cliente de Hospeda y si la venta cuenta para un vendedor. Nada se vincula solo: mirá la actividad del negocio y decidí.</p></div>
      <div className={layout.pageHeaderActions}><Link to="/admin">Volver a Administración</Link></div></header>
    <SectionTabs value={tab} onValueChange={value => go({ tab: value === 'pending' ? null : value, view: null, link: null })}>
      <SectionTabList>
        <SectionTab value="pending">Por vincular{counts ? ` (${counts.suggested})` : ''}</SectionTab>
        <SectionTab value="decide">Para decidir{toDecide !== undefined ? ` (${toDecide})` : ''}</SectionTab>
        <SectionTab value="linked">Vinculados{counts ? ` (${counts.confirmed})` : ''}</SectionTab>
        <SectionTab value="earnings">Ganancias</SectionTab>
      </SectionTabList>
      <SectionTabPanel value="pending">
        <div className={styles.tools}><Button size="sm" variant="ghost" onClick={() => go({ view: dismissed ? null : 'dismissed', link: null })}>{dismissed ? 'Volver a Por vincular' : `Ver descartados${counts ? ` (${counts.dismissed})` : ''}`}</Button></div>
        {list(dismissed ? 'dismissed' : 'suggested')}
      </SectionTabPanel>
      <SectionTabPanel value="decide">{tab === 'decide' && <HospedaDecisions/>}</SectionTabPanel>
      <SectionTabPanel value="linked">{list('confirmed')}</SectionTabPanel>
      <SectionTabPanel value="earnings">{tab === 'earnings' && <><HospedaEarnings/><HospedaPayouts/></>}</SectionTabPanel>
    </SectionTabs>
  </main>;
}
