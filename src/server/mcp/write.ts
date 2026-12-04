import {sql,type Selectable,type Transaction} from 'kysely';
import {ZodError} from 'zod';
import type {CallToolResult} from '@modelcontextprotocol/sdk/types.js';
import {db} from '../../helpers/db';
import type {CrmAccounts,DB} from '../../helpers/schema';
import {setWorkActor} from '../../helpers/workAudit';
import {CrmForbidden,lockAccounts} from '../../helpers/crmPermissions';
import {WorkflowError} from '../../helpers/workflowHttp';
import {BusinessFieldsConflict} from '../../helpers/updateBusinessFields';
import {logLine} from '../observability';
import type {WriteToolName} from './writeGate';

/** Error codes of the write tools (spec 112 §Forma de respuesta). Upper case, separate from the read codes of `safe.ts`. */
export type WriteCode='PERMISSION_DENIED'|'VALIDATION'|'NOT_FOUND'|'MERGED'|'DUPLICATE_MATCH'|'DUPLICATE_DO_NOT_CONTACT'|'CONFLICT'|'RATE_LIMITED'|'INTERNAL';
/** A classified write failure. `extra` travels next to `code` and `message` in the tool result (`matches`, `mergedIntoId`, `fields`…). */
export class McpWriteError extends Error{constructor(readonly code:WriteCode,message:string,readonly extra:Readonly<Record<string,unknown>>={}){super(message);this.name='McpWriteError';}}
/** The authenticated admin, as the domain functions receive it: every journal row it writes carries `via:'mcp'` (D8). */
export type WriteActor={readonly id:number;readonly email:string;readonly displayName:string;readonly role:'admin';readonly via:'mcp'};
export type Trx=Transaction<DB>;
/** What an adapter returns: the success body (without `ok`) and the business it touched, for the log only. */
export type WriteOutcome={readonly body:Record<string,unknown>;readonly accountId?:string};

const messages:Record<WriteCode,string>={
 PERMISSION_DENIED:'Tu usuario ya no tiene permiso de administrador en el CRM. No se guardó nada.',
 VALIDATION:'Los datos no son válidos. No se guardó nada.',
 NOT_FOUND:'No existe ese registro o está en la papelera. No se guardó nada.',
 MERGED:'Ese negocio se fusionó con otro. No se guardó nada; usá mergedIntoId si corresponde.',
 DUPLICATE_MATCH:'Hay negocios parecidos. No se guardó nada.',
 DUPLICATE_DO_NOT_CONTACT:'Coincide con un negocio que pidió no ser contactado. No se guardó nada y no se puede confirmar desde el asistente.',
 CONFLICT:'Los datos cambiaron mientras se guardaban. No se guardó nada; volvé a consultar y reintentá.',
 RATE_LIMITED:'Se alcanzó el límite de 30 escrituras cada 10 minutos. No se guardó nada; esperá unos minutos.',
 INTERNAL:'Error interno del CRM. No se guardó nada; probá de nuevo más tarde.',
};
const oneLine=(text:string)=>text.replace(/[\r\n]+/g,' ').trim().slice(0,300);

/**
 * Maps any thrown value to a write code (spec 112 §Mapeo de errores). Only domain messages written for people travel; a plain `Error`
 * becomes `INTERNAL` without its message, and a `ZodError` lists the field paths without values.
 */
export function classifyWriteError(error:unknown):{code:WriteCode;message:string;extra:Record<string,unknown>}{
 if(error instanceof McpWriteError)return {code:error.code,message:oneLine(error.message),extra:{...error.extra}};
 if(error instanceof ZodError){const fields=[...new Set(error.issues.map(i=>i.path.join('.')||'(entrada)'))].slice(0,20);return {code:'VALIDATION',message:oneLine(`Datos inválidos en: ${fields.join(', ')}. No se guardó nada.`),extra:{fields}};}
 if(error instanceof CrmForbidden)return {code:'PERMISSION_DENIED',message:oneLine(error.message||messages.PERMISSION_DENIED),extra:{}};
 if(error instanceof BusinessFieldsConflict)return {code:'CONFLICT',message:messages.CONFLICT,extra:{}};
 if(error instanceof WorkflowError){
  // A duplicate block that reaches this point was not resolved by an adapter: fail closed, never invite a confirmation.
  if(error.code==='DUPLICATE_BLOCKED'||error.code==='DO_NOT_CONTACT')return {code:'DUPLICATE_DO_NOT_CONTACT',message:messages.DUPLICATE_DO_NOT_CONTACT,extra:{}};
  if(error.code==='REQUEST_KEY_REUSED')return {code:'VALIDATION',message:oneLine(error.message),extra:{}};
  if(error.status===404)return {code:'NOT_FOUND',message:oneLine(error.message),extra:{}};
  if(error.status===400)return {code:'VALIDATION',message:oneLine(error.message),extra:{}};
  return {code:'CONFLICT',message:oneLine(error.message),extra:{}};
 }
 return {code:'INTERNAL',message:messages.INTERNAL,extra:{}};
}
/** Default text of a code, for adapters that raise it without a domain message. */
export const writeMessage=(code:WriteCode)=>messages[code];

