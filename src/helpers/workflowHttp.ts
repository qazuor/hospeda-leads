import superjson from 'superjson';
import {NoResultError} from 'kysely';
import {ZodError} from 'zod';
import {NotAuthenticatedError} from './getSetServerSession';
import {CrmForbidden} from './crmPermissions';
import {DO_NOT_CONTACT_READ_ONLY} from './doNotContactPermission';
import {crmError,fallbackStatus} from './crmErrors';

/**
 * Spec 111 (§API): typed errors and SuperJSON responses shared by the business workflow endpoints. Errors are `{error, code?}`:
 * 400 validation, 401 no session, 403 `CrmForbidden`, 404 missing, 409 conflict or duplicate.
 */

/** A business-rule failure with its HTTP status and optional machine code (`STATUS_CHANGED`, `OUTCOME_NOT_ALLOWED`, …). */
export class WorkflowError extends Error {
 constructor(message:string,readonly status:400|404|409,readonly code?:string,readonly extra?:Record<string,unknown>){super(message);this.name='WorkflowError';}
}

/** 409 «El negocio cambió mientras lo editabas» (expectedStatus / expectedUpdatedAt mismatch). */
export const STATUS_CHANGED_MESSAGE='El negocio cambió mientras lo editabas. Cargá lo último y volvé a intentar.';

/** SuperJSON response with the given status. */
export const jsonResponse=(value:unknown,status=200):Response=>new Response(superjson.stringify(value),{status,headers:{'Content-Type':'application/json'}});

/** Maps any thrown value to the `{error, code?}` contract. `DO_NOT_CONTACT_READ_ONLY` is returned as a code on its 403. */
export function errorJson(error:unknown):Response {
 if(error instanceof NotAuthenticatedError)return jsonResponse({error:crmError(error)},401);
 if(error instanceof CrmForbidden)return jsonResponse({...error.details,error:error.message,...(error.code?{code:error.code}:error.message===DO_NOT_CONTACT_READ_ONLY?{code:'DO_NOT_CONTACT_READ_ONLY'}:{})},403);
 if(error instanceof WorkflowError)return jsonResponse({error:error.message,...(error.code?{code:error.code}:{}),...(error.extra??{})},error.status);
 if(error instanceof NoResultError)return jsonResponse({error:'No encontramos ese registro. Puede que lo hayan borrado.'},404);
 if(error instanceof ZodError)return jsonResponse({error:crmError(error)},400);
 return jsonResponse({error:crmError(error)},fallbackStatus(error));
}

/** Throws 403 unless the user is an admin. */
export function assertAdmin({user,message='Solo un administrador puede hacer esto.'}:{user:{role:'admin'|'user'};message?:string}):void {
 if(user.role!=='admin')throw new CrmForbidden(message);
}

/** Reads the query string of a GET request as a plain object. */
export const queryParams=(request:Request):Record<string,string>=>Object.fromEntries(new URL(request.url).searchParams);
