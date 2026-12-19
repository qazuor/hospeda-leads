import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../Button';
import { Checkbox } from '../Checkbox';
import { Input } from '../Input';
import { BusinessSearchField, type PickedBusiness } from '../BusinessSearchField';
import { CrmDialog } from '../ui/CrmDialog';
import { CrmDateInput } from '../ui/CrmDateInput';
import { CrmTimeInput } from '../ui/CrmTimeInput';
import { TaskNoteField } from './TaskNoteField';
import { postWork, type WorkData } from '../../endpoints/work.schema';
import { getCommercialDetail } from '../../endpoints/commercial.schema';
import { businessTaskAssignees, businessTaskDefaultAssignee } from '../../helpers/businessPermissions';
import { crmSuccess } from '../../helpers/crmFeedback';
import { plural } from '../../content/vocabulary';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { argentinaInstant, localDay } from '../../helpers/workDates';
import { shortDay } from '../../helpers/businessRecord';
import { businessAssigneeHint, newTaskBlocked, whenChoiceLabels, whenChoices, whenDay, type WhenChoice } from '../../helpers/taskView';
import { AFTER_COMMUNICATION_KEYS } from '../business/RegisterCommunicationDialog';
import dialog from '../business/Business.module.css';
import styles from './Tasks.module.css';

/** A business already chosen for the new task. */
export type NewTaskBusiness = PickedBusiness;

/**
 * «Nueva tarea» (spec 111 D15, tablero 11, M8): ¿Qué hay que hacer?, ¿Cuándo? (Hoy / Mañana / En una semana / Elegir fecha…), an optional
 * hour, the business (search) or «Tarea general (sin negocio)». An admin also picks «¿Para quién?»: several users or «Todos los vendedores»
 * (one task each, labelled «Del admin»). Owner decision N14: once a business is chosen, only its responsible (the original owner while
 * referred) or the admin herself; it starts preselected and «Todos los vendedores» goes away. One `requestKey` per opening, so «Reintentar» never duplicates. Desktop dialog, phone sheet.
 */
