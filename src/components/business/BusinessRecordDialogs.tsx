import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Phone } from 'lucide-react';
import { Button } from '../Button';
import { Input } from '../Input';
import { Textarea } from '../Textarea';
import { CrmDialog } from '../ui/CrmDialog';
import { CrmDateInput } from '../ui/CrmDateInput';
import { postWork } from '../../endpoints/work.schema';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { localDay } from '../../helpers/workDates';
import { postponeReasonLabels, postponeReasons } from '../../helpers/workflowCatalogs';
import { shortDay } from '../../helpers/businessRecord';
import { postponeBlocked, postponeChoiceLabels, postponeChoices, postponeDay, type PostponeChoice } from '../../helpers/taskView';
import { TaskNoteField } from '../tasks/TaskNoteField';
import { AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import styles from './Business.module.css';

const refresh = (queryClient: ReturnType<typeof useQueryClient>) => Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));

/** A phone the seller can call: the business line or a person's. */
export type CallablePhone = { key: string; label: string; phone: string };

/** Phones of the business for «Llamar»: business phone, business WhatsApp and each person's phone, without repeats. */
export function callablePhones({ account, contacts }: { account: { telefono: string | null; whatsapp: string | null }; contacts: readonly { id: string | number; name: string; position: string | null; phone: string | null; deletedAt?: unknown }[] }): CallablePhone[] {
  const seen = new Set<string>(), out: CallablePhone[] = [];
  const add = (key: string, label: string, phone: string | null) => { const digits = phone?.replace(/\D/g, '') ?? ''; if (!digits || seen.has(digits)) return; seen.add(digits); out.push({ key, label, phone: phone!.trim() }); };
  add('telefono', 'Teléfono del negocio', account.telefono);
  add('whatsapp', 'WhatsApp del negocio', account.whatsapp);
  for (const c of contacts.filter(c => !c.deletedAt)) add(`contact-${c.id}`, c.position?.trim() ? `${c.name} (${c.position.trim().toLowerCase()})` : c.name, c.phone);
  return out;
}

/**
 * «Llamar» (spec 111 §Ficha). On a touch device each phone is a `tel:` link; on a computer (no dialer) the numbers are shown large so the
 * seller dials them on their phone. «Seguir» opens «Registrar comunicación» with Llamada already chosen. Calling records nothing by itself.
 */
export function CallDialog({ name, code, phones, onRegister, onClose }: { name: string; code: string; phones: CallablePhone[]; onRegister: () => void; onClose: () => void }) {
  return <CrmDialog opened onClose={onClose} title="Llamar" description={`${name} ${code}`}>
    <ul className={styles.phoneList}>{phones.map(p => <li key={p.key}><div><b className={styles.phoneNumber}>{p.phone}</b><small>{p.label}</small></div><Button asChild size="sm" className={styles.dialLink}><a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} aria-hidden="true"/>Llamar</a></Button></li>)}</ul>
    <p className={`${styles.muted} ${styles.callHintDesktop}`}>Marcá el número desde tu celular. Cuando cortes, tocá «Seguir» para registrar cómo te fue.</p>
    <p className={`${styles.muted} ${styles.callHintTouch}`}>Cuando cortes, tocá «Seguir» para registrar cómo te fue.</p>
    <div className={styles.dialogFoot}><Button variant="outline" onClick={onClose}>Cerrar</Button><Button onClick={onRegister}>Seguir</Button></div>
  </CrmDialog>;
}

/** Task being postponed (it needs its version token); the business, when it has one, goes in the dialog subtitle. */
export type PostponeTarget = { id: string; title: string; dueDate: string; updatedAt: Date | string; accountName?: string | null; accountCode?: string | null };

/**
 * «Posponer tarea» (spec 111 D15, §Mis tareas): «¿Por qué la posponés?» with chips (the text is required with «Otro», optional otherwise,
 * 3–300 characters when written) and «¿Para cuándo?» Mañana / En 3 días / En 1 semana / Elegir…. «Posponer» stays disabled with «Elegí o
 * escribí una razón» until there is a reason and a later date. Shared by Mis tareas and the Ficha; what was chosen stays on error.
 */
