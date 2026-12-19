import { Button } from '../Button';
import type { CommercialDetail } from '../../endpoints/commercial.schema';
import { businessAccessCopy, useBusinessRequest } from './BusinessAccessRequest';
import styles from './Business.module.css';

/** Label of the button that asks the admin for a business a seller reads but does not own. */
export const CLAIM_BUSINESS_LABEL = 'Reclamar este negocio';

/**
 * Owner decision 2026-12-19: a seller opens every live business, and the ones that are not hers are read only. This banner says so
 * («A cargo de <nombre>» / «Sin responsable»; option A of 2026-12-19: the responsible is named, falling back to the generic title) and offers «Reclamar este negocio», which sends the
 * existing `transfer` / `assign` request (an admin decides). A pending request shows its state instead; a No contactar business (no kind)
 * keeps the explanation and no button.
 */
export function BusinessReadOnlyBanner({ accountId, access, responsibleName = null }: { accountId: string; access: NonNullable<CommercialDetail['access']>; /** Display name of the responsible (owner decision 2026-12-19, option A: a seller sees who has the business). */ responsibleName?: string | null }) {
  const { requestKind: kind, unassigned, ...facts } = access;
  const { request, stateCode, terminal } = useBusinessRequest({ accountId, kind: kind ?? 'transfer' });
  const copy = businessAccessCopy({ unassigned, kind, facts }), explanation = copy.explanation;
  const title = responsibleName && !unassigned && !facts.handedOverByMe ? `A cargo de ${responsibleName}` : copy.title;
  const pending = request.isSuccess || stateCode === 'REQUEST_PENDING' || facts.requestPending;
  return <div className={`${styles.banner} ${styles.bannerInfo}`} role="status" data-read-only="">
    <div><b>{title}</b> · Lo ves en modo solo lectura.<small>{explanation}</small>
      {request.error && !stateCode && <small role="alert">{request.error.message}</small>}</div>
    {kind === null || terminal ? null
      : pending ? <small>{request.isSuccess ? 'Pedido enviado. Te avisamos en Inicio cuando responda.' : 'Ya lo pediste: un admin lo está revisando.'}</small>
      : stateCode === 'ALREADY_OWNED' ? <small>Ya es tuyo. Volvé a abrirlo.</small>
      : <Button size="sm" disabled={request.isPending} disabledReason="Estamos enviando el pedido." onClick={() => request.mutate()}>{request.isPending ? 'Enviando…' : request.error ? 'Reintentar' : CLAIM_BUSINESS_LABEL}</Button>}
  </div>;
}