/** Spec 112 §Límites: at most 30 write calls per admin every 10 minutes, counted in memory per process (one Coolify instance). */
export const WRITE_RATE_LIMIT={max:30,windowMs:10*60*1000} as const;
const calls=new Map<number,number[]>();
/** Counts one call and says whether it is within the limit. A refused call is not counted. */
export function takeWriteSlot({userId,now=Date.now()}:{readonly userId:number;readonly now?:number}):boolean{
 const recent=(calls.get(userId)??[]).filter(t=>now-t<WRITE_RATE_LIMIT.windowMs);
 if(recent.length>=WRITE_RATE_LIMIT.max){calls.set(userId,recent);return false;}
 recent.push(now);calls.set(userId,recent);return true;
}
/** Test helper: forgets every counted call. */
export function resetWriteRateLimit(){calls.clear();}

/** Loads the actor from `auth.userId` inside the transaction, re-validated as an active authorized admin (D1), and locks the row. */
export async function loadWriteActor(trx:Trx,userId:number):Promise<WriteActor>{
 const user=await trx.selectFrom('users').innerJoin('authorizedEmails','users.email','authorizedEmails.email').select(['users.id','users.email','users.displayName']).where('users.id','=',userId).where('users.role','=','admin').where('users.deactivatedAt','is',null).where('authorizedEmails.active','=',true).forShare().executeTakeFirst();
 if(!user)throw new McpWriteError('PERMISSION_DENIED',messages.PERMISSION_DENIED);
 return {id:Number(user.id),email:user.email,displayName:user.displayName,role:'admin',via:'mcp'};
}

/**
 * Business gate of update, reassign and contact (spec 112 §Diseño 4): locks the business; missing or trashed → `NOT_FOUND`, merged →
 * `MERGED` with `mergedIntoId` (never followed, like the reads). No contactar and archived businesses pass (owner decision 2).
 */
export async function businessGate(trx:Trx,businessId:string):Promise<Selectable<CrmAccounts>>{
 await lockAccounts(trx,[businessId]);
 const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',businessId).executeTakeFirst();
 if(!account||account.deletedAt)throw new McpWriteError('NOT_FOUND','No existe ese negocio o está en la papelera. No se guardó nada.');
 if(account.mergedIntoId)throw new McpWriteError('MERGED',messages.MERGED,{mergedIntoId:String(account.mergedIntoId)});
 return account;
}

const text=(body:unknown)=>[{type:'text' as const,text:JSON.stringify(body)}];
/** The failure result: `isError:true` whose text is `{ok:false,code,message,...extra}`. */
export const writeErrorResult=({code,message,extra={}}:{code:WriteCode;message:string;extra?:Record<string,unknown>}):CallToolResult=>({isError:true,content:text({ok:false,code,message,...extra})});

/**
 * Runs one write tool call (spec 112 §Diseño 3): rate limit, one transaction on the main connection with a 10 s statement timeout, the
 * actor re-validated and set for the audit triggers, then the adapter. Any failure rolls everything back. Logs one `mcp_write` event with
 * `{tool,code,durationMs,accountId?}` and never input, names, phones, emails, tokens or raw error messages.
 */
export async function writeWrap({tool,userId,run,database=db}:{readonly tool:WriteToolName;readonly userId:number;readonly run:(ctx:{trx:Trx;actor:WriteActor})=>Promise<WriteOutcome>;readonly database?:typeof db}):Promise<CallToolResult>{
 const started=performance.now(),ms=()=>Math.round(performance.now()-started);
 if(!takeWriteSlot({userId})){logLine('warn',{event:'mcp_write',tool,code:'RATE_LIMITED',durationMs:ms()});return writeErrorResult({code:'RATE_LIMITED',message:messages.RATE_LIMITED});}
 try{
  const outcome=await database.transaction().execute(async trx=>{
   await sql`SET LOCAL statement_timeout TO '10s'`.execute(trx);
   const actor=await loadWriteActor(trx,userId);
   await setWorkActor(trx,actor);
   return run({trx,actor});
  });
  logLine('info',{event:'mcp_write',tool,code:'OK',durationMs:ms(),...(outcome.accountId?{accountId:outcome.accountId}:{})});
  return {content:text({ok:true,...outcome.body})};
 }catch(error){
  const failure=classifyWriteError(error);
  if(failure.code==='INTERNAL')logLine('error',{event:'mcp_write_error',tool,code:'INTERNAL',durationMs:ms()});
  else logLine('warn',{event:'mcp_write',tool,code:failure.code,durationMs:ms()});
  return writeErrorResult(failure);
 }
}
