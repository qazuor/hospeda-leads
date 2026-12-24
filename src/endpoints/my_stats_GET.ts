import superjson from 'superjson';
import {sql,type Transaction} from 'kysely';
import {db} from '../helpers/db';
import type {DB} from '../helpers/schema';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {NotAuthenticatedError} from '../helpers/getSetServerSession';
import {crmError,fallbackStatus} from '../helpers/crmErrors';
import {CONTACT_EVIDENCE_STATUSES} from '../helpers/contactEvidence';
import {buildMyStatsSeries,validateMyStatsPeriod} from '../helpers/myStats';
import {scopeSql} from '../helpers/myBusinesses';
import {schema,type OutputType} from './my_stats_GET.schema';
import {SALE_STAGE_SQL} from '../helpers/saleStage';

const saleStage=sql.raw(SALE_STAGE_SQL);

const reply=(data:unknown,status=200)=>new Response(superjson.stringify(data),{status,headers:{'Content-Type':'application/json'}});
/** Returns aggregate statistics for the session user only. */
export async function handle(request:Request){
 try{
  const {user}=await getServerUserSession(request),params=new URL(request.url).searchParams;
  // The role check runs before validation: any `user` from a seller is a 403, even a malformed one.
  if(params.has('user')&&user.role!=='admin')return reply({error:'Solo un administrador puede ver las estadísticas de otra persona.'},403);
  const input=schema.parse(Object.fromEntries(params.entries())),{from,to}=input,period=validateMyStatsPeriod(from,to);
  const result=await db.transaction().execute(async trx=>{
   await sql`SET TRANSACTION READ ONLY`.execute(trx);
   const email=input.user===undefined?user.email:(await trx.selectFrom('users').select('email').where('id','=',Number(input.user)).where('deactivatedAt','is',null).executeTakeFirst())?.email;
   if(!email)throw new Error('Ese usuario no existe o está inactivo.');
   const today=(await sql<{today:string}>`SELECT to_char(now() AT TIME ZONE 'America/Argentina/Buenos_Aires','YYYY-MM-DD') today`.execute(trx)).rows[0]!.today;
   const liveAccounts=sql`a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL`;
   const [work,businesses,sales,notInterested,contacts,series,firstContact]=await Promise.all([
    sql<{completed:string;overdue:string;today:string}>`SELECT count(*) FILTER(WHERE t.status='completed' AND t.completed_at>=${period.start} AND t.completed_at<${period.end} AND (t.account_id IS NULL OR a.deleted_at IS NULL)) completed,count(*) FILTER(WHERE t.status='pending' AND (t.due_date<${today}::date OR (t.due_at IS NOT NULL AND t.due_at<now())) AND (t.account_id IS NULL OR ${liveAccounts})) overdue,count(*) FILTER(WHERE t.status='pending' AND t.due_date=${today}::date AND (t.due_at IS NULL OR t.due_at>=now()) AND (t.account_id IS NULL OR ${liveAccounts})) today FROM crm_tasks t LEFT JOIN crm_accounts a ON a.id=t.account_id WHERE t.assigned_user_email=${email} AND t.deleted_at IS NULL`.execute(trx),
    sql<{status:string;count:string;dnc:string}>`SELECT a.status,count(*)::text count,count(*) FILTER(WHERE a.do_not_contact)::text dnc FROM crm_accounts a WHERE ${scopeSql({scope:{kind:'own',email}})} AND ${liveAccounts} GROUP BY a.status`.execute(trx),
    sql<{pending:string;trial:string;confirmed:string;rejected:string}>`SELECT count(*) FILTER(WHERE ${saleStage}='pending')::text pending,count(*) FILTER(WHERE ${saleStage}='trial')::text trial,count(*) FILTER(WHERE ${saleStage}='confirmed')::text confirmed,count(*) FILTER(WHERE ${saleStage}='rejected')::text rejected FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email=${email} AND s.sold_at>=${period.start} AND s.sold_at<${period.end} AND a.deleted_at IS NULL`.execute(trx),
    sql<{count:string}>`SELECT count(*)::text count FROM crm_commercial_journal j JOIN crm_accounts a ON a.id=j.account_id WHERE j.actor_email=${email} AND j.action='business_status_changed' AND j.metadata->'after'->>'status'='not_interested' AND j.created_at>=${period.start} AND j.created_at<${period.end} AND a.deleted_at IS NULL`.execute(trx),
    evidenceEvents(trx,email,period.start,period.end),
    sql<{period:string;contacts:string;won:string}>`WITH ev AS (${evidenceUnion({email,start:period.start,end:period.end})}), wins AS (SELECT (s.sold_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date d,count(*) n FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email=${email} AND ${saleStage}='confirmed' AND s.sold_at>=${period.start} AND s.sold_at<${period.end} AND a.deleted_at IS NULL GROUP BY 1), days AS (SELECT (at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date d,count(*) n FROM ev GROUP BY 1) SELECT coalesce(days.d,wins.d)::text period,coalesce(days.n,0)::text contacts,coalesce(wins.n,0)::text won FROM days FULL JOIN wins USING(d) ORDER BY 1`.execute(trx),
    sql<{average:string|null;samples:string}>`WITH mine AS (SELECT a.id,a.created_at FROM crm_accounts a WHERE a.assigned_user_email=${email} AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.created_at>=${period.start} AND a.created_at<${period.end}), ev AS (${evidenceUnion({email:null,start:null,end:null})}), firsts AS (SELECT m.id,m.created_at,min(e.at) first_at FROM mine m JOIN ev e ON e.account_id=m.id GROUP BY m.id,m.created_at) SELECT avg(greatest(0,(first_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date-(created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date))::text average,count(*)::text samples FROM firsts`.execute(trx)
   ]);
   const contactCounts=contacts.rows[0]??{events:'0',businesses:'0'},saleRow=sales.rows[0];
   const byStatus=businesses.rows.map(r=>({status:r.status??'new',count:Number(r.count)}));
   return {period:{from,to},asOf:today,work:{completed:Number(work.rows[0]?.completed??0),overdue:Number(work.rows[0]?.overdue??0),today:Number(work.rows[0]?.today??0)},businesses:{total:byStatus.reduce((sum,r)=>sum+r.count,0),doNotContact:businesses.rows.reduce((sum,r)=>sum+Number(r.dnc??0),0),byStatus},sales:{pending:Number(saleRow?.pending??0),trial:Number(saleRow?.trial??0),confirmed:Number(saleRow?.confirmed??0),rejected:Number(saleRow?.rejected??0)},notInterested:Number(notInterested.rows[0]?.count??0),contacts:{events:Number(contactCounts.events),businesses:Number(contactCounts.businesses),firstContactAverageDays:firstContact.rows[0]?.average===null?null:Number(firstContact.rows[0]?.average??0),firstContactSamples:Number(firstContact.rows[0]?.samples??0)},series:buildMyStatsSeries(from,to,series.rows.map(r=>({period:r.period,contacts:Number(r.contacts),won:Number(r.won)})))} satisfies OutputType;
  });
  return reply(result);
 }catch(e){return reply({error:crmError(e)},e instanceof NotAuthenticatedError?401:fallbackStatus(e));}
}
/** Contact evidence counts events by their recorded actor, not by current business assignment. */
async function evidenceEvents(trx:Transaction<DB>,email:string,start:Date,end:Date){
 return sql<{events:string;businesses:string}>`WITH events AS (${evidenceUnion({email,start,end})}) SELECT count(*)::text events,count(DISTINCT account_id)::text businesses FROM events`.execute(trx);
}
/** Evidence filters: the actor (null = anyone) and an optional `[start,end)` window. */
type EvidenceScope={email:string|null;start:Date|null;end:Date|null};
/**
 * One row per real contact (spec 111): a registered communication («Registrar comunicación», `how` set), a sent message (dated when it was
 * completed, so a later reply does not move it to another period) and a non-automatic incoming message the user captured. Rows of
 * businesses in the trash are dropped (spec 109 D3).
 */
