import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink } from 'lucide-react';
import { Button } from '../../Button';
import { Input } from '../../Input';
import { Textarea } from '../../Textarea';
import { Checkbox } from '../../Checkbox';
import { CrmNativeSelect } from '../../ui/CrmNativeSelect';
import { QueryErrorNotice } from '../../QueryErrorNotice';
import { BusinessStatusChip } from '../../BusinessStatusChip';
import { CrmApiError } from '../../../helpers/apiClient';
import { useGuardedMutation } from '../../../helpers/useGuardedMutation';
import { searchCrm } from '../../../endpoints/search.schema';
import { HOSPEDA_PENDING_QUERY_KEY, decideHospedaLink, getHospedaLink, type AccountPanel, type DecideInput, type DecideOutput, type DetailOutput, type LinkBusinessInfo } from '../../../endpoints/admin_hospeda_links.schema';
import { businessStatusLabels, salePreviousStatuses } from '../../../helpers/businessStatus';
import { hospedaVerticalLabel, linkCandidateReasonLabels } from '../../../helpers/hospedaLinkRules';
import { attributionText, clientStateText, confirmBody, decisionBlocker, defaultSellerEmail, initialDecisionForm, movesLink, planText, type LinkDecisionForm } from '../../../helpers/hospedaLinkView';
import { timelineLine, timelineWhen } from '../../../helpers/businessRecord';
import { formatDay } from '../../../helpers/crmDates';
import styles from './HospedaLinks.module.css';

const BUSY = 'La operación está en curso. Esperá a que termine para continuar.';
/** Query key prefix of the link list (every tab). */
export const HOSPEDA_LINKS_QUERY_KEY = ['hospeda-links'] as const;

/** Toast of a successful decision. */
function successMessage({ input, result }: { input: DecideInput; result: DecideOutput }): string {
  if (input.action === 'dismiss') return 'Cliente descartado. Lo podés recuperar desde «Ver descartados».';
  if (input.action === 'restore') return 'Cliente recuperado: vuelve a «Por vincular».';
  const account = result.account ? `${result.account.code} quedó ${businessStatusLabels[result.account.status]}` : 'Vínculo guardado';
  return [`${result.created ? 'Negocio creado y vinculado' : 'Vínculo guardado'}. ${account}.`, result.task ? `Le dejamos la tarea «${result.task.title}».` : null].filter(Boolean).join(' ');
}

/** Contact data of a business, to recognize it before linking, and «Ver ficha» in a new tab (the decision stays on screen). */
function BusinessInfo({ accountId, code, info }: { accountId: string; code: string; info: LinkBusinessInfo | undefined }) {
  const rows: [string, string | null][] = info ? [
    ['Teléfono', info.phone], ['WhatsApp', info.whatsapp], ['Email', info.email],
    ['Dirección', [info.address, info.city].filter(Boolean).join(', ') || null],
    [info.people.length > 1 ? 'Personas' : 'Persona', info.people.map(p => [p.position ? `${p.name} (${p.position})` : p.name, p.phone, p.email].filter(Boolean).join(' · ')).join('; ') || null],
    ['Rubro', info.rubros.join(', ') || null], ['Responsable', info.responsibleName],
  ] : [];
  return <span className={styles.info}>
    {info && <span className={styles.chips}><BusinessStatusChip status={info.status}/>{info.archived && <span className={styles.chip}>Archivado</span>}</span>}
    {rows.map(([label, value]) => <span key={label} className={styles.infoRow}><span>{label}</span><span>{value ?? '—'}</span></span>)}
    <Link className={styles.infoLink} to={`/accounts/${accountId}`} target="_blank" rel="noreferrer" aria-label={`Ver ficha de ${code} (pestaña nueva)`}>Ver ficha<ExternalLink size={14} aria-hidden="true"/></Link>
  </span>;
}

