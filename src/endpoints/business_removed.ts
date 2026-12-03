import superjson from 'superjson';
import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {errorResponse} from '../helpers/errorResponse';
import {multiFieldSearchSql} from '../helpers/searchSql';
import {REMOVED_PAGE_SIZE,schema,type OutputType} from './business_removed.schema';

/** Admin list of archived or trashed businesses (spec 111: the old `GET /_api/commercial?archived|deleted` list is gone). */
export async function handle(request:Request){try{
 const {user}=await getServerUserSession(request);
 if(user.role!=='admin')return new Response(superjson.stringify({error:'Solo un administrador puede ver esta lista.'}),{status:403});
 const input=schema.parse(Object.fromEntries(new URL(request.url).searchParams));
 const where=input.kind==='deleted'?sql<boolean>`a.deleted_at is not null`:sql<boolean>`a.archived_at is not null and a.deleted_at is null`;
 const search=input.q?multiFieldSearchSql(['a.nombre','a.ciudad','a.email'],input.q):sql<boolean>`true`;
 const order=input.kind==='deleted'?sql`a.deleted_at desc`:sql`a.archived_at desc`;
 const [rows,count]=await Promise.all([
  sql<{id:string;nombre:string;ciudad:string|null;archivedAt:Date|null;deletedAt:Date|null;deletedByEmail:string|null;deletedByName:string|null;deletionReason:string|null;contactCount:number}>`select a.id::text as id,a.nombre,a.ciudad,a.archived_at as "archivedAt",a.deleted_at as "deletedAt",a.deleted_by_email as "deletedByEmail",(select nullif(btrim(u.display_name),'') from users u where lower(u.email)=lower(a.deleted_by_email) limit 1) as "deletedByName",a.deletion_reason as "deletionReason",(select count(*)::int from crm_contacts c where c.account_id=a.id) as "contactCount" from crm_accounts a where a.merged_into_id is null and ${where} and ${search} order by ${order},a.id desc limit ${REMOVED_PAGE_SIZE} offset ${(input.page-1)*REMOVED_PAGE_SIZE}`.execute(db),
  sql<{n:number}>`select count(*)::int as n from crm_accounts a where a.merged_into_id is null and ${where} and ${search}`.execute(db),
 ]);
 const output:OutputType={rows:rows.rows.map(row=>({...row,code:`H${row.id}`})),total:count.rows[0]?.n??0};
 return new Response(superjson.stringify(output));
 }catch(error){return errorResponse(error);}}
