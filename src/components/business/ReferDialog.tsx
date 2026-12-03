import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../Button';
import { Textarea } from '../Textarea';
import { CrmDialog } from '../ui/CrmDialog';
import { saveCommercial } from '../../endpoints/commercial.schema';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { endReferralLabel, referralModeCopy, referralModes, switchReferralLabel, type ReferralMode } from '../../helpers/referralMode';
import { ADMIN_REVIEW_QUERY_KEY } from '../../helpers/useNavigationBadges';
import { AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import { forgetBusinessQueries } from '../../helpers/businessQueries';
import styles from './Business.module.css';

/**
 * «Derivar al admin» (owner decision 2026-12-02): the seller picks «Pedir ayuda al admin» or «Pasárselo al admin», each explained, and may
 * add a reason. Nothing is preselected, so the choice is explicit. Saves once (double submit blocked), keeps the choice and the reason on
 * error and offers «Reintentar». `onHandedOver` runs after a handover: the seller no longer sees the business.
 */
export function ReferDialog({ accountId, name, code, onClose, onHandedOver }: { accountId: string; name: string; code: string; onClose: () => void; onHandedOver?: () => void }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = React.useState<ReferralMode | null>(null);
  const [note, setNote] = React.useState('');
  const mutation = useGuardedMutation({
    mutationFn: (chosen: ReferralMode) => saveCommercial({ action: 'refer', accountId, referred: true, mode: chosen, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: async (_result, chosen) => {
      crmSuccess(chosen === 'help' ? 'Le pediste ayuda al admin' : 'Se lo pasaste al admin');
      onClose();
      // Smoke 3 m7: a seller who handed it over can no longer open it; drop its record queries so nothing refetches them (403).
      if (chosen === 'handover' && onHandedOver) { forgetBusinessQueries({ queryClient, accountId }); onHandedOver(); }
      await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    },
  });
  const blocked = mode ? '' : 'Elegí cómo lo derivás.';
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title="Derivar al admin" description={`${name} ${code}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (mode) mutation.mutate(mode); }}>
      <fieldset className={styles.referOptions} disabled={mutation.isPending}>
        <legend className={styles.muted}>¿Cómo lo derivás?</legend>
        {referralModes.map(option => <label key={option} className={styles.referOption} data-checked={mode === option || undefined}>
          <input type="radio" name="referral-mode" value={option} checked={mode === option} onChange={() => setMode(option)}/>
          <b>{referralModeCopy[option].title}</b>
          <small>{referralModeCopy[option].description}</small>
        </label>)}
      </fieldset>
      <label className={styles.field}>Motivo (opcional)<Textarea value={note} rows={3} maxLength={1000} placeholder="Ej.: pide hablar con alguien de Hospeda" onChange={event => setNote(event.target.value)} disabled={mutation.isPending}/></label>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos guardando.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || mutation.isPending} disabledReason={mutation.isPending ? 'Estamos guardando.' : blocked}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : mode ? referralModeCopy[mode].title : 'Derivar'}</Button>
      </div>
    </form>
  </CrmDialog>;
}

/** What each admin action on a referred business does, shown before confirming. */
export function referralAdminText({ mode, action }: { mode: ReferralMode; action: 'end' | 'switch' }): { title: string; description: string; success: string } {
  if (action === 'end') return mode === 'help'
    ? { title: endReferralLabel({ mode }), description: 'El negocio sigue con su vendedor, como hasta ahora. Le avisamos que cerraste la ayuda.', success: 'Ayuda cerrada' }
    : { title: endReferralLabel({ mode }), description: 'Vuelve a quien lo derivó, con sus tareas pendientes. Le avisamos.', success: 'Negocio devuelto' };
  return mode === 'help'
    ? { title: switchReferralLabel({ mode }), description: 'El negocio pasa a tu cargo con las tareas pendientes del vendedor. Sale de su lista y le avisamos.', success: 'El negocio pasó al admin' }
    : { title: switchReferralLabel({ mode }), description: 'Vuelve a quien lo derivó con sus tareas pendientes, y vos lo seguís ayudando. Le avisamos.', success: 'Ahora es un pedido de ayuda: el negocio vuelve al vendedor' };
}

/** Admin confirmation of «Cerrar ayuda» / «Devolver al vendedor» (`end`) or the switch to the other mode (`switch`) from the record. */
export function ReferralAdminDialog({ accountId, name, code, mode, action, onClose }: { accountId: string; name: string; code: string; mode: ReferralMode; action: 'end' | 'switch'; onClose: () => void }) {
  const queryClient = useQueryClient();
  const text = referralAdminText({ mode, action });
  const mutation = useGuardedMutation({
    mutationFn: () => action === 'end' ? saveCommercial({ action: 'refer', accountId, referred: false }) : saveCommercial({ action: 'referral_mode', accountId, mode: mode === 'help' ? 'handover' : 'help' }),
    onSuccess: async () => { crmSuccess(text.success); onClose(); await Promise.all([...AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })), queryClient.invalidateQueries({ queryKey: ADMIN_REVIEW_QUERY_KEY })]); },
  });
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title={text.title} description={`${name} ${code}`}>
    <div className={styles.register}>
      <p>{text.description}</p>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos guardando.">Cancelar</Button>
        <Button disabled={mutation.isPending} disabledReason="Estamos guardando." onClick={() => mutation.mutate()}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : text.title}</Button>
      </div>
    </div>
  </CrmDialog>;
}
