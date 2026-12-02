import { Button } from '../Button';
import { Textarea } from '../Textarea';
import { CrmDialog } from '../ui/CrmDialog';
import layout from '../ui/CrmLayout.module.css';

/** Longest «¿Por qué es otro negocio?» the server accepts (`newBusinessReasonSchema`). */
export const OTHER_BUSINESS_REASON_MAX = 500;

/**
 * «Es otro negocio, pedirle al admin» (owner decision N2): an optional «¿Por qué es otro negocio?» before sending the request. The page
 * owns the request (its key and the draft) and the reason, so a failed send keeps the text and «Reintentar» resends the same request.
 */
export function OtherBusinessDialog({ reason, onReason, busy, error, onSend, onClose }: { reason: string; onReason: (value: string) => void; busy: boolean; error: string | null; onSend: () => void; onClose: () => void }) {
  return <CrmDialog opened onClose={onClose} busy={busy} title="Es otro negocio" description="Un admin revisa el pedido. Si ve que es otro negocio, lo crea a tu nombre y te avisamos en Inicio.">
    <form onSubmit={event => { event.preventDefault(); if (!busy) onSend(); }} style={{ display: 'grid', gap: 12 }}>
      <label className={layout.field}>¿Por qué es otro negocio? (opcional)<Textarea autoFocus value={reason} maxLength={OTHER_BUSINESS_REASON_MAX} rows={4} placeholder="Mismo nombre pero otra dirección, otro dueño…" onChange={event => onReason(event.target.value)} disabled={busy}/></label>
      {error && <p role="alert" style={{ margin: 0, color: 'var(--tone-red-ink)' }}>{error}</p>}
      <div className={layout.footer}>
        <Button variant="outline" onClick={onClose} disabled={busy} disabledReason="Estamos enviando el pedido.">Cancelar</Button>
        <Button type="submit" disabled={busy} disabledReason="Estamos enviando el pedido.">{busy ? 'Enviando…' : error ? 'Reintentar' : 'Enviar'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
