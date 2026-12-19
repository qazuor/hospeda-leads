import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../Button';
import { saveBusinessRequest } from '../../endpoints/business_requests.schema';
import { CrmApiError } from '../../helpers/apiClient';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { REQUEST_STATE_CODES } from '../../helpers/addBusiness';
import { LIST_RETURN_STATE, listReturnPath } from '../../helpers/listReturn';

/** The 403 codes of `assertBusinessVisible` a seller can answer with a request. */
export const BUSINESS_ACCESS_CODES = ['BUSINESS_UNASSIGNED', 'BUSINESS_OTHER_SELLER'] as const;
/** One of {@link BUSINESS_ACCESS_CODES}. */
export type BusinessAccessCode = (typeof BUSINESS_ACCESS_CODES)[number];

/** The access code of a record load error, when it is one a seller can request. */
export function businessAccessCode({ error }: { error: unknown }): BusinessAccessCode | null {
  return error instanceof CrmApiError && error.status === 403 && (BUSINESS_ACCESS_CODES as readonly string[]).includes(error.code ?? '') ? error.code as BusinessAccessCode : null;
}

/** A request a seller can make: `assign` or `transfer`; null when the business cannot be requested (No contactar). */
export type BusinessRequestKind = 'transfer' | 'assign' | null;

/**
 * The request the server expects for this 403 (`requestKind` of the body, review of ac1001ca). Undefined when the server did not say
 * (older servers): the component then falls back to the code.
 */
export function businessAccessRequestKind({ error }: { error: unknown }): BusinessRequestKind | undefined {
  const body = error instanceof CrmApiError ? error.body as { requestKind?: unknown } | undefined : undefined;
  const kind = body && typeof body === 'object' ? body.requestKind : undefined;
  return kind === 'transfer' || kind === 'assign' || kind === null ? kind : undefined;
}

/** The business the 403 is about (the merge target when the record followed a merge); undefined when the server did not say. */
export function businessAccessAccountId({ error }: { error: unknown }): string | undefined {
  const body = error instanceof CrmApiError ? error.body as { accountId?: unknown } | undefined : undefined;
  const id = body && typeof body === 'object' ? body.accountId : undefined;
  return typeof id === 'string' && /^[1-9]\d*$/.test(id) ? id : undefined;
}

/** Smoke 3 m4/m7: what the 403 says about who has the business and whether the seller already asked for it. Never a name. */
export type BusinessAccessFacts = { responsibleIsAdmin: boolean; handedOverByMe: boolean; requestPending: boolean };
/** The {@link BusinessAccessFacts} of a record load error; all false when the server did not send them. */
export function businessAccessFacts({ error }: { error: unknown }): BusinessAccessFacts {
  const body = error instanceof CrmApiError ? error.body as Record<string, unknown> | undefined : undefined;
  const flag = (key: string) => !!body && typeof body === 'object' && body[key] === true;
  return { responsibleIsAdmin: flag('responsibleIsAdmin'), handedOverByMe: flag('handedOverByMe'), requestPending: flag('requestPending') };
}

/** Title, explanation and request button of the no-access screen (smoke 3 m4): the admin is «el admin», never «otro vendedor». */
export function businessAccessCopy({ unassigned, kind, facts }: { unassigned: boolean; kind: BusinessRequestKind; facts: BusinessAccessFacts }): { title: string; explanation: string; action: string } {
  const title = unassigned ? 'Sin responsable' : facts.handedOverByMe ? 'Se lo pasaste al admin' : facts.responsibleIsAdmin ? 'A cargo del admin' : 'A cargo de otro vendedor';
  const action = kind === 'assign' ? 'Pedir que me lo asignen' : facts.handedOverByMe ? 'Pedir que me lo devuelvan' : 'Pedir que me lo pasen';
  const explanation = kind === null ? 'Este negocio pidió no ser contactado, así que no se puede pedir.'
    : unassigned ? 'Este negocio no tiene responsable. Si lo vas a trabajar, pedí que te lo asignen: un admin decide.'
    : kind === 'assign' ? 'Está archivado. Si lo vas a trabajar, pedí que te lo asignen: un admin decide.'
    : facts.handedOverByMe ? 'Le pasaste este negocio al admin, con sus tareas. Si lo querés trabajar de nuevo, pedí que te lo devuelvan: el admin decide.'
    : 'Si lo necesitás, pedí que te lo pasen: un admin decide.';
  return { title, explanation, action };
}

