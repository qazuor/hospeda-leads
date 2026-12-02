import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '../Button';
import { CrmTag } from '../BusinessStatusChip';
import type { CommercialDetail, Contact } from '../../endpoints/commercial.schema';
import { formatDate } from '../../helpers/crmDates';
import { mainPersonLabel } from '../../helpers/businessRecord';
import { VOCAB } from '../../content/vocabulary';
import styles from './Business.module.css';

/** What the Datos tab can open. */
export type DataPanelActions = { onEditAccount: () => void; onEditContact: (contact?: Contact) => void; onVerify: () => void; verifying: boolean };

const dash = (value: string | null | undefined) => value?.trim() ? value.trim() : null;

/**
 * «Datos» (spec 111 §Ficha): main person («Hablamos con»), phone, WhatsApp, email, Instagram, address and web; «Más contactos del negocio (N)»
 * folded by default; rubro and verticals; the Verificado mark with «Marcar como verificado»; the linked group when there is one.
 * Editing needs the server's `canModify` (own business or admin, never with No contactar for a seller).
 */
export function BusinessDataPanel({ detail, actions, compact = false }: { detail: CommercialDetail; actions: DataPanelActions; compact?: boolean }) {
  const [more, setMore] = React.useState(false);
  const { account } = detail;
  const people = detail.contacts.filter(c => !c.deletedAt);
  const main = people.find(c => c.isPrimary) ?? people[0];
  const others = people.filter(c => c !== main);
  const editable = detail.canModify;
  const rows: [string, React.ReactNode][] = [
    ['Hablamos con', mainPersonLabel({ contacts: people })],
    ['Teléfono', dash(account.telefono) ?? dash(main?.phone)],
    ['WhatsApp', dash(account.whatsapp)],
    ['Email', dash(account.email) ?? dash(main?.email)],
    ['Instagram', dash(account.perfilInstagram)],
    ['Dirección', dash(account.direccion)],
    ['Web', account.sitioWeb?.trim() ? <a href={/^https?:/i.test(account.sitioWeb) ? account.sitioWeb : `https://${account.sitioWeb}`} target="_blank" rel="noreferrer">{account.sitioWeb}</a> : null],
  ];
  const verticals = account.classifications.map(c => c.subtipo ? `${c.tipo} · ${c.subtipo}` : c.tipo);
  return <section className={compact ? styles.panelCompact : styles.card} aria-label="Datos">
    <div className={styles.cardHead}>{!compact && <h2>Datos</h2>}<div className={styles.grow}/>{editable && <Button size="sm" variant="ghost" onClick={actions.onEditAccount}>Editar</Button>}</div>
    <dl className={styles.kv}>{rows.map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd className={value ? undefined : styles.muted}>{value ?? '—'}</dd></React.Fragment>)}
      <dt>Rubro</dt><dd className={verticals.length ? undefined : styles.muted}>{verticals.length ? verticals.join(', ') : '—'}</dd>
    </dl>
    <div className={styles.divider}/>
    <div className={styles.verifiedRow}>{account.verified
      ? <span className={styles.verified}><BadgeCheck size={17} aria-hidden="true"/>{VOCAB.verified}{account.verifiedAt ? ` desde el ${formatDate(account.verifiedAt)}` : ''}</span>
      : <><CrmTag tone="unverified">{VOCAB.unverified}</CrmTag>{editable && <Button size="sm" variant="outline" disabled={actions.verifying} disabledReason="Estamos guardando." onClick={actions.onVerify}>{actions.verifying ? 'Guardando…' : 'Marcar como verificado'}</Button>}</>}
    </div>
    <div className={styles.divider}/>
    <button type="button" className={styles.foldButton} aria-expanded={more} onClick={() => setMore(v => !v)}>{more ? <ChevronDown size={16} aria-hidden="true"/> : <ChevronRight size={16} aria-hidden="true"/>}{others.length ? `Más contactos del negocio (${others.length})` : 'Personas del negocio'}</button>
    {more && <ul className={styles.people}>
      {others.map(c => <li key={c.id}><div><b>{c.name}</b>{c.position && <small> · {c.position}</small>}<small>{[c.phone, c.email].filter(Boolean).join(' · ') || 'Sin teléfono ni email'}</small></div>{editable && <Button size="sm" variant="ghost" onClick={() => actions.onEditContact(c)}>Editar</Button>}</li>)}
      {!others.length && <li className={styles.muted}>No hay más personas cargadas.</li>}
      {editable && <li>{main && <Button size="sm" variant="ghost" onClick={() => actions.onEditContact(main)}>Editar a {main.name}</Button>}<Button size="sm" variant="outline" onClick={() => actions.onEditContact()}>{VOCAB.addPerson}</Button></li>}
    </ul>}
    {detail.sellerGroup && detail.sellerGroup.members.length > 1 && <>
      <div className={styles.divider}/>
      <p className={styles.subhead}>Negocios vinculados</p>
      <ul className={styles.people}>{detail.sellerGroup.members.filter(m => m.id !== String(account.id)).map(m => <li key={m.id}><div>{m.canOpen ? <Link to={`/accounts/${m.id}`}>{m.name}</Link> : <span>{m.name}</span>} <small>{m.code}{m.city ? ` · ${m.city}` : ''}</small></div></li>)}</ul>
    </>}
  </section>;
}

/** «Responsable» card: avatar, name and «Desde el {fecha}». Admins change it from «Editar». */
export function ResponsibleCard({ detail, compact = false }: { detail: CommercialDetail; compact?: boolean }) {
  const name = detail.account.responsibleName;
  return <section className={compact ? styles.panelCompact : styles.card} aria-label="Responsable">
    {!compact && <div className={styles.cardHead}><h2>Responsable</h2></div>}
    <div className={styles.responsible}><span className={styles.avatar} aria-hidden="true">{(name ?? '?').slice(0, 1).toUpperCase()}</span>
      <div><b>{name ?? (detail.account.assignedUserEmail ? 'El admin' : 'Sin responsable')}</b>{detail.account.assignedSince && <small>Desde el {formatDate(detail.account.assignedSince)}</small>}</div></div>
  </section>;
}
