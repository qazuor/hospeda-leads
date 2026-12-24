import {sql} from "kysely";
import { db } from "../helpers/db";
import { getServerUserSession } from "../helpers/getServerUserSession";
import {localDay} from "../helpers/workDates";
import {addDaysTo} from '../helpers/businessWorkflow';
import {validateMyStatsPeriod} from '../helpers/myStats';
import {CONTACT_EVIDENCE_STATUSES} from '../helpers/contactEvidence';
import {businessStatuses,type BusinessStatus} from '../helpers/businessStatus';
import {assertAdmin,errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import { schema, type OutputType } from "./analytics_GET.schema";
import {acceptedInvitation} from '../helpers/operationalUsersSql';
import {SALE_STAGE_SQL} from '../helpers/saleStage';

const saleStage=sql.raw(SALE_STAGE_SQL);

/** GET /_api/analytics: admins only. */
export async function handle(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    assertAdmin({user,message:"Solo administradores pueden ver Estadísticas."});
    const input=schema.parse(queryParams(request)),today=localDay();
    const {from,to,start,end}=validateMyStatsPeriod(input.from??addDaysTo(input.to??today,-29),input.to??today);
    // Live, non-archived businesses matching the filters (alias `a`).
    const filters=[sql<boolean>`a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL`,
      ...(input.responsible?[sql<boolean>`a.assigned_user_email=${input.responsible}`]:[]),
      ...(input.city?[sql<boolean>`a.ciudad=${input.city}`]:[]),
      ...(input.type?[sql<boolean>`EXISTS(SELECT 1 FROM crm_account_classifications ac WHERE ac.account_id=a.id AND ac.tipo=${input.type})`]:[])];
    const scope=sql.join(filters,sql` AND `);
    const sellerFilter=input.responsible?sql`AND u.email=${input.responsible}`:sql``;
    const [summary,byStatus,byCity,byType,byResponsible,sales,contacts,sellers,created]=await Promise.all([
      sql<{total:number;unverified:number;dnc:number;phone:number;email:number;web:number;new7:number}>`SELECT count(*)::int total,count(*) FILTER (WHERE a.verified_at IS NULL)::int unverified,count(*) FILTER (WHERE a.do_not_contact)::int dnc,
        count(*) FILTER (WHERE nullif(btrim(coalesce(a.telefono,a.whatsapp,'')),'') IS NOT NULL OR EXISTS(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND nullif(btrim(c.phone),'') IS NOT NULL))::int phone,
        count(*) FILTER (WHERE nullif(btrim(coalesce(a.email,'')),'') IS NOT NULL OR EXISTS(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND nullif(btrim(c.email),'') IS NOT NULL))::int email,
        count(*) FILTER (WHERE nullif(btrim(coalesce(a.sitio_web,'')),'') IS NOT NULL)::int web,count(*) FILTER (WHERE a.created_at>=now()-interval '7 days')::int new7 FROM crm_accounts a WHERE ${scope}`.execute(db),
      sql<{status:BusinessStatus;count:number}>`SELECT a.status,count(*)::int count FROM crm_accounts a WHERE ${scope} GROUP BY a.status`.execute(db),
      sql<{name:string;count:number}>`SELECT a.ciudad name,count(*)::int count FROM crm_accounts a WHERE ${scope} AND nullif(btrim(a.ciudad),'') IS NOT NULL GROUP BY a.ciudad ORDER BY count(*) DESC,a.ciudad LIMIT 15`.execute(db),
      sql<{name:string;count:number}>`SELECT v.name,count(DISTINCT ac.account_id)::int count FROM crm_verticals v LEFT JOIN crm_account_classifications ac ON ac.tipo=v.name AND ac.account_id IN (SELECT a.id FROM crm_accounts a WHERE ${scope}) WHERE v.active GROUP BY v.name,v.sort_order ORDER BY v.sort_order`.execute(db),
      sql<{name:string;count:number}>`SELECT coalesce(u.display_name,a.assigned_user_email,'Sin responsable') name,count(*)::int count FROM crm_accounts a LEFT JOIN users u ON u.email=a.assigned_user_email WHERE ${scope} GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 15`.execute(db),
      sql<{pending:number;trial:number;confirmed:number;rejected:number}>`SELECT count(*) FILTER (WHERE ${saleStage}='pending')::int pending,count(*) FILTER (WHERE ${saleStage}='trial')::int trial,count(*) FILTER (WHERE ${saleStage}='confirmed')::int confirmed,count(*) FILTER (WHERE ${saleStage}='rejected')::int rejected
        FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.sold_at>=${start} AND s.sold_at<${end} AND a.deleted_at IS NULL ${input.responsible?sql`AND s.seller_email=${input.responsible}`:sql``}`.execute(db),
      sql<{count:number}>`SELECT count(*)::int count FROM (${contactEvents({start,end})}) e ${input.responsible?sql`WHERE e.actor=${input.responsible}`:sql``}`.execute(db),
      sql<{email:string;name:string;businesses:number;contacts:number;salesConfirmed:number;salesPending:number;salesTrial:number;tasksDone:number;tasksOverdue:number}>`
        WITH ev AS (${contactEvents({start,end})})
        SELECT u.email,u.display_name name,
          (SELECT count(*)::int FROM crm_accounts a WHERE a.assigned_user_email=u.email AND ${scope}) businesses,
          (SELECT count(*)::int FROM ev WHERE ev.actor=u.email) contacts,
          (SELECT count(*)::int FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email=u.email AND ${saleStage}='confirmed' AND s.sold_at>=${start} AND s.sold_at<${end} AND a.deleted_at IS NULL) "salesConfirmed",
          (SELECT count(*)::int FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email=u.email AND s.status='pending' AND s.sold_at>=${start} AND s.sold_at<${end} AND a.deleted_at IS NULL) "salesPending",
          (SELECT count(*)::int FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email=u.email AND ${saleStage}='trial' AND s.sold_at>=${start} AND s.sold_at<${end} AND a.deleted_at IS NULL) "salesTrial",
          (SELECT count(*)::int FROM crm_tasks t WHERE t.assigned_user_email=u.email AND t.deleted_at IS NULL AND t.status='completed' AND t.completed_at>=${start} AND t.completed_at<${end}) "tasksDone",
          (SELECT count(*)::int FROM crm_tasks t WHERE t.assigned_user_email=u.email AND t.deleted_at IS NULL AND t.status='pending' AND t.due_date<${today}::date) "tasksOverdue"
        FROM users u WHERE u.deactivated_at IS NULL AND u.role='user' AND ${acceptedInvitation('u')} ${sellerFilter} ORDER BY u.display_name,u.email`.execute(db),
      sql<{date:string;count:number}>`SELECT (a.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date::text date,count(*)::int count FROM crm_accounts a WHERE ${scope} AND a.created_at>=${start} AND a.created_at<${end} GROUP BY 1 ORDER BY 1`.execute(db),
    ]);
    const s=summary.rows[0]!,statusCounts=new Map(byStatus.rows.map(row=>[row.status,row.count]));
    const out:OutputType={period:{from,to},total:s.total,unverified:s.unverified,doNotContact:s.dnc,withPhone:s.phone,withEmail:s.email,withWebsite:s.web,new7:s.new7,
      byStatus:businessStatuses.map(status=>({status,count:statusCounts.get(status)??0})),byCity:byCity.rows,byType:byType.rows,byResponsible:byResponsible.rows,
      sales:sales.rows[0]??{pending:0,trial:0,confirmed:0,rejected:0},contacts:contacts.rows[0]?.count??0,sellers:sellers.rows,createdByDay:created.rows};
    return jsonResponse(out);
  }catch(error){
    return errorJson(error);
  }
}

/** Contact events of the period with their actor: registered communications, sent messages and captured human incoming messages (as «Mis estadísticas»). */
function contactEvents({start,end}:{start:Date;end:Date}){
  return sql`SELECT x.actor_email actor FROM crm_activities x JOIN crm_accounts a ON a.id=x.account_id WHERE x.how IS NOT NULL AND x.deleted_at IS NULL AND x.occurred_at>=${start} AND x.occurred_at<${end} AND a.deleted_at IS NULL
   UNION ALL SELECT m.owner_email FROM crm_messages m JOIN crm_accounts a ON a.id=m.account_id WHERE m.status=ANY(${[...CONTACT_EVIDENCE_STATUSES]}::text[]) AND coalesce(m.completed_at,m.created_at)>=${start} AND coalesce(m.completed_at,m.created_at)<${end} AND a.deleted_at IS NULL
   UNION ALL SELECT i.captured_by_email FROM crm_inbound_messages i JOIN crm_accounts a ON a.id=i.account_id WHERE i.status IN ('pending_review','registered') AND NOT i.is_automatic AND i.received_at>=${start} AND i.received_at<${end} AND a.deleted_at IS NULL`;
}