/** Request errors with no point in retrying: the business changed or cannot be requested. */
const TERMINAL_REQUEST_CODES: readonly string[] = ['REQUEST_KIND_CHANGED', 'DO_NOT_CONTACT'];

/** The request errors a seller can recover from by reading them: the state codes (`REQUEST_PENDING`, `ALREADY_OWNED`) and the terminal ones. */
export function businessRequestOutcome({ error }: { error: unknown }): { stateCode: string | null; terminal: boolean } {
  const errorCode = error instanceof CrmApiError ? error.code : undefined;
  return { stateCode: errorCode && REQUEST_STATE_CODES.includes(errorCode) ? errorCode : null, terminal: !!errorCode && TERMINAL_REQUEST_CODES.includes(errorCode) };
}

/**
 * The request a seller sends for a business that is not hers (`transfer` or `assign`), shared by the no-access screen and the read-only
 * banner of the record: one `requestKey` per screen (a retry never duplicates it), loading state and a blocked double submit.
 */
export function useBusinessRequest({ accountId, kind }: { accountId: string; kind: Exclude<BusinessRequestKind, null> }) {
  const [requestKey] = React.useState(() => crypto.randomUUID());
  const request = useGuardedMutation({ mutationFn: () => saveBusinessRequest({ action: 'create', accountId, kind, requestKey }), onSuccess: () => crmSuccess('Pedido enviado', undefined, 'Un admin decide. Te avisamos en Inicio cuando responda.') });
  return { request, ...businessRequestOutcome({ error: request.error }) };
}

/**
 * Smoke 2: a seller who opens a business she cannot see reads why and asks for it with the existing request flow: «Sin responsable» →
 * «Pedir que me lo asignen», another seller's (never named) → «Pedir que me lo pasen». One `requestKey` per screen; an admin decides.
 */
export function BusinessAccessRequest({ accountId, code, requestKind, facts = { responsibleIsAdmin: false, handedOverByMe: false, requestPending: false } }: { accountId: string; code: BusinessAccessCode; requestKind?: BusinessRequestKind; facts?: BusinessAccessFacts }) {
  const unassigned = code === 'BUSINESS_UNASSIGNED';
  // The server's expected kind wins (an archived business of another seller is `assign`); older servers: by code.
  const kind: BusinessRequestKind = requestKind === undefined ? (unassigned ? 'assign' : 'transfer') : requestKind;
  const { request, stateCode, terminal } = useBusinessRequest({ accountId, kind: kind ?? 'transfer' });
  const { title, explanation, action } = businessAccessCopy({ unassigned, kind, facts });
  return <div role="alert">
    <p><b>{title}</b></p>
    <p>{explanation}</p>
    {kind === null || terminal ? null
      : request.isSuccess || stateCode === 'REQUEST_PENDING' || facts.requestPending
      ? <p role="status">{request.isSuccess ? 'Pedido enviado. Te avisamos en Inicio cuando responda.' : 'Ya lo pediste: un admin lo está revisando.'}</p>
      : stateCode === 'ALREADY_OWNED' ? <p role="status">Ya es tuyo. Volvé a abrirlo.</p>
      : <Button disabled={request.isPending} disabledReason="Estamos enviando el pedido." onClick={() => request.mutate()}>{request.isPending ? 'Enviando…' : request.error ? 'Reintentar' : action}</Button>}
    {request.error && !stateCode && <p role="alert">{request.error.message}</p>}
    <Button variant="outline" asChild><Link to={listReturnPath()} state={LIST_RETURN_STATE}>Volver a Mis negocios</Link></Button>
  </div>;
}