function evidenceUnion({email,start,end}:EvidenceScope){
 const actor=(column:string)=>email===null?sql`TRUE`:sql`${sql.ref(column)}=${email}`;
 const window=(at:ReturnType<typeof sql.raw>)=>sql`${start===null?sql`TRUE`:sql`${at}>=${start}`} AND ${end===null?sql`TRUE`:sql`${at}<${end}`}`;
 const sentAt=sql.raw('coalesce(m.completed_at,m.created_at)');
 return sql`SELECT 'message'::text kind,m.account_id,${sentAt} at FROM crm_messages m JOIN crm_accounts a ON a.id=m.account_id WHERE ${actor('m.owner_email')} AND m.status=ANY(${[...CONTACT_EVIDENCE_STATUSES]}::text[]) AND ${window(sentAt)} AND a.deleted_at IS NULL
 UNION ALL SELECT 'communication',x.account_id,x.occurred_at FROM crm_activities x JOIN crm_accounts a ON a.id=x.account_id WHERE ${actor('x.actor_email')} AND x.how IS NOT NULL AND x.deleted_at IS NULL AND ${window(sql.raw('x.occurred_at'))} AND a.deleted_at IS NULL
 UNION ALL SELECT 'inbound',i.account_id,i.received_at FROM crm_inbound_messages i JOIN crm_accounts a ON a.id=i.account_id WHERE ${actor('i.captured_by_email')} AND i.status IN('pending_review','registered') AND i.is_automatic=false AND ${window(sql.raw('i.received_at'))} AND a.deleted_at IS NULL`;
}