export function NewTaskDialog({ admin, selfEmail, users, initialDate, initialBusiness = null, onClose }: { admin: boolean; selfEmail: string; users: WorkData['assignableUsers']; initialDate?: string; initialBusiness?: NewTaskBusiness | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const today = localDay();
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const [title, setTitle] = React.useState('');
  const [note, setNote] = React.useState('');
  const [choice, setChoice] = React.useState<WhenChoice>(initialDate && initialDate !== today ? 'pick' : 'today');
  const [picked, setPicked] = React.useState(initialDate ?? today);
  const [withTime, setWithTime] = React.useState(false);
  const [time, setTime] = React.useState('');
  const [business, setBusiness] = React.useState<NewTaskBusiness | null>(initialBusiness);
  const [general, setGeneral] = React.useState(false);
  // Without the user list (quick task from the Bandeja) an admin creates the task for herself, like a seller.
  const pickPeople = admin && users.length > 0;
  const [assignees, setAssignees] = React.useState<string[] | 'all_sellers'>(() => pickPeople ? [selfEmail] : []);
  const date = choice === 'pick' ? picked : whenDay({ choice, today });
  // Owner decision N14: with a business, «¿Para quién?» is limited to its responsible (or the admin herself) and starts with the responsible.
  const businessChosen = pickPeople && !general && !!business;
  const detail = useQuery({ queryKey: ['commercial-detail', business?.id], queryFn: ({ signal }) => getCommercialDetail(business!.id, { signal }), enabled: businessChosen });
  const scopeAccount = businessChosen && detail.data && String(detail.data.account.id) === business!.id ? detail.data.account : null;
  const actor = { email: selfEmail, role: 'admin' as const };
  // Only people that can be picked: a deactivated or not yet accepted responsible is not in `users`, so the task falls back to the admin.
  const assignable = (email: string) => email === selfEmail || users.some(user => user.email === email);
  const allowed = scopeAccount ? businessTaskAssignees({ account: scopeAccount, actor }).filter(assignable) : null;
  const responsible = scopeAccount ? businessTaskDefaultAssignee({ account: scopeAccount, actor }) : null;
  const inactiveResponsible = !!responsible && !assignable(responsible);
  const preset = responsible && !inactiveResponsible ? responsible : selfEmail;
  // Every time the business scope starts or changes (also after unticking «Tarea general»), «¿Para quién?» goes back to the preset, so
  // no stale «Todos los vendedores» or hidden person is left behind.
  const scopeKey = allowed ? `${business!.id}|${allowed.join(',')}|${preset}` : '';
  React.useEffect(() => { if (scopeKey) setAssignees([preset]); }, [scopeKey, preset]);
  const visibleUsers = allowed ? users.filter(user => allowed.includes(user.email)) : users;
  const scopeHint = scopeAccount ? businessAssigneeHint({ hasResponsible: !!scopeAccount.assignedUserEmail, inactive: inactiveResponsible, responsibleName: users.find(user => user.email === preset && user.email !== selfEmail)?.displayName ?? null }) : '';
  const mutation = useGuardedMutation({
    mutationFn: () => postWork({
      action: 'task_save', title: title.trim(), dueDate: date!, requestKey, general,
      // «Nota (opcional)»: a business note with a business, the task description for a general task.
      ...(general ? { ...(note.trim() ? { description: note.trim() } : {}) } : { accountId: business!.id, ...(note.trim() ? { note: note.trim() } : {}) }),
      ...(withTime && time ? { dueAt: argentinaInstant(`${date}T${time}`).toISOString() } : {}),
      ...(pickPeople ? { assignees } : {}),
    }),
    onSuccess: async result => {
      const count = result.ids?.length ?? 1;
      const withNote = !general && !!note.trim();
      crmSuccess(count > 1 ? `Se crearon ${plural(count, 'tarea', 'tareas')}${withNote ? ' con nota' : ''}` : withNote ? 'Tarea creada con nota' : 'Tarea creada', undefined, `${title.trim()} · ${shortDay({ day: date! })}`);
      await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      onClose();
    },
  });
  const blocked = newTaskBlocked({ title, date, today, general, accountId: business?.id ?? null, admin: pickPeople, assignees, allowedAssignees: allowed })
    || (businessChosen && !allowed ? (detail.error ? 'No pudimos cargar el responsable del negocio' : 'Cargando el responsable del negocio…') : '')
    || (withTime && !time ? 'Elegí la hora o sacala' : '');
  const busy = mutation.isPending;
  const toggleUser = (email: string) => setAssignees(current => current === 'all_sellers' ? [email] : current.includes(email) ? current.filter(item => item !== email) : [...current, email]);
  const sellers = users.filter(user => user.role === 'user').length;
  return <CrmDialog opened busy={busy} onClose={onClose} title="Nueva tarea" description={pickPeople ? undefined : initialBusiness ? `${initialBusiness.name} ${initialBusiness.code}` : 'Para vos'}>
    <form className={dialog.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(); }}>
      {pickPeople && <fieldset className={dialog.step} disabled={busy}>
        <legend className={dialog.stepQ}>¿Para quién?</legend>
        {businessChosen
          ? <small className={dialog.muted} role="status">{scopeHint || (detail.error ? <>No pudimos cargar el responsable del negocio. <button type="button" className={styles.linkButton} onClick={() => void detail.refetch()}>Reintentar</button></> : 'Cargando el responsable del negocio…')}</small>
          : <label className={styles.check}><Checkbox checked={assignees === 'all_sellers'} onChange={event => setAssignees(event.currentTarget.checked ? 'all_sellers' : [selfEmail])}/>Todos los vendedores{sellers ? ` (${sellers})` : ''}</label>}
        {assignees !== 'all_sellers' && (!businessChosen || allowed) && <div className={dialog.seg} role="group" aria-label="Personas">{visibleUsers.map(user => { const on = assignees.includes(user.email);
          return <button key={user.email} type="button" className={`${dialog.opt} ${on ? dialog.optOn : ''}`} aria-pressed={on} onClick={() => toggleUser(user.email)}>{user.email === selfEmail ? `${user.displayName} (vos)` : user.displayName}</button>; })}</div>}
        {!businessChosen && <small className={dialog.muted}>Se crea una tarea separada para cada vendedor elegido. A la vendedora le aparece con la marca “Del admin”.</small>}
      </fieldset>}
      <label className={dialog.field}>¿Qué hay que hacer?<Input autoFocus value={title} maxLength={200} placeholder="Ej.: Llamar para confirmar la visita" onChange={event => setTitle(event.target.value)} disabled={busy}/></label>
      <fieldset className={dialog.step} disabled={busy}>
        <legend className={dialog.stepQ}>¿Cuándo?</legend>
        <div className={dialog.seg}>{whenChoices.map(value => <button key={value} type="button" className={`${dialog.opt} ${choice === value ? dialog.optOn : ''}`} aria-pressed={choice === value} onClick={() => setChoice(value)}>{whenChoiceLabels[value]}</button>)}</div>
        {choice === 'pick' && <label className={dialog.field}>Fecha<CrmDateInput value={picked} min={today} onValueChange={setPicked} required disabled={busy}/></label>}
        {withTime ? <div className={styles.timeRow}><label className={dialog.field}>Hora<CrmTimeInput label="Hora" value={time} onValueChange={setTime} disabled={busy}/></label>
          <Button size="sm" variant="ghost" onClick={() => { setWithTime(false); setTime(''); }}>Sacar hora</Button></div>
          : <button type="button" className={styles.linkButton} onClick={() => setWithTime(true)}>Agregar hora (opcional)</button>}
      </fieldset>
      <fieldset className={dialog.step} disabled={busy}>
        <legend className={dialog.stepQ}>Negocio</legend>
        {!general && <BusinessSearchField admin={admin} value={business} onChange={setBusiness} disabled={busy}/>}
        <label className={styles.check}><Checkbox checked={general} onChange={event => setGeneral(event.currentTarget.checked)}/>Tarea general (sin negocio)</label>
      </fieldset>
      <TaskNoteField className={dialog.field} general={general} value={note} onChange={setNote} disabled={busy}/>
      {mutation.error && <p role="alert" className={dialog.errorText}>{mutation.error.message}</p>}
      <div className={dialog.dialogFoot}>
        {blocked && <small className={dialog.muted}>{blocked}</small>}
        <Button variant="outline" onClick={onClose} disabled={busy} disabledReason="Estamos creando la tarea.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || busy} disabledReason={busy ? 'Estamos creando la tarea.' : blocked}>{busy ? 'Guardando…' : mutation.error ? 'Reintentar' : 'Crear tarea'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
