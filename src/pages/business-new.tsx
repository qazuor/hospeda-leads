import React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Info, Search } from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { NativeSelect } from '../components/NativeSelect';
import { CityInput } from '../components/CityInput';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { usePageCrumb } from '../components/AppLayout';
import { findSimilarBusinesses, DNC_DUPLICATE_MESSAGE, type SimilarCandidate } from '../endpoints/business_duplicate_check.schema';
import { HelpLink } from '../components/HelpLink';
import { OtherBusinessDialog } from '../components/business/OtherBusinessDialog';
import { saveCommercial, type DuplicateBlockedError } from '../endpoints/commercial.schema';
import { saveBusinessRequest } from '../endpoints/business_requests.schema';
import { getSettings } from '../endpoints/settings_GET.schema';
import { CrmApiError } from '../helpers/apiClient';
import { readAddBusinessParams } from '../helpers/businessSearchOrCreate';
import { candidateAction, canSearch, confirmedContact, confirmedDraft, createLabel, isStrongMatch, matchLabel, prefillFromSearch, relationLabel, REQUEST_STATE_CODES, showRequestHint } from '../helpers/addBusiness';
import { isDncPhoneMatch } from '../helpers/businessDuplicateMatch';
import { cityToSave } from '../helpers/catalogCity';
import { crmSuccess } from '../helpers/crmFeedback';
import { useAuth } from '../helpers/useAuth';
import { useDebounce } from '../helpers/useDebounce';
import { useGuardedMutation } from '../helpers/useGuardedMutation';
import { myBusinessRubros } from '../helpers/workflowCatalogs';
import { VOCAB } from '../content/vocabulary';
import styles from './business-new.module.css';

type Draft = { nombre: string; ciudad: string; rubro: string; whatsapp: string; telefono: string; instagram: string; personName: string; personRole: string };
/** One similar business with its action («Abrir», «Pedir que me lo pasen», «Pedir que me lo asignen»). Each request has its own key. */
function CandidateRow({ candidate, admin }: { candidate: SimilarCandidate; admin: boolean }) {
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const action = candidateAction({ candidate, admin });
  const request = useGuardedMutation({ mutationFn: (kind: 'transfer' | 'assign') => saveBusinessRequest({ action: 'create', accountId: candidate.id, kind, requestKey }), onSuccess: () => crmSuccess('Pedido enviado', undefined, 'Un admin decide. Te avisamos en Inicio cuando responda.') });
  const strong = isStrongMatch({ candidate });
  const code = request.error instanceof CrmApiError ? request.error.code : undefined;
  const stateCode = code && REQUEST_STATE_CODES.includes(code) ? code : null;
  return <li className={`${styles.candidate} ${strong ? styles.candidateStrong : ''}`}>
    <div className={styles.candidateMain}><span><b>{candidate.name}</b> <span className={styles.code}>{candidate.code}</span></span>
      <small>{[candidate.city, relationLabel({ candidate, admin })].filter(Boolean).join(' · ')}{candidate.doNotContact ? ' · No contactar' : ''}</small></div>
    <span className={`${styles.match} ${strong ? styles.matchStrong : ''}`}>{matchLabel({ candidate })}</span>
    {action.kind === 'open' && <Button asChild size="sm" variant="outline"><Link to={`/accounts/${candidate.id}`}>Abrir</Link></Button>}
    {action.kind === 'request' && (request.isSuccess || stateCode === 'REQUEST_PENDING'
      ? <span className={styles.sent}>{request.isSuccess ? 'Pedido enviado' : 'Ya lo pediste: un admin lo está revisando'}</span>
      : stateCode === 'ALREADY_OWNED' ? <Button asChild size="sm" variant="outline"><Link to={`/accounts/${candidate.id}`}>Abrir</Link></Button>
      : <Button size="sm" variant={strong ? 'primary' : 'outline'} disabled={request.isPending} disabledReason="Estamos enviando el pedido." onClick={() => request.mutate(action.request)}>{request.isPending ? 'Enviando…' : request.error ? 'Reintentar' : action.label}</Button>)}
    {request.error && !stateCode && <p role="alert" className={styles.rowError}>{request.error.message}</p>}
  </li>;
}

