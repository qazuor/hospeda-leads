import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';

/**
 * «No son duplicados» (owner decision 2026-12-02, migration 078): pairs of businesses an admin reviewed, excluded from Duplicados. A pair is
 * stored once in id order. Each new pair is journaled on both businesses (`business_not_duplicate`) with the reason and where it came from.
 */

type Executor=Kysely<DB>|Transaction<DB>;
/** Where a pair was marked: the manual action of Duplicados, or the approval of an «Es otro negocio» request. */
export type NotDuplicateSource='manual'|'new_business_request';

/** Key of a pair, in id order: «12-40». */
export const notDuplicatePairKey=(a:string|number|bigint,b:string|number|bigint):string=>{const [x,y]=[BigInt(a),BigInt(b)].sort((p,q)=>p<q?-1:p>q?1:0);return `${x}-${y}`;};

/** Every reviewed pair as keys (see `notDuplicatePairKey`). */
export async function loadNotDuplicatePairs(executor:Executor):Promise<Set<string>> {
 const rows=await executor.selectFrom('crmBusinessNotDuplicates').select(['accountA','accountB']).execute();
 return new Set(rows.map(row=>notDuplicatePairKey(row.accountA,row.accountB)));
}

/**
 * Marks `accountId` as not a duplicate of each of `otherIds` (itself and repeats are skipped). Already reviewed pairs are left as they are.
 * Returns the number of new pairs. Runs in the caller's transaction, after its permission checks.
 */
export async function markNotDuplicates(trx:Transaction<DB>,{accountId,otherIds,reason=null,source,actor}:{accountId:string;otherIds:readonly string[];reason?:string|null;source:NotDuplicateSource;actor:{email:string;displayName:string}}):Promise<number> {
 let created=0;
 for(const other of [...new Set(otherIds)].filter(id=>id!==accountId)){
  const [a,b]=notDuplicatePairKey(accountId,other).split('-') as [string,string];
  const row=await trx.insertInto('crmBusinessNotDuplicates').values({accountA:a,accountB:b,reason:reason?.trim()||null,source,decidedByEmail:actor.email}).onConflict(oc=>oc.columns(['accountA','accountB']).doNothing()).returning('id').executeTakeFirst();
  if(!row)continue;
  created++;
  for(const [self,peer] of [[a,b],[b,a]] as const)await trx.insertInto('crmCommercialJournal').values({accountId:self,contactId:null,action:'business_not_duplicate',actorEmail:actor.email,actorName:actor.displayName,
   metadata:sql`${JSON.stringify({otherAccountId:peer,reason:reason?.trim()||null,source})}::text::jsonb`}).execute();
 }
 return created;
}
