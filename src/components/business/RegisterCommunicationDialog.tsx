import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { Button } from '../Button';
import { Textarea } from '../Textarea';
import { CrmDialog } from '../ui/CrmDialog';
import { CrmDateInput } from '../ui/CrmDateInput';
import { registerCommunication, type OutputType as RegisterResult } from '../../endpoints/business_communication_POST.schema';
import { CrmApiError } from '../../helpers/apiClient';
import { allowedOutcomes, businessStatusLabels, communicationHowLabels, communicationHows, communicationOutcomeLabels, type BusinessStatus, type CommunicationHow, type CommunicationOutcome } from '../../helpers/businessStatus';
import { communicationSummary, defaultHow, nextChoiceLabels, nextStepOptions, planCommunication, soldInfo, type NextStep } from '../../helpers/communicationOutcome';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { localDay } from '../../helpers/workDates';
import { shortDay } from '../../helpers/businessRecord';
import { VOCAB } from '../../content/vocabulary';
import styles from './Business.module.css';

/** The business the communication is about, as the record knows it. */
export type RegisterTarget = { id: string; code: string; name: string; person: string | null; status: BusinessStatus; verified: boolean; noAnswerStreak: number };

/** Step-3 choice on screen: a preset, «Elegir…» (a date still to pick), «Nunca» or nothing (Vendido). */
type Step3 = NextStep | { kind: 'pick' };

/** Query keys refreshed after a communication: the record, its history and tasks, and the lists that show status or tasks. */
export const AFTER_COMMUNICATION_KEYS = ['commercial-detail', 'business-timeline', 'work', 'my-businesses', 'home', 'crm-search', 'leads'] as const;

/** Toast text of a saved communication: the resulting status and the scheduled task. */
export function savedSummary({ result }: { result: RegisterResult }): string {
  const status = result.status === result.previousStatus ? 'El estado no cambió' : `Quedó ${businessStatusLabels[result.status]}`;
  return result.createdTask ? `${status} · Te agendamos “${result.createdTask.title}” para el ${shortDay({ day: result.createdTask.dueDate })}.` : `${status}.`;
}

/**
 * «Registrar comunicación» (spec 111 D4, tablero 5, M5): ¿Cómo fue? → ¿Qué pasó? → the step-3 question of that outcome (with its default),
 * an optional note and the live summary. Desktop dialog, full-screen sheet on phones. One `requestKey` per opening: «Reintentar» resends
 * the same key, so an uncertain answer never registers twice; on error everything chosen and typed stays.
 */
