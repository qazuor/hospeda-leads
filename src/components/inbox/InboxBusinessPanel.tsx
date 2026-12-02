import { useQuery } from '@tanstack/react-query';
import { NotebookPen, PenLine, Plus } from 'lucide-react';
import { Button } from '../Button';
import { BusinessStatusChip } from '../BusinessStatusChip';
import { getCommercialDetail, type CommercialDetail } from '../../endpoints/commercial.schema';
import { getBusinessTimeline } from '../../endpoints/business_timeline_GET.schema';
import { useAuth } from '../../helpers/useAuth';
import { localDay } from '../../helpers/workDates';
import { nextTaskBanner } from '../../helpers/businessRecord';
import { VOCAB } from '../../content/vocabulary';
import { conversationLockReason, conversationNoteLockReason, type ConversationAction } from './InboxConversation';
import styles from './Inbox.module.css';

/**
 * «Panel del negocio» of the Bandeja on desktop (spec 111 §Bandeja, tablero 12): name, city · rubro, status, next task, «Registrar
 * comunicación», «Agregar nota», «Nueva tarea» and «Última nota». Shares the record cache with the conversation.
 */
export function InboxBusinessPanel({ accountId, onAction }: { accountId: string; onAction: (action: ConversationAction, detail: CommercialDetail) => void }) {
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const detail = useQuery({ queryKey: ['commercial-detail', accountId], queryFn: ({ signal }) => getCommercialDetail(accountId, { signal }) });
  const note = useQuery({ queryKey: ['business-timeline', accountId, 'notes', 'last'], queryFn: ({ signal }) => getBusinessTimeline({ accountId, filter: 'notes', limit: 1 }, { signal }) });
  if (!detail.data) return <aside className={styles.panel} aria-label="Negocio"><div className={styles.skeleton} role="status" aria-label="Cargando negocio"><i/><i/></div></aside>;
  const { account } = detail.data;
  const lock = conversationLockReason({ detail: detail.data, admin }), noteLock = conversationNoteLockReason({ detail: detail.data });
  const next = nextTaskBanner({ tasks: detail.data.nextTasks, today: localDay() });
  const lastNote = note.data?.items.find(item => item.kind === 'note');
  const rubro = account.classifications[0]?.tipo ?? null;
  const act = (action: ConversationAction) => onAction(action, detail.data!);
  return <aside className={styles.panel} aria-label="Negocio">
    <div><h3>{account.nombre} <span className={styles.code}>{account.code}</span></h3><p className={styles.muted}>{[account.ciudad, rubro].filter(Boolean).join(' · ') || 'Sin ciudad'}</p></div>
    <div><BusinessStatusChip status={account.status}/></div>
    {next && <p className={`${styles.nextTask} ${next.overdue ? styles.late : ''}`}>{next.when.charAt(0).toUpperCase() + next.when.slice(1)}: {next.task.title.charAt(0).toLowerCase() + next.task.title.slice(1)}{next.more ? ` (+${next.more})` : ''}</p>}
    <div className={styles.panelActions}>
      <Button disabled={!!lock} disabledReason={lock} onClick={() => act({ kind: 'register', openedFrom: 'general' })}><PenLine size={16} aria-hidden="true"/>{VOCAB.registerCommunication}</Button>
      <Button variant="outline" disabled={!!noteLock} disabledReason={noteLock} onClick={() => act({ kind: 'note' })}><NotebookPen size={16} aria-hidden="true"/>{VOCAB.addNote}</Button>
      <Button variant="outline" disabled={!!lock} disabledReason={lock} onClick={() => act({ kind: 'task' })}><Plus size={16} aria-hidden="true"/>Nueva tarea</Button>
    </div>
    <div className={styles.lastNote}><h4>Última nota</h4>{lastNote && lastNote.kind === 'note' ? <p>{lastNote.body}</p> : <p className={styles.muted}>{note.isPending ? 'Cargando…' : 'Todavía no hay notas.'}</p>}</div>
  </aside>;
}
