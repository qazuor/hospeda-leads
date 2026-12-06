import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '../Button';
import { CrmTag } from '../BusinessStatusChip';
import type { CommercialDetail, Contact } from '../../endpoints/commercial.schema';
import { formatDay } from '../../helpers/crmDates';
import { mainPersonLabel } from '../../helpers/businessRecord';
import { VOCAB } from '../../content/vocabulary';
import { normalizeInstagramProfile } from '../../helpers/dataNormalization';
import { splitOtherLinks } from '../../helpers/otherLinks';
import styles from './Business.module.css';

/** What the Datos tab can open. */
export type DataPanelActions = { onEditAccount: () => void; onEditContact: (contact?: Contact) => void; onVerify: () => void; verifying: boolean };

const dash = (value: string | null | undefined) => value?.trim() ? value.trim() : null;
const LINK_FIELDS = [['perfilFacebook', 'Facebook'], ['perfilInstagram', 'Instagram'], ['urlGmap', 'Google Maps'], ['perfilAirbnb', 'Airbnb'], ['perfilBooking', 'Booking'], ['perfilMercadoLibre', 'Mercado Libre'], ['perfilTurismoEntreRios', 'Turismo Entre Ríos'], ['sitioWeb', 'Sitio web']] as const;
const href = (value: string) => /^https?:/i.test(value) ? value : `https://${value}`;

/** Links of the Datos section (owner decision, smoke B1): only the ones the business has; Instagram reads «@usuario»; «Otros links» one by one. */
export function businessLinks({ account }: { account: Partial<Record<(typeof LINK_FIELDS)[number][0] | 'verificationUrls', string | null>> }): { key: string; label: string; href: string; text: string }[] {
  const fixed = LINK_FIELDS.flatMap(([key, label]) => { const value = dash(account[key]); if (!value) return [];
    const handle = key === 'perfilInstagram' ? normalizeInstagramProfile(value) : null;
    return [{ key, label, href: handle ? `https://www.instagram.com/${handle}/` : href(value), text: handle ? `@${handle}` : value }]; });
  return [...fixed, ...splitOtherLinks(account.verificationUrls).map((url, index) => ({ key: `other-${index}`, label: 'Otro link', href: href(url), text: url }))];
}

/**
 * «Datos» (spec 111 §Ficha): main person («Hablamos con»), landline, WhatsApp, email and address, then the links it has; «Más contactos del negocio (N)»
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
    ['Teléfono fijo', dash(account.telefono) ?? dash(main?.phone)],
    ['WhatsApp', dash(account.whatsapp)],
    ['Email', dash(account.email) ?? dash(main?.email)],
    ['Dirección', dash(account.direccion)],
  ];
  const links = businessLinks({ account });
  const verticals = account.classifications.map(c => c.subtipo ? `${c.tipo} · ${c.subtipo}` : c.tipo);
  return <section className={compact ? styles.panelCompact : styles.card} aria-label="Datos">
    <div className={styles.cardHead}>{!compact && <h2>Datos</h2>}<div className={styles.grow}/>{editable && <Button size="sm" variant="ghost" onClick={actions.onEditAccount}>Editar</Button>}</div>
    <dl className={styles.kv}>{rows.map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd className={value ? undefined : styles.muted}>{value ?? '—'}</dd></React.Fragment>)}
      <dt>Rubro</dt><dd className={verticals.length ? undefined : styles.muted}>{verticals.length ? verticals.join(', ') : '—'}</dd>
    </dl>
    <p className={styles.subhead}>Links</p>
    {links.length ? <dl className={styles.kv}>{links.map(link => <React.Fragment key={link.key}><dt>{link.label}</dt><dd className={styles.linkValue}><a href={link.href} target="_blank" rel="noreferrer" title={link.text}>{link.text}</a></dd></React.Fragment>)}</dl> : <p className={styles.muted}>Sin links cargados.</p>}
    <div className={styles.divider}/>
    <div className={styles.verifiedRow}>{account.verified
      ? <span className={styles.verified}><BadgeCheck size={17} aria-hidden="true"/>{VOCAB.verified}{account.verifiedAt ? ` desde el ${formatDay(account.verifiedAt)}` : ''}</span>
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
export function ResponsibleCard({ detail, compact = false, onChange }: { detail: CommercialDetail; compact?: boolean; /** Admin: opens «Cambiar responsable». */ onChange?: () => void }) {
  const name = detail.account.responsibleName;
  const change = onChange && <Button size="sm" variant="ghost" onClick={onChange}>Cambiar</Button>;
  return <section className={compact ? styles.panelCompact : styles.card} aria-label="Responsable">
    {(!compact || change) && <div className={styles.cardHead}>{!compact && <h2>Responsable</h2>}<div className={styles.grow}/>{change}</div>}
    <div className={styles.responsible}><span className={styles.avatar} aria-hidden="true">{(name ?? '?').slice(0, 1).toUpperCase()}</span>
      <div><b>{name ?? (detail.account.responsibleIsAdmin ? 'El admin' : detail.account.hasResponsible ? 'Otro vendedor' : 'Sin responsable')}</b>{detail.account.assignedSince && <small>Desde el {formatDay(detail.account.assignedSince)}</small>}</div></div>
  </section>;
}