export function RegisterCommunicationDialog({ target, openedFrom = 'general', phoneless = false, instagram = false, fromTaskId, onClose, onReload }: { target: RegisterTarget; openedFrom?: 'whatsapp' | 'call' | 'general'; /** The business has no phone: «Otro» starts selected. */ phoneless?: boolean; /** It has Instagram: with no phone, «Instagram» starts selected instead of «Otro». */ instagram?: boolean; fromTaskId?: string; onClose: () => void; /** Reloads the record after a 409 (the status changed meanwhile). */ onReload?: () => void }) {
  const queryClient = useQueryClient();
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const [how, setHow] = React.useState<CommunicationHow | null>(() => defaultHow({ openedFrom, phoneless, instagram }));
  const [outcome, setOutcome] = React.useState<CommunicationOutcome | null>(null);
  const [step3, setStep3] = React.useState<Step3 | null>(null);
  const [date, setDate] = React.useState('');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<{ message: string; conflict: boolean } | null>(null);
  const today = localDay();
  const outcomes = allowedOutcomes({ status: target.status });
  const options = outcome ? nextStepOptions[outcome] : null;
  const next: NextStep | null = !step3 ? null : step3.kind === 'pick' ? (date ? { kind: 'date', date } : null) : step3;
  const plan = how && outcome && next ? planCommunication({ status: target.status, outcome, how, next, verified: target.verified, noAnswerStreak: target.noAnswerStreak, today }) : null;
  const mutation = useGuardedMutation({
    mutationFn: () => registerCommunication({ accountId: target.id, requestKey, how: how!, outcome: outcome!, next: next!, ...(note.trim() ? { note: note.trim() } : {}), ...(fromTaskId ? { fromTaskId } : {}), expectedStatus: target.status }),
    onMutate: () => setError(null),
    onSuccess: async (result: RegisterResult) => {
      crmSuccess(`${VOCAB.registerCommunication}: listo`, undefined, savedSummary({ result }));
      await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      onClose();
    },
    onError: (failure: Error) => setError({ message: failure.message || 'No se pudo guardar. Revisá la conexión y reintentá.', conflict: failure instanceof CrmApiError && failure.status === 409 }),
  });
  const saving = mutation.isPending;
  const pickOutcome = (value: CommunicationOutcome) => { setOutcome(value); setStep3(nextStepOptions[value].defaultNext); setDate(''); };
  const blocked = !how ? 'Elegí cómo fue.' : !outcome ? 'Elegí qué pasó.' : !next ? 'Elegí la fecha.' : plan && !plan.ok ? plan.error.message : '';
  const summary = plan?.ok ? communicationSummary({ plan: plan.plan }) : null;
  const optionButton = (key: string, label: string, on: boolean, onClick: () => void) =>
    <button key={key} type="button" className={`${styles.opt} ${on ? styles.optOn : ''}`} aria-pressed={on} disabled={saving} onClick={onClick}>{label}</button>;
  return <CrmDialog opened fullScreen onClose={onClose} busy={saving} title={VOCAB.registerCommunication} description={`${target.name} ${target.code}${target.person ? ` · ${target.person}` : ''}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(); }}>
      <fieldset className={styles.step} disabled={saving}>
        <legend className={styles.stepQ}><span className={styles.stepN}>1</span>¿Cómo fue?</legend>
        <div className={styles.seg}>{communicationHows.map(value => optionButton(value, communicationHowLabels[value], how === value, () => setHow(value)))}</div>
      </fieldset>
      <fieldset className={styles.step} disabled={saving}>
        <legend className={styles.stepQ}><span className={styles.stepN}>2</span>¿Qué pasó?</legend>
        <div className={styles.seg}>{outcomes.map(value => optionButton(value, communicationOutcomeLabels[value], outcome === value, () => pickOutcome(value)))}</div>
      </fieldset>
      {options && <fieldset className={styles.step} disabled={saving}>
        <legend className={styles.stepQ}><span className={styles.stepN}>3</span>{options.question ?? 'Seguimiento'}</legend>
        {outcome === 'sold'
          ? <p className={`${styles.banner} ${styles.bannerInfo}`}><Info size={18} aria-hidden="true"/><span>{soldInfo({ today })}</span></p>
          : <div className={styles.seg}>
            {options.presets.map(choice => optionButton(choice, nextChoiceLabels[choice], step3?.kind === 'preset' && step3.choice === choice, () => setStep3({ kind: 'preset', choice })))}
            {options.pick && optionButton('pick', nextChoiceLabels.pick, step3?.kind === 'pick', () => setStep3({ kind: 'pick' }))}
            {options.never && optionButton('never', nextChoiceLabels.never, step3?.kind === 'never', () => setStep3({ kind: 'never' }))}
          </div>}
        {step3?.kind === 'pick' && <label className={styles.field}>Fecha<CrmDateInput value={date} min={today} onValueChange={setDate} disabled={saving} required/></label>}
      </fieldset>}
      <label className={styles.field}>Nota (opcional)<Textarea value={note} maxLength={4000} rows={3} placeholder="Ej.: tiene 3 cabañas, quiere ver precios" onChange={event => setNote(event.target.value)} disabled={saving}/></label>
      {summary && <p className={`${styles.banner} ${outcome === 'sold' ? styles.bannerWarn : styles.bannerInfo}`} role="status"><Info size={18} aria-hidden="true"/><span>{summary}</span></p>}
      {error && <div role="alert" className={styles.errorBox}><span>{error.message}</span>{error.conflict && onReload && <Button size="sm" variant="outline" onClick={() => { setError(null); onReload(); }}>Cargar lo último</Button>}</div>}
      {blocked && !saving && <p className={styles.muted} role="status">Para guardar: {blocked.charAt(0).toLowerCase() + blocked.slice(1)}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={saving} disabledReason="Estamos guardando la comunicación.">Cancelar</Button>
        <Button type="submit" size="lg" disabled={!!blocked || saving} disabledReason={saving ? 'Estamos guardando la comunicación.' : blocked}>{saving ? 'Guardando…' : error && !error.conflict ? 'Reintentar' : 'Guardar'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
