import { AtSign, Instagram, MessageCircle, NotebookPen, Phone, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../Button';
import { VOCAB } from '../../content/vocabulary';
import type { MyBusinessRow } from '../../helpers/myBusinesses';
import { availableChannels, CHANNEL_LABELS, type RowChannel } from '../../helpers/myBusinessesView';
import styles from './MyBusinesses.module.css';

const ICONS: Readonly<Record<RowChannel, LucideIcon>> = { whatsapp: MessageCircle, call: Phone, instagram: Instagram, email: AtSign };
const DNC_REASON = 'Pidió que no lo contactemos más. Solo un admin puede quitar esta marca.';

/**
 * «Contactar» cell (spec 111 §Mis negocios): one icon per channel the business has, plus «Nota». A channel opens the business record
 * with `?contact=<channel>`, where the channel action lives; No contactar disables every channel and, for sellers, the note.
 */
export function BusinessContactIcons({ row, admin, onNote, compact = false }: { row: Pick<MyBusinessRow, 'id' | 'name' | 'channels' | 'doNotContact'>; admin: boolean; onNote: () => void; compact?: boolean }) {
  const channels = availableChannels({ channels: row.channels });
  const noteBlocked = row.doNotContact && !admin;
  return <div className={`${styles.contact} ${compact ? styles.contactCompact : ''}`} role="group" aria-label={`Contactar a ${row.name}`}>
    {channels.map(channel => { const Icon = ICONS[channel], label = CHANNEL_LABELS[channel];
      return row.doNotContact
        ? <Button key={channel} size="icon-sm" variant="outline" className={styles.channelButton} data-channel={channel} aria-label={label} disabled disabledReason={DNC_REASON}><Icon size={17} aria-hidden="true"/></Button>
        : <Button key={channel} asChild size="icon-sm" variant="outline" className={styles.channelButton} data-channel={channel}><Link to={`/accounts/${row.id}?contact=${channel}`} aria-label={label} title={label}><Icon size={17} aria-hidden="true"/></Link></Button>; })}
    {compact && <span className={styles.grow}/>}
    <Button size="sm" variant="ghost" className={styles.noteButton} onClick={onNote} disabled={noteBlocked} disabledReason={DNC_REASON}><NotebookPen size={16} aria-hidden="true"/>{VOCAB.note}</Button>
  </div>;
}
