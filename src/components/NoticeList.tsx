import React from 'react';
import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from './Button';
import { saveNotices } from '../endpoints/notices.schema';
import type { Notice } from '../helpers/notices';
import { HOME_QUERY_KEY } from '../helpers/useNavigationBadges';
import { useGuardedMutation } from '../helpers/useGuardedMutation';
import { shortAgo } from '../helpers/homeView';
import styles from './NoticeList.module.css';

/**
 * Unread CRM notices on Inicio (spec 111 §Avisos, provisional answer 4: above «Tus números», only when there are unread ones).
 * «Marcar como leído» per notice and «Marcar todos»; both block a second click while saving and keep the list on error.
 */
/** Notices shown before «Ver todos» (smoke: nine notices took over Inicio on the phone). */
export const NOTICES_SHOWN = 3;

export function NoticeList({ notices }: { notices: readonly Notice[] }) {
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = React.useState<string | 'all' | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const mutation = useGuardedMutation({
    mutationFn: (target: string | 'all') => saveNotices(target === 'all' ? { action: 'read_all' } : { action: 'read', ids: [target] }),
    onMutate: target => setPendingId(target),
    onSuccess: async () => { await Promise.all([queryClient.invalidateQueries({ queryKey: HOME_QUERY_KEY }), queryClient.invalidateQueries({ queryKey: ['notices'] })]); },
    onError: (error: Error) => toast.error(error.message || 'No se pudo marcar el aviso como leído. Reintentá.'),
    onSettled: () => setPendingId(null),
  });
  if (!notices.length) return null;
  const busy = pendingId !== null;
  return <section className={styles.card} aria-label="Avisos">
    <div className={styles.head}><Bell size={18} aria-hidden="true"/><h2>Avisos</h2><span className={styles.count}>{notices.length}</span><div className={styles.grow}/>
      {notices.length > 1 && <Button size="sm" variant="ghost" disabled={busy} disabledReason="Estamos guardando. Esperá un momento." onClick={() => mutation.mutate('all')}>{pendingId === 'all' ? 'Marcando…' : 'Marcar todos'}</Button>}
    </div>
    <ul className={styles.list}>{(expanded ? notices : notices.slice(0, NOTICES_SHOWN)).map(notice => <li key={notice.id} className={styles.item}>
      <div className={styles.body}><b>{notice.link ? <Link to={notice.link}>{notice.title}</Link> : notice.title}</b>{notice.body && <p>{notice.body}</p>}<small>{shortAgo({ at: notice.createdAt })}</small></div>
      <Button size="sm" variant="outline" disabled={busy} disabledReason="Estamos guardando. Esperá un momento." onClick={() => mutation.mutate(notice.id)}>{pendingId === notice.id ? 'Marcando…' : 'Marcar como leído'}</Button>
    </li>)}</ul>
    {notices.length > NOTICES_SHOWN && <Button size="sm" variant="ghost" onClick={() => setExpanded(value => !value)}>{expanded ? 'Ver menos' : `Ver todos (${notices.length})`}</Button>}
  </section>;
}
