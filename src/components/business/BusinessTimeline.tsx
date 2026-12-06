import React from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, AtSign, Instagram, MapPin, MessageCircle, MoreHorizontal, NotebookPen, Phone, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../Button';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { MessageMediaCard } from '../MessageMediaCard';
import { useAuth } from '../../helpers/useAuth';
import { getBusinessTimeline, timelineFilters, type TimelineFilter, type TimelineItem } from '../../endpoints/business_timeline_GET.schema';
import { saveBusinessNote } from '../../endpoints/business_notes_POST.schema';
import { timelineLine, timelineWhen, type TimelineTone } from '../../helpers/businessRecord';
import styles from './Business.module.css';

const FILTER_LABELS: Readonly<Record<TimelineFilter, string>> = { all: 'Todo', messages: 'Mensajes', contacts: 'Contactos', notes: 'Notas' };
const ICONS: Readonly<Record<TimelineTone, LucideIcon>> = { whatsapp: MessageCircle, email: AtSign, instagram: Instagram, visit: MapPin, call: Phone, note: NotebookPen, system: ArrowLeftRight, other: MoreHorizontal };

/** The day a No contactar mark was recorded, if the loaded history has it (banner of tablero 6 D). */
export function dncSince({ items }: { items: readonly TimelineItem[] }): Date | null {
  const mark = items.find(item => item.kind === 'dnc' && item.doNotContact);
  return mark ? new Date(mark.at) : null;
}

/**
 * «Historia» (spec 111 §Ficha): one timeline, newest first, with Todo / Mensajes / Contactos / Notas and «Ver más» (keyset pages of 40).
 * Status changes say their origin; admin names never appear. The note author (or an admin) can delete a note.
 */
export function BusinessTimeline({ accountId, onLoaded, compact = false, canWrite = false }: { accountId: string; onLoaded?: (items: TimelineItem[]) => void; compact?: boolean; /** Spec 114: the viewer can write on the business (chooses the material of a WhatsApp file). */ canWrite?: boolean }) {
  const queryClient = useQueryClient();
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const [filter, setFilter] = React.useState<TimelineFilter>('all');
  const query = useInfiniteQuery({
    queryKey: ['business-timeline', accountId, filter],
    queryFn: ({ pageParam, signal }) => getBusinessTimeline({ accountId, filter, ...(pageParam ? { cursor: pageParam } : {}) }, { signal }),
    initialPageParam: '' as string, getNextPageParam: last => last.nextCursor ?? undefined,
  });
  const items = React.useMemo(() => query.data?.pages.flatMap(page => page.items) ?? [], [query.data]);
  React.useEffect(() => { if (filter === 'all' && query.data) onLoaded?.(items); }, [items, filter, query.data, onLoaded]);
  const [deleting, setDeleting] = React.useState<string | null>(null);
  const removeNote = async (noteId: string) => {
    if (deleting) return; setDeleting(noteId);
    try { await saveBusinessNote({ action: 'delete', noteId }); toast.success('Nota borrada'); await queryClient.invalidateQueries({ queryKey: ['business-timeline', accountId] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo borrar la nota.'); }
    finally { setDeleting(null); }
  };
  return <section className={compact ? styles.timelineCompact : styles.card} aria-label="Historia">
    <div className={styles.cardHead}>{!compact && <h2>Historia</h2>}<div className={styles.grow}/>
      <div className={styles.filterChips} role="group" aria-label="Filtrar la historia">{timelineFilters.map(value => <button key={value} type="button" className={`${styles.filterChip} ${filter === value ? styles.filterChipOn : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{FILTER_LABELS[value]}</button>)}</div>
    </div>
    {query.isPending ? <p className={styles.muted} role="status">Cargando la historia…</p>
      : query.error && !items.length ? <QueryErrorNotice error={query.error} onRetry={() => void query.refetch()} busy={query.isFetching} label="Reintentar historia"/>
      : !items.length ? <p className={styles.empty}>{filter === 'all' ? 'Todavía no hay nada en la historia de este negocio.' : 'No hay nada con este filtro.'}</p>
      : <ol className={styles.timeline}>{items.map(item => { const line = timelineLine({ item }), Icon = ICONS[line.tone];
        return <li key={item.kind + item.id} className={styles.tlItem}>
          <span className={styles.tlIcon} data-tone={line.tone}><Icon size={17} aria-hidden="true"/></span>
          <div className={styles.tlBody}>
            <div className={styles.tlTop}><b>{line.title}</b>{line.tag && <span className={styles.tag} data-tone={line.tagTone}>{line.tag}</span>}<span className={styles.tlWhen}>{timelineWhen({ at: item.at })}</span></div>
            {line.subtitle && <p className={styles.tlSub}>{line.subtitle}</p>}
            {line.text && (line.bubble ? <div className={styles.bubble} data-dir={line.bubble}>{line.text}</div> : <p className={styles.tlText}>{line.text}</p>)}
            {(item.kind === 'inbound' || item.kind === 'outbound') && <MessageMediaCard media={item.media} admin={admin} accountId={accountId} canWrite={canWrite}/>}
            {item.kind === 'note' && item.canDelete && <Button size="sm" variant="ghost" className={styles.tlAction} disabled={deleting === item.noteId} disabledReason="Estamos borrando la nota." onClick={() => void removeNote(item.noteId)}>{deleting === item.noteId ? 'Borrando…' : 'Borrar nota'}</Button>}
          </div>
        </li>; })}</ol>}
    {query.hasNextPage && <Button variant="outline" size="sm" className={styles.more} disabled={query.isFetchingNextPage} disabledReason="Estamos cargando más." onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? 'Cargando…' : 'Ver más'}</Button>}
    {query.error && items.length > 0 && <p role="alert" className={styles.errorText}>{query.error.message} <Button size="sm" variant="ghost" onClick={() => void query.fetchNextPage()}>Reintentar</Button></p>}
  </section>;
}
