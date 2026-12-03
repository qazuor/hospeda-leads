import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { Button } from '../Button';
import { Textarea } from '../Textarea';
import { CrmDialog } from '../ui/CrmDialog';
import layout from '../ui/CrmLayout.module.css';
import { saveBusinessNote } from '../../endpoints/business_notes_POST.schema';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { VOCAB } from '../../content/vocabulary';

/** Business the note is about. */
export type NoteTarget = { id: string; code: string; name: string };

/**
 * Minimal «Nota» dialog of Mis negocios (spec 111 glosario: free text, not a contact). One `requestKey` per opening, so «Reintentar»
 * after an uncertain answer never writes the note twice; the text stays in the field on error.
 */
export function BusinessNoteDialog({ target, onClose }: { target: NoteTarget; onClose: () => void }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [body, setBody] = React.useState('');
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const [error, setError] = React.useState<string | null>(null);
  const mutation = useGuardedMutation({
    mutationFn: () => saveBusinessNote({ accountId: target.id, body: body.trim(), requestKey }),
    onMutate: () => setError(null),
    // Smoke 3 C1: no «Abrir ficha» when the note was written on the record itself.
    onSuccess: async () => { const href = `/accounts/${target.id}`; crmSuccess('Nota guardada', location.pathname.replace(/\/$/, '') === href ? undefined : { label: 'Abrir ficha', href }); await queryClient.invalidateQueries({ queryKey: ['business-timeline', target.id] }); onClose(); },
    onError: (failure: Error) => setError(failure.message || 'No se pudo guardar. Revisá la conexión y reintentá.'),
  });
  const empty = !body.trim(), saving = mutation.isPending;
  return <CrmDialog opened onClose={onClose} busy={saving} title={VOCAB.addNote} description={`${target.name} ${target.code} · La nota queda en la historia del negocio. No cuenta como contacto.`}>
    <form onSubmit={event => { event.preventDefault(); if (!empty) mutation.mutate(); }} style={{ display: 'grid', gap: 12 }}>
      <label className={layout.field}>Nota<Textarea autoFocus value={body} maxLength={4000} rows={5} placeholder="Escribí lo que querés recordar de este negocio" onChange={event => setBody(event.target.value)} disabled={saving}/></label>
      {error && <p role="alert" style={{ margin: 0, color: 'var(--tone-red-ink)' }}>{error}</p>}
      <div className={layout.footer}>
        <Button variant="outline" onClick={onClose} disabled={saving} disabledReason="Estamos guardando la nota.">Cancelar</Button>
        <Button type="submit" disabled={empty || saving} disabledReason={saving ? 'Estamos guardando la nota.' : 'Escribí la nota para guardarla.'}>{saving ? 'Guardando…' : error ? 'Reintentar' : 'Guardar nota'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
