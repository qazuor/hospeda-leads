import type {Transaction} from 'kysely';
import type {DB} from './schema';

/** Inserts one live business note authored by `authorEmail`. The caller already locked the business and checked `assertAccountNoteWritable`. */
export async function insertBusinessNote(trx:Transaction<DB>,{accountId,authorEmail,body}:{accountId:string;authorEmail:string;body:string}):Promise<{id:string;createdAt:Date}> {
 const note=await trx.insertInto('crmAccountNotes').values({accountId,authorEmail,body}).returning(['id','createdAt']).executeTakeFirstOrThrow();
 return {id:String(note.id),createdAt:note.createdAt};
}