export function PostponeTaskDialog({ task, onClose }: { task: PostponeTarget; onClose: () => void }) {
  const queryClient = useQueryClient();
  const today = localDay();
  const [reason, setReason] = React.useState<(typeof postponeReasons)[number] | null>(null);
  const [text, setText] = React.useState('');
  const [choice, setChoice] = React.useState<PostponeChoice | null>(null);
  const [picked, setPicked] = React.useState(() => postponeDay({ choice: 'tomorrow', today, dueDate: task.dueDate }) ?? today);
  const date = choice === 'pick' ? picked : choice ? postponeDay({ choice, today, dueDate: task.dueDate }) : null;
  const mutation = useGuardedMutation({
    mutationFn: () => postWork({ action: 'task_postpone', taskId: task.id, expectedUpdatedAt: new Date(task.updatedAt).toISOString(), reasonCode: reason!, ...(text.trim() ? { reasonText: text.trim() } : {}), date: date! }),
    onSuccess: async () => { crmSuccess(`Tarea pospuesta para el ${shortDay({ day: date! })}`, undefined, task.title); await refresh(queryClient); onClose(); },
  });
  const blocked = postponeBlocked({ reason, text, date, dueDate: task.dueDate, today });
  const business = task.accountName ? ` · ${task.accountName}${task.accountCode ? ` ${task.accountCode}` : ''}` : '';
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title="Posponer tarea" description={`${task.title}${business}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(); }}>
      <fieldset className={styles.step} disabled={mutation.isPending}>
        <legend className={styles.stepQ}>¿Por qué la posponés? <span aria-hidden="true" className={styles.required}>*</span></legend>
        <div className={styles.seg}>{postponeReasons.map(value => <button key={value} type="button" className={`${styles.opt} ${reason === value ? styles.optOn : ''}`} aria-pressed={reason === value} onClick={() => setReason(value)}>{postponeReasonLabels[value]}</button>)}</div>
        <Input aria-label="Motivo" value={text} maxLength={300} placeholder="Escribí el motivo en una frase…" onChange={event => setText(event.target.value)}/>
        <small className={styles.muted}>Queda anotado en el historial del negocio.</small>
      </fieldset>
      <fieldset className={styles.step} disabled={mutation.isPending}>
        <legend className={styles.stepQ}>¿Para cuándo?</legend>
        <div className={styles.seg}>{postponeChoices.map(value => <button key={value} type="button" className={`${styles.opt} ${choice === value ? styles.optOn : ''}`} aria-pressed={choice === value} onClick={() => setChoice(value)}>{value === 'pick' || !postponeDay({ choice: value, today, dueDate: task.dueDate }) ? postponeChoiceLabels[value] : `${postponeChoiceLabels[value]} · ${shortDay({ day: postponeDay({ choice: value, today, dueDate: task.dueDate })! })}`}</button>)}</div>
        {choice === 'pick' && <label className={styles.field}>Nueva fecha<CrmDateInput value={picked} min={postponeDay({ choice: 'tomorrow', today, dueDate: task.dueDate }) ?? today} onValueChange={setPicked} required disabled={mutation.isPending}/></label>}
      </fieldset>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        {blocked && <small className={styles.muted}>{blocked}</small>}
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos guardando la nueva fecha.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || mutation.isPending} disabledReason={mutation.isPending ? 'Estamos guardando la nueva fecha.' : blocked}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : 'Posponer'}</Button>
      </div>
    </form>
  </CrmDialog>;
}

/** «Nueva tarea» of the Tareas tab: title and day, for the business, assigned to whoever creates it. One `requestKey` per opening. */
export function BusinessTaskDialog({ business, onClose }: { business: { id: string; code: string; name: string }; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const [title, setTitle] = React.useState('');
  const [date, setDate] = React.useState(localDay());
  const [note, setNote] = React.useState('');
  const mutation = useGuardedMutation({
    mutationFn: () => postWork({ action: 'task_save', accountId: business.id, general: false, title: title.trim(), dueDate: date, requestKey, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: async () => { crmSuccess(note.trim() ? 'Tarea creada con nota' : 'Tarea creada', undefined, `${title.trim()} · ${shortDay({ day: date })}`); await refresh(queryClient); onClose(); },
  });
  const blocked = !title.trim() ? 'Escribí qué tenés que hacer.' : !date || date < localDay() ? 'Elegí hoy o una fecha posterior.' : '';
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title="Nueva tarea" description={`${business.name} ${business.code}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(); }}>
      <label className={styles.field}>¿Qué tenés que hacer?<Input autoFocus value={title} maxLength={200} placeholder="Ej.: Mandarle la propuesta" onChange={event => setTitle(event.target.value)} disabled={mutation.isPending}/></label>
      <label className={styles.field}>¿Para cuándo?<CrmDateInput value={date} min={localDay()} onValueChange={setDate} required disabled={mutation.isPending}/></label>
      <TaskNoteField className={styles.field} value={note} onChange={setNote} disabled={mutation.isPending}/>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos creando la tarea.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || mutation.isPending} disabledReason={mutation.isPending ? 'Estamos creando la tarea.' : blocked}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : 'Crear tarea'}</Button>
      </div>
    </form>
  </CrmDialog>;
}

/**
 * Confirmation with an optional or required text, shared by the «…» actions: «Avisar que no existe», «Pidió no ser contactado» and «Derivar».
 * `run` is the request; the text stays on error and «Reintentar» resends it.
 */
export function ReasonDialog({ title, description, label, placeholder, required = false, confirmLabel, run, successMessage, onClose }: { title: string; description: React.ReactNode; label: string; placeholder?: string; required?: boolean; confirmLabel: string; run: (text: string) => Promise<unknown>; successMessage: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [text, setText] = React.useState('');
  const mutation = useGuardedMutation({
    mutationFn: () => run(text.trim()),
    onSuccess: async () => { crmSuccess(successMessage); await refresh(queryClient); onClose(); },
  });
  const blocked = required && text.trim().length < 3 ? 'Escribí al menos 3 caracteres.' : '';
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title={title} description={description}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(); }}>
      <label className={styles.field}>{label}<Textarea value={text} rows={3} maxLength={required ? 1000 : 500} placeholder={placeholder} onChange={event => setText(event.target.value)} disabled={mutation.isPending}/></label>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos guardando.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || mutation.isPending} disabledReason={mutation.isPending ? 'Estamos guardando.' : blocked}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : confirmLabel}</Button>
      </div>
    </form>
  </CrmDialog>;
}
