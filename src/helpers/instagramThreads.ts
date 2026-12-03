import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';
import {normalizeInstagramUsername} from './instagramChat';

/**
 * Spec 97 thread lookups the communication service needs, kept outside the user script module (spec 111: `userscriptInstagram.ts`
 * is rewritten in Phase 5 and must not be on the communication runtime path). Phase 5 should make `userscriptInstagram.ts` reuse these.
 */
type Executor=Kysely<DB>|Transaction<DB>;

/** Decision 12.7: the Hospeda Instagram username from `INSTAGRAM_ACCOUNT_USERNAME`, normalized; null when unset or invalid. */
export function instagramAccountUsername(env:Readonly<Record<string,string|undefined>>=process.env):string|null{return normalizeInstagramUsername(env.INSTAGRAM_ACCOUNT_USERNAME);}

/** The stored thread of `username` for the Hospeda account, or null. */
export async function instagramThreadFor(e:Executor,{viewer,username}:{viewer:string|null;username:string|null}):Promise<string|null>{
 if(!viewer||!username)return null;
 return (await sql<{threadId:string}>`SELECT thread_id AS "threadId" FROM crm_instagram_threads WHERE viewer_username=${viewer} AND username=${username}`.execute(e)).rows[0]?.threadId??null;
}