/**
 * «Agregar negocio» (spec 111 D13, tablero 7, M11) at `/accounts/new`. Step 1 searches first (name, phone, Instagram or email;
 * `?telefono=` and `?instagram=` prefill it) together with the city (owner decision N1: the same-city «casi igual» name block shows here,
 * and the city carries into the form; phone, WhatsApp, email and Instagram block in any city) and lists similar businesses; when the server says creating would be blocked, the button
 * stays off with the reason (which business and what matched) and the candidates offer «Pedir que me lo pasen / asignen» (the other
 * seller is never named). If it is a different business, «Es otro negocio, pedirle al admin» sends the form to an admin (owner decision
 * 2026-12-02) after an optional «¿Por qué es otro negocio?» (owner decision N2); without a complete form it opens step 2 to fill it first. An admin sees the warning and may create anyway.
 * A seller blocked only by contact data of her own active businesses (owner decision «opción 4») reads «Este dato ya está en tu negocio…» and may
 * «Crear igual»: creating then sends `confirmDuplicate`, which the server accepts only in that case. Step 2 creates
 * the business, hers and Verificado, and opens its record. The server repeats the check: a 409 `DUPLICATE_BLOCKED` brings the candidates
 * back to step 1. One `requestKey` per screen, so a retry never creates twice; the admin request has its own key.
 */
