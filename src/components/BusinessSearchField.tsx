import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from './Button';
import { Input } from './Input';
import { BusinessStatusChip } from './BusinessStatusChip';
import { getMyBusinesses } from '../endpoints/my_businesses_GET.schema';
import styles from './tasks/Tasks.module.css';

/** A business picked in {@link BusinessSearchField}. */
export type PickedBusiness = { id: string; code: string; name: string };

/** Debounced copy of a value, so typing in the business search does not fire one request per key. */
function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}

/**
 * Business search shared by Nueva tarea, «Nuevo mensaje» (Bandeja) and «Mandar» (Material): a search over the user's businesses (all of
 * them for an admin) with name, code, city and status per result. A picked business shows as a chip with «Cambiar».
 */
export function BusinessSearchField({ admin, value, onChange, disabled }: { admin: boolean; value: PickedBusiness | null; onChange: (business: PickedBusiness | null) => void; disabled: boolean }) {
  const [text, setText] = React.useState('');
  const term = useDebounced(text.trim(), 250);
  const results = useQuery({
    queryKey: ['my-businesses', 'task-search', term, admin],
    queryFn: ({ signal }) => getMyBusinesses({ q: term, sort: 'name', ...(admin ? { responsible: 'all' as const } : {}) }, { signal }),
    enabled: term.length >= 2 && !value,
    staleTime: 30_000,
  });
  if (value) return <div className={styles.picked}><span><b>{value.name}</b> <span className={styles.code}>{value.code}</span></span>
    <Button size="sm" variant="ghost" disabled={disabled} disabledReason="Esperá a que termine de guardar." onClick={() => onChange(null)} aria-label="Cambiar negocio"><X size={15} aria-hidden="true"/>Cambiar</Button></div>;
  const rows = results.data?.rows.slice(0, 6) ?? [];
  return <div className={styles.search}>
    <Input aria-label="Buscar negocio" value={text} placeholder="Buscar negocio" onChange={event => setText(event.target.value)} disabled={disabled}/>
    {term.length >= 2 && <div className={styles.results} role="listbox" aria-label="Negocios">
      {results.isPending ? <p className={styles.muted} role="status">Buscando…</p>
        : results.error ? <p className={styles.muted} role="alert">No pudimos buscar. <button type="button" className={styles.linkButton} onClick={() => void results.refetch()}>Reintentar</button></p>
        : rows.length ? rows.map(row => <button key={row.id} type="button" role="option" aria-selected={false} className={styles.result} onClick={() => { onChange({ id: row.id, code: row.code, name: row.name }); setText(''); }}>
          <span><b>{row.name}</b> <span className={styles.code}>{row.code}</span><small>{row.city ?? 'Sin ciudad'}</small></span><BusinessStatusChip status={row.status}/></button>)
        : <p className={styles.muted}>No encontramos negocios con ese nombre.</p>}
    </div>}
  </div>;
}