/** CRM activity of the chosen business: responsible, status, pending sale, communications, tasks and responsible changes. */
function BusinessActivity({ account }: { account: AccountPanel }) {
  const communications = account.history.filter(item => item.kind === 'communication').slice(0, 5);
  const assignments = account.history.filter(item => item.kind === 'assignment').slice(0, 5);
  const line = (item: AccountPanel['history'][number]) => { const view = timelineLine({ item }); return <li key={item.id}><span>{view.title}{view.tag ? ` · ${view.tag}` : ''}</span><small>{timelineWhen({ at: item.at })}{view.subtitle ? ` · ${view.subtitle}` : ''}</small></li>; };
  return <div className={styles.business} aria-label={`Actividad de ${account.code}`}>
    <div className={styles.chips}><b><Link to={`/accounts/${account.id}`} target="_blank" rel="noreferrer">{account.code} · {account.name}</Link></b><BusinessStatusChip status={account.status}/>{account.archived && <span className={styles.chip}>Archivado</span>}</div>
    <dl className={styles.grid}>
      <div><dt>Responsable</dt><dd>{account.responsible?.name ?? 'Sin responsable'}</dd></div>
      <div><dt>Cargado</dt><dd>{formatDay(account.createdAt)}{account.city ? ` · ${account.city}` : ''}</dd></div>
      <div><dt>Aceptó</dt><dd>{account.pendingSale ? `${account.pendingSale.sellerName ?? 'Un vendedor'} marcó que aceptó el ${formatDay(account.pendingSale.soldAt)}` : 'No tiene'}</dd></div>
      {account.links.length > 0 && <div><dt>Otros vínculos con Hospeda</dt><dd>{account.links.map(l => `${hospedaVerticalLabel({ vertical: l.vertical })} (${l.status === 'confirmed' ? 'vinculado' : l.status === 'dismissed' ? 'descartado' : 'sugerido'})`).join(', ')}</dd></div>}
    </dl>
    <div><h3>Últimas comunicaciones</h3>{communications.length ? <ul className={styles.history}>{communications.map(line)}</ul> : <p className={styles.meta}>No hay comunicaciones registradas.</p>}</div>
    <div><h3>Tareas pendientes</h3>{account.tasks.length ? <ul className={styles.history}>{account.tasks.map(t => <li key={t.id}><span>{t.title}</span><small>Para el {formatDay(t.dueDate)}{t.assigneeName ? ` · ${t.assigneeName}` : ''}</small></li>)}</ul> : <p className={styles.meta}>No tiene tareas pendientes.</p>}</div>
    <div><h3>Cambios de responsable</h3>{assignments.length ? <ul className={styles.history}>{assignments.map(line)}</ul> : <p className={styles.meta}>Nunca cambió de responsable.</p>}</div>
  </div>;
}

/** «Buscar otro negocio» by name or H-number (admins find every live business). */
function BusinessSearch({ disabled, onPick }: { disabled: boolean; onPick: (accountId: string) => void }) {
  const [term, setTerm] = React.useState('');
  const results = useQuery({ queryKey: ['hospeda-business-search', term.trim()], queryFn: ({ signal }) => searchCrm(term.trim(), signal), enabled: term.trim().length >= 2 });
  return <div className={styles.search}>
    <label>Buscar otro negocio<Input value={term} disabled={disabled} onChange={event => setTerm(event.target.value)} placeholder="Nombre o número (H123)"/></label>
    {results.isFetching && <p className={styles.meta} role="status">Buscando…</p>}
    {results.error && <QueryErrorNotice error={results.error} onRetry={results.refetch} busy={results.isFetching}/>}
    {results.data && <div className={styles.results}>{results.data.businesses.length ? results.data.businesses.map(b => <Button key={b.id} size="sm" variant="outline" disabled={disabled} disabledReason={BUSY} onClick={() => onPick(b.id)}>{b.code} · {b.name}{b.city ? ` · ${b.city}` : ''}</Button>) : <p className={styles.meta}>No encontramos negocios con eso.</p>}</div>}
  </div>;
}

