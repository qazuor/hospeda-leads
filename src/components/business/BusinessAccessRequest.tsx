import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../Button';
import { saveBusinessRequest } from '../../endpoints/business_requests.schema';
import { CrmApiError } from '../../helpers/apiClient';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { REQUEST_STATE_CODES } from '../../helpers/addBusiness';

/** The 403 codes of `assertBusinessVisible` a seller can answer with a request. */
export const BUSINESS_ACCESS_CODES = ['BUSINESS_UNASSIGNED', 'BUSINESS_OTHER_SELLER'] as const;
/** One of {@link BUSINESS_ACCESS_CODES}. */
export type BusinessAccessCode = (typeof BUSINESS_ACCESS_CODES)[number];

/** The access code of a record load error, when it is one a seller can request. */
export function businessAccessCode({ error }: { error: unknown }): BusinessAccessCode | null {
  return error instanceof CrmApiError && error.status === 403 && (BUSINESS_ACCESS_CODES as readonly string[]).includes(error.code ?? '') ? error.code as BusinessAccessCode : null;
}

/**
 * Smoke 2: a seller who opens a business she cannot see reads why and asks for it with the existing request flow: «Sin responsable» →
 * «Pedir que me lo asignen», another seller's (never named) → «Pedir que me lo pasen». One `requestKey` per screen; an admin decides.
 */
export function BusinessAccessRequest({ accountId, code }: { accountId: string; code: BusinessAccessCode }) {
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const unassigned = code === 'BUSINESS_UNASSIGNED';
  const request = useGuardedMutation({ mutationFn: () => saveBusinessRequest({ action: 'create', accountId, kind: unassigned ? 'assign' : 'transfer', requestKey }), onSuccess: () => crmSuccess('Pedido enviado', undefined, 'Un admin decide. Te avisamos en Inicio cuando responda.') });
  const errorCode = request.error instanceof CrmApiError ? request.error.code : undefined;
  const stateCode = errorCode && REQUEST_STATE_CODES.includes(errorCode) ? errorCode : null;
  return <div role="alert">
    <p><b>{unassigned ? 'Sin responsable' : 'A cargo de otro vendedor'}</b></p>
    <p>{unassigned ? 'Este negocio no tiene responsable. Si lo vas a trabajar, pedí que te lo asignen: un admin decide.' : 'Si lo necesitás, pedí que te lo pasen: un admin decide.'}</p>
    {request.isSuccess || stateCode === 'REQUEST_PENDING'
      ? <p role="status">{request.isSuccess ? 'Pedido enviado. Te avisamos en Inicio cuando responda.' : 'Ya lo pediste: un admin lo está revisando.'}</p>
      : stateCode === 'ALREADY_OWNED' ? <p role="status">Ya es tuyo. Volvé a abrirlo.</p>
      : <Button disabled={request.isPending} disabledReason="Estamos enviando el pedido." onClick={() => request.mutate()}>{request.isPending ? 'Enviando…' : request.error ? 'Reintentar' : unassigned ? 'Pedir que me lo asignen' : 'Pedir que me lo pasen'}</Button>}
    {request.error && !stateCode && <p role="alert">{request.error.message}</p>}
    <Button variant="outline" asChild><Link to="/accounts">Volver a Mis negocios</Link></Button>
  </div>;
}
