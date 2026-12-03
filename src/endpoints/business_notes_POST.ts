import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {parseBody} from '../helpers/parseBody';
import {CrmForbidden,assertAccountNoteWritable,assertAccountReadable,lockAccounts} from '../helpers/crmPermissions';
import {setWorkActor} from '../helpers/workAudit';
import {WorkflowError,errorJson,jsonResponse} from '../helpers/workflowHttp';
import {schema,type OutputType} from './business_notes_POST.schema';

/** A retried note (same author, business and text) within this window returns the first one instead of a copy. */
const RETRY_WINDOW_SECONDS=120;

/**
 * POST /_api/business/notes. Create: owner or admin (`canAddBusinessNote`: a note is not a contact, so No contactar does not block it, owner decision N15). `crm_account_notes` has no
 * request key column, so a retry is detected as the same author, business and text within two minutes. Delete: the author or an admin.
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const input=schema.parse(await parseBody(request));
  const result=await db.transaction().execute(async trx=>{
   await setWorkActor(trx,user);
   if(input.action==='delete'){
    const note=await trx.selectFrom('crmAccountNotes').selectAll().where('id','=',input.noteId).where('deletedAt','is',null).forUpdate().executeTakeFirst();
    if(!note)throw new WorkflowError('Esa nota ya no existe.',404);
    if(user.role!=='admin'&&note.authorEmail!==user.email)throw new CrmForbidden('Solo quien escribió la nota o un administrador puede borrarla.');
    const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',String(note.accountId)).executeTakeFirstOrThrow();
    if(user.role==='admin')assertAccountReadable(user,account);else assertAccountNoteWritable(user,account);
    await trx.updateTable('crmAccountNotes').set({deletedAt:sql`now()`}).where('id','=',input.noteId).execute();
    return {id:input.noteId,deleted:true} satisfies OutputType;
   }
   await lockAccounts(trx,[input.accountId]);
   const account=await trx.selectFrom('crmAccounts').selectAll().where('id','=',input.accountId).executeTakeFirst();
   if(!account)throw new WorkflowError('No encontramos ese negocio.',404);
   assertAccountNoteWritable(user,account);
   const retry=await trx.selectFrom('crmAccountNotes').select(['id','createdAt']).where('accountId','=',input.accountId).where('authorEmail','=',user.email).where('body','=',input.body).where('deletedAt','is',null).where('createdAt','>',sql<Date>`now()-make_interval(secs=>${RETRY_WINDOW_SECONDS})`).orderBy('id','desc').executeTakeFirst();
   if(retry)return {id:String(retry.id),createdAt:retry.createdAt} satisfies OutputType;
   const note=await trx.insertInto('crmAccountNotes').values({accountId:input.accountId,authorEmail:user.email,body:input.body}).returning(['id','createdAt']).executeTakeFirstOrThrow();
   return {id:String(note.id),createdAt:note.createdAt} satisfies OutputType;
  });
  return jsonResponse(result);
 }catch(error){return errorJson(error);}
}