/** One Hospeda client: its data, the candidates, the panel of the chosen business and the decision (spec 113 §Pantalla). */
export function HospedaLinkPanel({ linkId }: { linkId: string }) {
  const qc = useQueryClient();
  const [panelId, setPanelId] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<LinkDecisionForm | null>(null);
  const [sellerTouched, setSellerTouched] = React.useState(false);
  const [duplicates, setDuplicates] = React.useState<{ code: string; name: string }[] | null>(null);
  const detail = useQuery({ queryKey: ['hospeda-link', linkId, panelId], queryFn: ({ signal }) => getHospedaLink(linkId, panelId ? { accountId: panelId } : {}, { signal }), placeholderData: previous => previous });
  const data: DetailOutput | undefined = detail.data?.link.id === linkId ? detail.data : undefined;
  const link = data?.link, account = data?.account ?? null;
  // A new link (or a new version after a decision) restarts the form; an error never does, so what the admin chose stays.
  const formKey = link ? `${link.id}:${link.version}` : null;
  React.useEffect(() => { setForm(null); setSellerTouched(false); setDuplicates(null); }, [formKey]);
  React.useEffect(() => { if (data && !form) setForm(initialDecisionForm({ link: data.link })); }, [data, form]);
  // The default seller follows the chosen business's responsible (only when she is an active seller) until the admin picks one.
  React.useEffect(() => { if (data && account && form && !sellerTouched && link?.status !== 'confirmed' && form.business?.kind === 'existing' && form.business.accountId === account.id) setForm(f => f && { ...f, sellerEmail: defaultSellerEmail({ responsibleEmail: account.responsible?.email, sellers: data.sellers }) }); }, [account?.id, form?.business]);
  const mutation = useGuardedMutation({
    mutationFn: (input: DecideInput) => decideHospedaLink(linkId, input),
    onSuccess: async (result, input) => {
      toast.success(successMessage({ input, result }));
      if (result.previousAccount && input.action === 'confirm' && !input.previousAccountStatus) toast.info(`${result.previousAccount.code} sigue ${businessStatusLabels[result.previousAccount.status]}: no cambia solo.`);
      setDuplicates(null);
      if (result.account) setPanelId(result.account.id);
      await Promise.all([qc.invalidateQueries({ queryKey: HOSPEDA_LINKS_QUERY_KEY }), qc.invalidateQueries({ queryKey: HOSPEDA_PENDING_QUERY_KEY }), qc.invalidateQueries({ queryKey: ['hospeda-link', linkId] }), qc.invalidateQueries({ queryKey: ['commercial-detail'] })]);
    },
    onError: error => {
      const body = error instanceof CrmApiError ? error.body as { code?: string; candidates?: { code: string; name: string }[] } | undefined : undefined;
      setDuplicates(body?.code === 'DUPLICATE_BLOCKED' ? body.candidates ?? [] : null);
    },
  });
  if (detail.error && !data) return <div className={styles.panel}><QueryErrorNotice error={detail.error} onRetry={detail.refetch} busy={detail.isFetching}/></div>;
  if (!data || !link || !form) return <div className={styles.panel} role="status"><p className={styles.meta}>Cargando el cliente…</p></div>;
  const busy = mutation.isPending;
  const update = (patch: Partial<LinkDecisionForm>) => { mutation.reset(); setDuplicates(null); setForm(f => f && { ...f, ...patch }); };
  const pick = (accountId: string) => { update({ business: { kind: 'existing', accountId }, confirmDuplicate: false }); setDuplicates(null); setPanelId(accountId); };
  const moving = movesLink({ link, business: form.business });
  const blocker = decisionBlocker({ form });
  const hospeda = data.hospeda;
  const candidateIds = new Set(link.candidates.map(c => c.accountId));
  const infoOf = (id: string) => data.businesses.find(b => b.id === id);
  const chosenId = form.business?.kind === 'existing' ? form.business.accountId : null;
  const name = link.listingName ?? link.userName ?? 'Cliente sin nombre';
  const errorText = mutation.error?.message ?? null;
  const conflict = mutation.error instanceof CrmApiError && mutation.error.code === 'LINK_CHANGED';
  return <section className={styles.panel} aria-labelledby={`link-${link.id}`}>
    <div className={styles.section}>
      <h2 id={`link-${link.id}`}>{name}</h2>
      <p className={styles.meta}>{[hospedaVerticalLabel({ vertical: link.vertical }), planText({ plan: link.plan }), clientStateText({ trial: link.trial, firstPaymentAt: link.firstPaymentAt })].filter(Boolean).join(' · ')}</p>
      <dl className={styles.grid}>
        <div><dt>Dueño en Hospeda</dt><dd>{hospeda.user?.name ?? 'Sin nombre'}{hospeda.user?.closed ? ' (cuenta cerrada)' : ''}</dd></div>
        <div><dt>Email</dt><dd>{hospeda.user?.email ?? link.contact.email ?? 'Sin email'}</dd></div>
        <div><dt>Teléfonos</dt><dd>{[...new Set([...(hospeda.user?.phones ?? []), ...hospeda.listings.flatMap(l => [l.phone, l.whatsapp]).filter((p): p is string => !!p)])].join(', ') || 'Sin teléfono'}</dd></div>
        <div><dt>Ciudad</dt><dd>{link.city ?? 'Sin ciudad'}</dd></div>
        <div><dt>Fichas</dt><dd>{hospeda.listings.length ? hospeda.listings.map(l => `${l.name ?? 'Sin nombre'} (${l.status})`).join(', ') : 'Sin fichas'}</dd></div>
        <div><dt>Pagos acreditados</dt><dd>{hospeda.payments}</dd></div>
      </dl>
      {link.status === 'confirmed' && link.account && <p className={styles.meta}>Vinculado con {link.account.code} · {link.account.name}. {attributionText(link)}{link.decidedByName ? `. Decidió ${link.decidedByName}` : ''}.</p>}
      {link.status === 'dismissed' && <p className={styles.warn}>Descartado{link.note ? `: ${link.note}` : ''}. Recuperalo para vincularlo.</p>}
    </div>
    {link.status !== 'dismissed' && <div className={styles.section}>
      <h3>¿Qué negocio del CRM es?</h3>
      <div className={styles.options} role="radiogroup" aria-label="Negocio">
        {link.candidates.map(c => <label key={c.accountId} className={styles.option}><input type="radio" name={`business-${link.id}`} checked={chosenId === c.accountId} disabled={busy} onChange={() => pick(c.accountId)}/>
          <span><b>{c.code} · {c.name}</b>{c.city ? ` · ${c.city}` : ''}<br/><span className={styles.meta}>{c.reasons.map(r => linkCandidateReasonLabels[r]).join(' · ')} · puntaje {c.score}</span><BusinessInfo accountId={c.accountId} code={c.code} info={infoOf(c.accountId)}/></span></label>)}
        {link.account && !candidateIds.has(link.account.id) && <label className={styles.option}><input type="radio" name={`business-${link.id}`} checked={chosenId === link.account.id} disabled={busy} onChange={() => pick(link.account!.id)}/><span><b>{link.account.code} · {link.account.name}</b> · vinculado ahora<BusinessInfo accountId={link.account.id} code={link.account.code} info={infoOf(link.account.id)}/></span></label>}
        {chosenId && !candidateIds.has(chosenId) && chosenId !== link.account?.id && account && <label className={styles.option}><input type="radio" name={`business-${link.id}`} checked readOnly/><span><b>{account.code} · {account.name}</b> · elegido por búsqueda<BusinessInfo accountId={account.id} code={account.code} info={infoOf(account.id)}/></span></label>}
        <label className={styles.option}><input type="radio" name={`business-${link.id}`} checked={form.business?.kind === 'create'} disabled={busy || !!hospeda.user?.closed} onChange={() => update({ business: { kind: 'create' } })}/><span><b>No está en el CRM</b><br/><span className={styles.meta}>Crear el negocio con los datos de Hospeda (se revisan duplicados como en «Agregar negocio»).</span></span></label>
      </div>
      {!link.candidates.length && <p className={styles.meta}>No encontramos negocios parecidos. Buscá otro o crealo.</p>}
      <BusinessSearch disabled={busy} onPick={pick}/>
      {form.business?.kind === 'existing' && (account && account.id === form.business.accountId ? <BusinessActivity account={account}/> : <p className={styles.meta} role="status">Cargando la actividad del negocio…</p>)}
    </div>}
    {link.status !== 'dismissed' && <form className={styles.form} onSubmit={event => { event.preventDefault(); if (!blocker && !busy) mutation.mutate(confirmBody({ link, form })); }}>
      <h3>¿Lo consiguió un vendedor?</h3>
      <div className={styles.inline} role="radiogroup" aria-label="Atribución">
        <label><input type="radio" name={`attr-${link.id}`} checked={form.attribution === 'seller'} disabled={busy} onChange={() => update({ attribution: 'seller' })}/>Sí, para un vendedor</label>
        <label><input type="radio" name={`attr-${link.id}`} checked={form.attribution === 'none'} disabled={busy} onChange={() => update({ attribution: 'none' })}/>No es venta de un vendedor (entró solo)</label>
      </div>
      {form.attribution === 'seller' && <label>Vendedor<CrmNativeSelect value={form.sellerEmail} disabled={busy} onChange={event => { setSellerTouched(true); update({ sellerEmail: event.currentTarget.value }); }}
        data={[{ value: '', label: 'Elegí el vendedor' }, ...data.sellers.map(s => ({ value: s.email, label: `${s.displayName}${s.email === account?.responsible?.email ? ' · responsable' : ''}` }))]}/></label>}
      <div className={styles.inline} role="radiogroup" aria-label="Base de comisión">
        <label><input type="radio" name={`base-${link.id}`} checked={form.commissionBase === 'list'} disabled={busy} onChange={() => update({ commissionBase: 'list' })}/>Base: precio de lista</label>
        <label><input type="radio" name={`base-${link.id}`} checked={form.commissionBase === 'charged'} disabled={busy} onChange={() => update({ commissionBase: 'charged' })}/>Base: lo cobrado</label>
      </div>
      <label className={styles.inline}><Checkbox checked={form.fichaCompleta} disabled={busy} disabledReason={BUSY} onChange={event => update({ fichaCompleta: event.currentTarget.checked })}/>Ficha completa</label>
      <label>Nota (opcional)<Textarea value={form.note} disabled={busy} maxLength={1000} rows={2} onChange={event => update({ note: event.target.value })} placeholder="Por ejemplo: tiene otro alojamiento en el CRM (H123)"/></label>
      {moving && link.account && <div className={styles.warn}>
        <p style={{ margin: '0 0 8px' }}>El vínculo deja {link.account.code} · {link.account.name} ({businessStatusLabels[link.account.status]}). Ese negocio no cambia solo.</p>
        <CrmNativeSelect aria-label={`Estado de ${link.account.code}`} value={form.previousAccountStatus} disabled={busy} onChange={event => update({ previousAccountStatus: event.currentTarget.value as LinkDecisionForm['previousAccountStatus'] })}
          data={[{ value: '', label: 'Dejarlo como está' }, ...salePreviousStatuses.map(s => ({ value: s, label: `Pasarlo a ${businessStatusLabels[s]}` }))]}/>
      </div>}
      {duplicates && <div className={styles.warn} role="alert"><p style={{ margin: '0 0 8px' }}>{errorText}</p>{duplicates.length > 0 && <p className={styles.meta}>Parecidos: {duplicates.map(d => `${d.code} · ${d.name}`).join(', ')}. Si es uno de ellos, elegilo arriba.</p>}
        <Button size="sm" variant="outline" disabled={busy} disabledReason={BUSY} onClick={() => { setForm(f => f && { ...f, confirmDuplicate: true }); mutation.mutate(confirmBody({ link, form: { ...form, confirmDuplicate: true } })); }}>Crear igual</Button></div>}
      {errorText && !duplicates && <p className={styles.error} role="alert">{errorText}{conflict && <> <Button size="sm" variant="link" onClick={() => { void qc.invalidateQueries({ queryKey: ['hospeda-link', linkId] }); void qc.invalidateQueries({ queryKey: HOSPEDA_LINKS_QUERY_KEY }); }}>Cargar lo último</Button></>}</p>}
      <div className={styles.actions}>
        {link.status === 'suggested' && <Button variant="ghost" disabled={busy} disabledReason={BUSY} onClick={() => mutation.mutate({ action: 'dismiss', expectedVersion: link.version, ...(form.note.trim() ? { note: form.note.trim() } : {}) })}>Descartar</Button>}
        <Button type="submit" disabled={busy || !!blocker} disabledReason={busy ? BUSY : blocker ?? undefined}>{busy ? 'Guardando…' : errorText && !conflict ? 'Reintentar' : link.status === 'confirmed' ? 'Guardar cambios' : 'Confirmar vínculo'}</Button>
      </div>
    </form>}
    {link.status === 'dismissed' && <div className={styles.actions}>{errorText && <p className={styles.error} role="alert">{errorText}</p>}<Button disabled={busy} disabledReason={BUSY} onClick={() => mutation.mutate({ action: 'restore', expectedVersion: link.version })}>{busy ? 'Guardando…' : 'Recuperar'}</Button></div>}
  </section>;
}
