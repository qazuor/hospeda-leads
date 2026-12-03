import {Kysely,PostgresAdapter,PostgresIntrospector,PostgresQueryCompiler,type CompiledQuery,type DatabaseConnection,type QueryResult} from 'kysely';
import type {DB} from './schema';

/** One statement a {@link recordingKysely} received: compiled SQL and its parameters. */
export type RecordedQuery={sql:string;parameters:readonly unknown[]};

/**
 * Test-only Kysely that never touches PostgreSQL: it records every compiled statement and answers with the rows `respond` returns for it.
 * Transactions are no-ops, so `db.transaction().execute(fn)` gives `fn` a real `Transaction<DB>` over the same recorder.
 */
export function recordingKysely({respond=()=>[]}:{respond?:(query:RecordedQuery)=>readonly unknown[]}={}):{db:Kysely<DB>;queries:RecordedQuery[]}{
 const queries:RecordedQuery[]=[];
 const connection:DatabaseConnection={executeQuery:async<R>(q:CompiledQuery)=>{const query={sql:q.sql,parameters:q.parameters};queries.push(query);return {rows:[...respond(query)] as R[]};},streamQuery:async function*<R>():AsyncIterableIterator<QueryResult<R>>{}};
 const db=new Kysely<DB>({dialect:{createAdapter:()=>new PostgresAdapter(),createDriver:()=>({init:async()=>{},acquireConnection:async()=>connection,beginTransaction:async()=>{},commitTransaction:async()=>{},rollbackTransaction:async()=>{},releaseConnection:async()=>{},destroy:async()=>{}}),createIntrospector:k=>new PostgresIntrospector(k),createQueryCompiler:()=>new PostgresQueryCompiler()}});
 return {db,queries};
}

/** Metadata of the `crm_commercial_journal` inserts recorded, in order: the last parameter, an object or a JSON string (`sql` jsonb cast). */
export const journalMetadata=(queries:readonly RecordedQuery[]):Record<string,unknown>[]=>queries.filter(q=>q.sql.startsWith('insert into "crmCommercialJournal"')).map(q=>{
 const value=q.parameters.at(-1);
 if(typeof value==='string')return JSON.parse(value) as Record<string,unknown>;
 if(value&&typeof value==='object')return value as Record<string,unknown>;
 throw new Error(`journal insert without metadata: ${q.sql}`);
});
