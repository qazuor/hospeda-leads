import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../Button';
import { NativeSelect } from '../NativeSelect';
import { CrmDialog } from '../ui/CrmDialog';
import { saveCommercial, type CommercialDetail } from '../../endpoints/commercial.schema';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { sellerGroupNotice } from '../../helpers/sellerGroupNotice';
import { AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import styles from './Business.module.css';

/**
 * «Cambiar responsable» (admin) from the record's «…» menu or the Responsable card, so it is not hidden inside «Editar». Saves only the
 * responsible through `account_save` (the server checks the role, moves linked businesses and pending tasks). Keeps the choice on error.
 */
export function ChangeResponsibleDialog({ detail, onClose }: { detail: CommercialDetail; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { account } = detail;
  const id = String(account.id);
  const current = account.assignedUserEmail ?? '';
  const [email, setEmail] = React.useState(current);
  const mutation = useGuardedMutation({
    mutationFn: (next: string) => saveCommercial({ action: 'account_save', id, nombre: account.nombre, assignedUserEmail: next }),
    onSuccess: async (_result, next) => {
      crmSuccess(`Ahora está a cargo de ${detail.users.find(user => user.email === next)?.displayName ?? next}`);
      onClose();
      await Promise.all([...AFTER_COMMUNICATION_KEYS, 'commercial'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    },
  });
  const linked = detail.sellerGroup && !account.archivedAt && email !== current ? sellerGroupNotice(detail.sellerGroup.members, id) : '';
  const blocked = !email ? 'Elegí quién queda a cargo.' : email === current ? 'Ya está a cargo de esa persona.' : '';
  return <CrmDialog opened busy={mutation.isPending} onClose={onClose} title="Cambiar responsable" description={`${account.nombre} ${account.code}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) mutation.mutate(email); }}>
      <label className={styles.field}>Responsable
        <NativeSelect value={email} disabled={mutation.isPending} onChange={event => setEmail(event.target.value)}>
          {!current && <option value="">Sin responsable</option>}
          {current && !detail.users.some(user => user.email === current) && <option value={current}>{account.responsibleName ?? current}</option>}
          {detail.users.map(user => <option key={user.email} value={user.email}>{user.displayName}</option>)}
        </NativeSelect>
      </label>
      <p className={styles.muted}>Sus tareas pendientes pasan a la nueva persona.</p>
      {linked && <p role="note">También cambia el responsable de: {linked}.</p>}
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending} disabledReason="Estamos guardando.">Cancelar</Button>
        <Button type="submit" disabled={!!blocked || mutation.isPending} disabledReason={mutation.isPending ? 'Estamos guardando.' : blocked}>{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : 'Cambiar responsable'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
