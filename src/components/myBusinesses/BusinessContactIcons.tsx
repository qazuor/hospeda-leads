import { AtSign, Instagram, MessageCircle, NotebookPen, Phone, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../Button';
import { VOCAB } from '../../content/vocabulary';
import type { MyBusinessRow } from '../../helpers/myBusinesses';
import { availableChannels, CHANNEL_LABELS, type RowChannel } from '../../helpers/myBusinessesView';
import styles from './MyBusinesses.module.css';

const ICONS: Readonly<Record<RowChannel, LucideIcon>> = { whatsapp: MessageCircle, call: Phone, instagram: Instagram, email: AtSign };
/** Reason on the contact actions of a business of someone else (read only for a seller). */
const OTHER_OWNER_REASON = 'Es de otro vendedor o no tiene responsable. Reclamalo desde su ficha para contactarlo.';
const DNC_REASON = 'Pidió que no lo contactemos más. Solo un admin puede quitar esta marca.';

/**
 * «Contactar» cell (spec 111 §Mis negocios): one icon per channel the business has, plus «Nota». A channel opens the business record
 * with `?contact=<channel>`, where the channel action lives; No contactar disables every channel but never «Nota» (a note is not a
 * contact, owner decision N15). A business the viewer cannot modify (`canModify === false`: someone else's, read only) disables every
 * channel and «Nota». `admin` is kept for callers; the note no longer depends on it.
 */
export function BusinessContactIcons({ row, onNote, compact = false }: { row: Pick<MyBusinessRow, 'id' | 'name' | 'channels' | 'doNotContact'> & { canModify?: boolean }; admin: boolean; onNote: () => void; compact?: boolean }) {
  const channels = availableChannels({ channels: row.channels }), readOnly = row.canModify === false;
  return <div className={`${styles.contact} ${compact ? styles.contactCompact : ''}`} role="group" aria-label={`Contactar a ${row.name}`}>
    {channels.map(channel => { const Icon = ICONS[channel], label = CHANNEL_LABELS[channel];
      return row.doNotContact || readOnly
        ? <Button key={channel} size="icon-sm" variant="outline" className={styles.channelButton} data-channel={channel} aria-label={label} disabled disabledReason={readOnly ? OTHER_OWNER_REASON : DNC_REASON}><Icon size={17} aria-hidden="true"/></Button>
        : <Button key={channel} asChild size="icon-sm" variant="outline" className={styles.channelButton} data-channel={channel}><Link to={`/accounts/${row.id}?contact=${channel}`} aria-label={label} title={label}><Icon size={17} aria-hidden="true"/></Link></Button>; })}
    {compact && <span className={styles.grow}/>}
    <Button size="sm" variant="ghost" className={styles.noteButton} disabled={readOnly} disabledReason={OTHER_OWNER_REASON} onClick={onNote}><NotebookPen size={16} aria-hidden="true"/>{VOCAB.note}</Button>
  </div>;
}