export default function BusinessNewPage() {
  usePageCrumb(VOCAB.addBusiness);
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [prefill] = React.useState(() => readAddBusinessParams(params));
  const [q, setQ] = React.useState(prefill.q);
  // The prefill params leave the URL once read, so a reload or a back navigation does not repeat them.
  React.useEffect(() => { if (params.has('nombre') || params.has('telefono') || params.has('instagram')) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [step, setStep] = React.useState<1 | 2>(1);
  const [draft, setDraft] = React.useState<Draft>({ nombre: prefill.nombre, ciudad: '', rubro: '', whatsapp: '', telefono: '', instagram: '', personName: '', personRole: '' });
  const [blockedOnCreate, setBlockedOnCreate] = React.useState<{ message: string; candidates: SimilarCandidate[]; requestable: boolean; confirmable: boolean; sig: string } | null>(null);
  // Owner decision «opción 4»: the seller read «Este dato ya está en tu negocio…» and chose «Crear igual»: the contact data she confirmed
  // (`confirmedContact`). Creating sends `confirmDuplicate` only while the form still has that data.
  const [ownConfirmed, setOwnConfirmed] = React.useState<string | null>(null);
  const [requestKey] = React.useState(() => crypto.randomUUID());
  // «Es otro negocio, pedirle al admin»: its own key (a new one per search), and whether step 2 sends the form to the admin instead.
  const [adminKey, setAdminKey] = React.useState(() => crypto.randomUUID());
  const [askAdmin, setAskAdmin] = React.useState(false);
  const [reasonOpen, setReasonOpen] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const cities = (settings.data?.cities ?? []).map(c => c.name);
  const debounced = useDebounce(q.trim(), 300);
  // Owner decision N1: the city of step 1 goes with the search, so the same-city name block is decided before the form.
  const debouncedCity = useDebounce(draft.ciudad.trim(), 300);
  const searchCity = cityToSave({ name: debouncedCity, cities }).city ?? '';
  const searchable = canSearch({ q: debounced });
  const similar = useQuery({ queryKey: ['business-similar', debounced, searchCity], queryFn: ({ signal }) => findSimilarBusinesses({ q: debounced, ...(searchCity ? { city: searchCity } : {}) }, { signal }), enabled: searchable, staleTime: 15_000 });
  const current = searchable && debounced === q.trim() && debouncedCity === draft.ciudad.trim();
  const data = current ? similar.data : undefined;
  const candidates = blockedOnCreate?.candidates ?? data?.candidates ?? [];
  const dncBlock = candidates.some(candidate => isDncPhoneMatch({ candidate }));
  const blockMessage = blockedOnCreate?.message ?? (dncBlock ? DNC_DUPLICATE_MESSAGE : data?.blocked ? data.blockReason ?? 'Ya existe un negocio parecido.' : null);
  // Owner decision «opción 4»: blocked only by her own active businesses, a seller may create anyway after confirming. The server checks it again.
  const ownConfirmable = !admin && !!blockMessage && !dncBlock && (blockedOnCreate ? blockedOnCreate.confirmable : !!data?.confirmable);
  const create = useGuardedMutation({
    mutationFn: (confirmDuplicate: boolean) => saveCommercial({ action: 'account_save', requestKey, nombre: draft.nombre.trim(), rubro: draft.rubro as (typeof myBusinessRubros)[number],
      ciudad: cityToSave({ name: draft.ciudad, cities }).city, whatsapp: draft.whatsapp.trim() || null, telefono: draft.telefono.trim() || null, perfilInstagram: draft.instagram.trim() || null,
      ...(draft.personName.trim() ? { personName: draft.personName.trim(), ...(draft.personRole.trim() ? { personRole: draft.personRole.trim() } : {}) } : {}),
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }),
    onSuccess: async result => {
      crmSuccess('Negocio creado', undefined, `${draft.nombre.trim()} quedó a tu nombre.`);
      await Promise.all(['my-businesses', 'leads', 'home', 'crm-search'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      navigate(`/accounts/${result.id}`, { replace: true });
    },
    onError: (error: Error) => {
      if (error instanceof CrmApiError && error.code === 'DUPLICATE_BLOCKED') { const body = error.body as DuplicateBlockedError; const confirmable = !admin && !!body.confirmable; setBlockedOnCreate({ message: error.message, candidates: body.candidates ?? [], requestable: body.requestable ?? false, confirmable, sig: confirmedDraft(draft) }); if (!admin && !confirmable) { setOwnConfirmed(null); setStep(1); } }
    },
  });
  // The search that last filled the form: going back and searching something else (e.g. after a blocked attempt) refills it, while «Volver»
  // with the same search keeps what the seller edited. A fresh search also clears the landline of the previous business.
  const prefilledFrom = React.useRef<string | null>(null);
  const goToForm = (): Draft => { const prefill = prefillFromSearch({ q }), fresh = prefilledFrom.current !== null && prefilledFrom.current !== q.trim(); prefilledFrom.current = q.trim();
    const next = fresh ? { ...draft, ...prefill, telefono: '' } : { ...draft, nombre: draft.nombre || prefill.nombre, whatsapp: draft.whatsapp || prefill.whatsapp, instagram: draft.instagram || prefill.instagram };
    setDraft(next); setStep(2); return next; };
  // A confirmation counts only while the values it covered are unchanged (like `draftKey` in the business editor).
  const ownConfirmedValid = ownConfirmed !== null && ownConfirmed === confirmedContact(draft);
  const createConfirmValid = !admin && !!blockedOnCreate?.confirmable && blockedOnCreate.sig === confirmedDraft(draft);
  // A duplicate block is answered on the search step, not retried: the form keeps offering «Crear negocio».
  const duplicateBlocked = create.error instanceof CrmApiError && create.error.code === 'DUPLICATE_BLOCKED';
  const set = (key: keyof Draft) => (value: string) => setDraft(d => ({ ...d, [key]: value }));
  const formBlocked = !draft.nombre.trim() ? 'Escribí el nombre.' : !draft.ciudad.trim() ? 'Elegí la ciudad.' : !draft.rubro ? 'Elegí el rubro.' : '';
  const askAdminRequest = useGuardedMutation({
    mutationFn: () => saveBusinessRequest({ action: 'create_new', requestKey: adminKey, ...(reason.trim() ? { reason: reason.trim() } : {}), business: { nombre: draft.nombre.trim(), ciudad: cityToSave({ name: draft.ciudad, cities }).city ?? draft.ciudad.trim(),
      rubro: draft.rubro as (typeof myBusinessRubros)[number], whatsapp: draft.whatsapp.trim() || null, telefono: draft.telefono.trim() || null, perfilInstagram: draft.instagram.trim() || null,
      ...(draft.personName.trim() ? { personName: draft.personName.trim(), ...(draft.personRole.trim() ? { personRole: draft.personRole.trim() } : {}) } : {}) } }),
    onSuccess: () => { crmSuccess('Pedido enviado', undefined, 'Un admin revisa si es otro negocio. Te avisamos en Inicio cuando responda.'); setReasonOpen(false); setReason(''); setAskAdmin(false); setStep(1); },
  });
  // The escape is offered to a seller blocked by a business she can request (never for a No contactar phone).
  const canAskAdmin = !admin && !!blockMessage && !dncBlock && !ownConfirmable && (blockedOnCreate ? blockedOnCreate.requestable : !!data?.requestable);
  // Sent at once only when the form was filled from this same search; otherwise the form opens (refilled from the new search) to review it.
  const startAskAdmin = () => { if (!formBlocked && prefilledFrom.current === q.trim()) { setReasonOpen(true); return; } goToForm(); setAskAdmin(true); };
  // A new search or city is a new attempt: the block of the old one goes away and «pedirle al admin» gets a new key.
  const newAttempt = () => { setBlockedOnCreate(null); setOwnConfirmed(null); if (!askAdminRequest.isPending) { askAdminRequest.reset(); setAdminKey(crypto.randomUUID()); } };
  const searchBlocked = !q.trim() ? 'Escribí el nombre, teléfono o Instagram.' : !draft.ciudad.trim() ? 'Elegí la ciudad.' : !current || similar.isFetching ? 'Estamos buscando si ya está cargado.' : similar.error ? 'No pudimos revisar si ya existe. Reintentá la búsqueda.' : blockMessage && !admin && !ownConfirmable ? blockMessage : '';
  return <main className={styles.page}>
    <Link to="/accounts" className={styles.back}><ChevronLeft size={16} aria-hidden="true"/>{VOCAB.myBusinesses}</Link>
    {step === 1 ? <section className={styles.card} aria-labelledby="add-title">
      <header><h1 id="add-title">{VOCAB.addBusiness}</h1><p className={styles.muted}>Primero buscamos si ya está cargado <HelpLink topic="duplicates"/></p></header>
      <label className={styles.field}>Nombre, teléfono o Instagram
        <span className={styles.searchBox}><Search size={18} aria-hidden="true"/><Input autoFocus value={q} maxLength={120} placeholder="Ej.: Hostería del Río, 3447 421180 o @hosteriadelrio" onChange={event => { setQ(event.target.value); newAttempt(); }}/></span></label>
      <label className={styles.field}>Ciudad<CityInput value={draft.ciudad} onValueChange={value => { set('ciudad')(value); newAttempt(); }} cities={cities} placeholder="Ej.: Colón"/></label>
      {q.trim() && !canSearch({ q }) && <p className={styles.muted}>Seguí escribiendo: buscamos desde 3 letras (o 6 números si es un teléfono).</p>}
      {current && similar.error && <QueryErrorNotice error={similar.error} onRetry={() => void similar.refetch()} busy={similar.isFetching} label="Reintentar búsqueda"/>}
      {searchable && !current && <p className={styles.muted} role="status">Buscando…</p>}
      {candidates.length > 0 && <>
        <p className={styles.found}>Encontramos {candidates.length} {candidates.length === 1 ? 'parecido' : 'parecidos'}</p>
        <ul className={styles.candidates}>{candidates.map(c => <CandidateRow key={c.id} candidate={c} admin={admin}/>)}</ul>
      </>}
      {current && data && !candidates.length && <p className={styles.muted}>No encontramos negocios parecidos. Podés crearlo.</p>}
      {blockMessage && <p className={`${styles.banner} ${ownConfirmable ? styles.bannerInfo : styles.bannerDnc}`} role={ownConfirmable ? undefined : 'alert'}><Info size={18} aria-hidden="true"/><span>{admin ? `Aviso para el admin: ${blockMessage}` : blockMessage}</span></p>}
      {blockMessage && showRequestHint({ candidates, admin }) && <p className={`${styles.banner} ${styles.bannerInfo}`}><Info size={18} aria-hidden="true"/><span>Al pedirlo, un admin decide. Te avisamos en Inicio cuando responda.</span></p>}
      {canAskAdmin && (askAdminRequest.isSuccess
        ? <p className={styles.sent} role="status">Pedido enviado al admin. Te avisamos en Inicio cuando responda.</p>
        : <div className={styles.askAdmin}>
          <Button variant="outline" disabled={askAdminRequest.isPending} disabledReason="Estamos enviando el pedido." onClick={startAskAdmin}>{askAdminRequest.isPending ? 'Enviando…' : askAdminRequest.error ? 'Reintentar pedido al admin' : 'Es otro negocio, pedirle al admin'}</Button>
          {askAdminRequest.error && !reasonOpen && <p role="alert" className={styles.rowError}>{askAdminRequest.error.message}</p>}
        </div>)}
      <footer className={styles.foot}>
        <span className={styles.muted}>Si no comparte teléfono, WhatsApp, Instagram ni email, y el nombre no es casi igual a otro de la misma ciudad, podés crearlo.</span>
        <Button size="lg" disabled={!!searchBlocked} disabledReason={searchBlocked} onClick={() => { const next = goToForm(); if (ownConfirmable) setOwnConfirmed(confirmedContact(next)); }}>{ownConfirmable ? 'Crear igual' : q.trim() ? createLabel({ q }) : 'Crear negocio nuevo'}</Button>
      </footer>
    </section>
    : <section className={styles.card} aria-labelledby="new-title">
      <header><h1 id="new-title">{askAdmin ? 'Pedirle al admin que lo cree' : 'Nuevo negocio'}</h1><p className={styles.muted}>{askAdmin ? 'Completá los datos: si el admin ve que es otro negocio, lo crea a tu nombre' : 'Queda a tu nombre'}</p></header>
      <form className={styles.form} onSubmit={event => { event.preventDefault(); if (formBlocked) return; if (askAdmin) setReasonOpen(true); else create.mutate(admin ? !!blockedOnCreate : ownConfirmedValid || createConfirmValid); }}>
        <label className={styles.field}>Nombre *<Input value={draft.nombre} maxLength={300} onChange={event => set('nombre')(event.target.value)} disabled={create.isPending} required/></label>
        <div className={styles.grid2}>
          <label className={styles.field}>Ciudad *<CityInput value={draft.ciudad} onValueChange={set('ciudad')} cities={cities} disabled={create.isPending}/></label>
          <label className={styles.field}>Rubro *<NativeSelect value={draft.rubro} onChange={event => set('rubro')(event.target.value)} disabled={create.isPending} required><option value="" disabled>Elegí el rubro</option>{myBusinessRubros.map(r => <option key={r} value={r}>{r}</option>)}</NativeSelect></label>
        </div>
        <div className={styles.grid2}>
          <label className={styles.field}>WhatsApp o celular<Input value={draft.whatsapp} maxLength={60} inputMode="tel" placeholder="3447 …" onChange={event => set('whatsapp')(event.target.value)} disabled={create.isPending}/></label>
          <label className={styles.field}>Teléfono fijo (opcional)<Input value={draft.telefono} maxLength={60} inputMode="tel" placeholder="03447 …" onChange={event => set('telefono')(event.target.value)} disabled={create.isPending}/></label>
        </div>
        <label className={styles.field}>Instagram<Input value={draft.instagram} maxLength={120} placeholder="@…" onChange={event => set('instagram')(event.target.value)} disabled={create.isPending}/></label>
        <div className={styles.grid2}>
          <label className={styles.field}>Nombre de la persona (opcional)<Input value={draft.personName} maxLength={300} placeholder="Carlos" onChange={event => set('personName')(event.target.value)} disabled={create.isPending}/></label>
          <label className={styles.field}>Cargo (opcional)<NativeSelect value={draft.personRole} onChange={event => set('personRole')(event.target.value)} disabled={create.isPending}><option value="">Sin cargo</option>{(settings.data?.contactPositions ?? []).map(p => <option key={p} value={p}>{p}</option>)}</NativeSelect></label>
        </div>
        <p className={styles.muted}>El resto (email, dirección, web) lo podés completar después en la ficha.</p>
        {blockedOnCreate && admin && <p className={`${styles.banner} ${styles.bannerDnc}`} role="alert"><Info size={18} aria-hidden="true"/><span>{blockedOnCreate.message} Como admin podés crearlo igual.</span></p>}
        {createConfirmValid && blockedOnCreate && <p className={`${styles.banner} ${styles.bannerInfo}`}><Info size={18} aria-hidden="true"/><span>{blockedOnCreate.message} Si es otro, tocá «Crear igual».</span></p>}
        {!askAdmin && create.error && !duplicateBlocked && <p role="alert" className={styles.error}>{create.error.message}</p>}
        {askAdmin && askAdminRequest.error && !reasonOpen && <p role="alert" className={styles.error}>{askAdminRequest.error.message}</p>}
        <footer className={styles.foot}>
          <Button variant="outline" size="lg" onClick={() => { setStep(1); setAskAdmin(false); }} disabled={create.isPending || askAdminRequest.isPending} disabledReason="Estamos guardando.">Volver</Button>
          {askAdmin
            ? <Button type="submit" size="lg" disabled={!!formBlocked || askAdminRequest.isPending} disabledReason={askAdminRequest.isPending ? 'Estamos enviando el pedido.' : formBlocked}>{askAdminRequest.isPending ? 'Enviando…' : askAdminRequest.error ? 'Reintentar' : 'Pedirle al admin'}</Button>
            : <Button type="submit" size="lg" disabled={!!formBlocked || create.isPending} disabledReason={create.isPending ? 'Estamos creando el negocio.' : formBlocked}>{create.isPending ? 'Creando…' : blockedOnCreate && (admin || createConfirmValid) ? 'Crear igual' : create.error && !duplicateBlocked ? 'Reintentar' : 'Crear negocio'}</Button>}
        </footer>
      </form>
    </section>}
    {reasonOpen && <OtherBusinessDialog reason={reason} onReason={setReason} busy={askAdminRequest.isPending} error={askAdminRequest.error?.message ?? null} onSend={() => askAdminRequest.mutate()} onClose={() => setReasonOpen(false)}/>}
    {settings.error && <QueryErrorNotice error={settings.error} onRetry={() => void settings.refetch()} busy={settings.isFetching} label="Reintentar ciudades"/>}
  </main>;
}
