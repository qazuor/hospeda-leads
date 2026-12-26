import {sql,type Kysely,type RawBuilder} from 'kysely';
import type {DB} from './schema';
import type {BusinessStatus} from './businessStatus';
import {normalizeSearchSql} from './searchSql';
import {businessCode,dayText} from './businessWorkflow';
import {accountFamily} from './accountIdentity';
import {businessTimeline} from './businessHistoryServer';
import {acceptedInvitation} from './operationalUsersSql';
import type {LinkCandidate} from './hospedaLinkRules';
import type {AccountPanel,DetailOutput,HospedaClientData,HospedaLinkRow,HospedaLinkStatus,LinkBusinessInfo,ListOutput} from '../endpoints/admin_hospeda_links.schema';

/**
 * Spec 113 phase 1b: reads of «Clientes de Hospeda» (admin only; the endpoints check the role). Rows join the link with the Hospeda
 * projections (user, newest listing of the vertical, client) and the linked business; the detail adds the Hospeda data and the CRM
 * activity of one business (its Historia, pending sale, tasks and other links) so the admin can judge the attribution.
 */

type Row={id:string;version:number;status:HospedaLinkStatus;userId:string;vertical:string;accountId:string|null;candidates:unknown;attribution:'seller'|'none'|null;sellerEmail:string|null;
 commissionBase:'list'|'charged';fichaCompleta:boolean;note:string|null;decidedAt:Date|null;updatedAt:Date;listingName:string|null;listingCity:string|null;listingEmail:string|null;
 listingPhone:string|null;listingWhatsapp:string|null;userName:string|null;userEmail:string|null;userPhone:string|null;userCity:string|null;closed:boolean|null;planName:string|null;
 billingCycle:string|null;trialStatus:'active'|'expired'|'converted'|null;trialEndsAt:Date|null;firstPaymentAt:Date|null;subscriptionStatus:string|null;accountName:string|null;
 accountStatus:BusinessStatus|null;sellerName:string|null;decidedByName:string|null};

const candidatesOf=(value:unknown):LinkCandidate[]=>Array.isArray(value)?value as LinkCandidate[]:[];
const toRow=(r:Row):HospedaLinkRow=>({
 id:String(r.id),version:r.version,status:r.status,userId:r.userId,vertical:r.vertical,listingName:r.listingName,userName:r.userName,city:r.listingCity??r.userCity,
 contact:{email:r.listingEmail??r.userEmail,phone:r.listingWhatsapp??r.listingPhone??r.userPhone},plan:{name:r.planName,cycle:r.billingCycle},
 trial:{status:r.trialStatus,endsAt:r.trialEndsAt},firstPaymentAt:r.firstPaymentAt,subscriptionStatus:r.subscriptionStatus,candidates:candidatesOf(r.candidates),
 account:r.accountId&&r.accountName&&r.accountStatus?{id:String(r.accountId),code:businessCode(r.accountId),name:r.accountName,status:r.accountStatus}:null,
 attribution:r.attribution,sellerEmail:r.sellerEmail,sellerName:r.sellerName,commissionBase:r.commissionBase,fichaCompleta:r.fichaCompleta,note:r.note,decidedAt:r.decidedAt,
 decidedByName:r.decidedByName,updatedAt:r.updatedAt,closed:!!r.closed,
});

/** SELECT of link rows with the given WHERE. */
async function linkRows(database:Kysely<DB>,where:RawBuilder<boolean>,limit:number):Promise<HospedaLinkRow[]> {
 const rows=await sql<Row>`SELECT l.id::text AS id,l.version,l.status,l.user_id,l.vertical,l.account_id::text AS account_id,l.candidates,l.attribution,l.seller_email,l.commission_base,
   l.ficha_completa,l.note,l.decided_at,l.updated_at,x.name AS listing_name,x.city AS listing_city,x.email AS listing_email,x.phone AS listing_phone,x.whatsapp AS listing_whatsapp,
   u.display_name AS user_name,u.email AS user_email,coalesce(u.whatsapp,u.mobile_phone,u.work_phone,u.home_phone) AS user_phone,u.city AS user_city,u.closed,
   c.plan_name,c.billing_cycle,c.trial_status,c.trial_ends_at,c.first_payment_at,c.subscription_status,a.nombre AS account_name,a.status AS account_status,
   su.display_name AS seller_name,du.display_name AS decided_by_name
  FROM hospeda_links l
  LEFT JOIN hospeda_users u ON u.user_id=l.user_id
  LEFT JOIN hospeda_clients c ON c.user_id=l.user_id AND c.vertical=l.vertical
  LEFT JOIN LATERAL (SELECT * FROM hospeda_listings y WHERE y.owner_user_id=l.user_id AND y.vertical=l.vertical ORDER BY y.updated_at DESC LIMIT 1) x ON true
  LEFT JOIN crm_accounts a ON a.id=l.account_id
  LEFT JOIN users su ON su.email=l.seller_email
  LEFT JOIN users du ON du.email=l.decided_by_email
  WHERE ${where} ORDER BY l.updated_at DESC,l.id DESC LIMIT ${limit}`.execute(database);
 return rows.rows.map(toRow);
}

/** Search over listing, user and business names, emails, phones (digits) and the H-number, accent-insensitive (ñ ≠ n). */
/** Longest digit run searched as a phone or H-code (a business id fits a bigint; longer input is not a phone either). */
const MAX_SEARCH_DIGITS=18;

function searchWhere(q:string):RawBuilder<boolean> {
 const like=normalizeSearchSql(sql<string>`${'%'+q+'%'}`);
 const n=(column:RawBuilder<string>)=>sql<boolean>`${normalizeSearchSql(column)} LIKE ${like}`;
 const digits=q.replace(/\D/g,'');
 const code=/^h?\d{1,18}$/i.test(q.trim())?q.trim().replace(/^h/i,''):null;
 const parts=[n(sql`x.name`),n(sql`u.display_name`),n(sql`u.email`),n(sql`x.email`),n(sql`a.nombre`)];
 if(digits.length>=6&&digits.length<=MAX_SEARCH_DIGITS)parts.push(sql<boolean>`(regexp_replace(coalesce(x.phone,'')||' '||coalesce(x.whatsapp,'')||' '||coalesce(u.mobile_phone,'')||' '||coalesce(u.whatsapp,''),'\\D','','g') LIKE ${'%'+digits.slice(-8)+'%'})`);
 if(code)parts.push(sql<boolean>`l.account_id=${code}::bigint`);
 return sql<boolean>`(${sql.join(parts,sql` OR `)})`;
}

/** One tab of the screen (newest change first, at most 200) and the count of every tab. */
export async function listHospedaLinks(database:Kysely<DB>,{status,q,seller}:{status:HospedaLinkStatus;q?:string;seller?:string}):Promise<ListOutput> {
 const filters:RawBuilder<boolean>[]=[sql<boolean>`l.status=${status}`];
 if(q)filters.push(searchWhere(q));
 if(seller)filters.push(sql<boolean>`lower(l.seller_email)=lower(${seller})`);
 const [rows,counts]=await Promise.all([
  linkRows(database,sql<boolean>`${sql.join(filters,sql` AND `)}`,200),
  sql<{status:HospedaLinkStatus;n:number}>`SELECT status,count(*)::int AS n FROM hospeda_links GROUP BY status`.execute(database),
 ]);
 const byStatus=Object.fromEntries(counts.rows.map(r=>[r.status,r.n]));
 return {rows,counts:{suggested:byStatus.suggested??0,confirmed:byStatus.confirmed??0,dismissed:byStatus.dismissed??0}};
}

/** Suggestions waiting for the admin. */
export async function pendingHospedaLinks(database:Kysely<DB>):Promise<number> {
 return (await database.selectFrom('hospedaLinks').select(sql<number>`count(*)::int`.as('n')).where('status','=','suggested').executeTakeFirstOrThrow()).n;
}

/** One link row by id, or undefined. */
export const hospedaLinkRow=async(database:Kysely<DB>,linkId:string):Promise<HospedaLinkRow|undefined>=>(await linkRows(database,sql<boolean>`l.id=${linkId}::bigint`,1))[0];

/** Hospeda data of a client: user, its listings of the vertical, the client projection and how many credits it has. */
async function clientData(database:Kysely<DB>,{userId,vertical}:{userId:string;vertical:string}):Promise<HospedaClientData> {
 const [user,listings,client,payments]=await Promise.all([
  database.selectFrom('hospedaUsers').selectAll().where('userId','=',userId).executeTakeFirst(),
  database.selectFrom('hospedaListings').selectAll().where('ownerUserId','=',userId).where('vertical','=',vertical).orderBy('updatedAt','desc').execute(),
  database.selectFrom('hospedaClients').selectAll().where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst(),
  database.selectFrom('hospedaPayments').select(sql<number>`count(*)::int`.as('n')).where('userId','=',userId).where('vertical','=',vertical).where('releasedAt','is',null).executeTakeFirstOrThrow(),
 ]);
 return {
  user:user?{email:user.email,name:user.displayName??([user.firstName,user.lastName].filter(Boolean).join(' ')||null),phones:[user.mobilePhone,user.whatsapp,user.workPhone,user.homePhone].filter((p):p is string=>!!p),
   city:user.city,region:user.region,createdAt:user.hospedaCreatedAt,closed:user.closed}:null,
  listings:listings.map(l=>({listingId:l.listingId,name:l.name,city:l.city,email:l.email,phone:l.phone,whatsapp:l.whatsapp,status:l.status,publicUrl:l.publicUrl})),
  client:client?{trialStatus:client.trialStatus,trialStartedAt:client.trialStartedAt,trialEndsAt:client.trialEndsAt,planName:client.planName,billingCycle:client.billingCycle,
   subscriptionStatus:client.subscriptionStatus,firstPaymentAt:client.firstPaymentAt}:null,
  payments:payments.n,
 };
}

/** CRM activity of a business for the side panel (null when it does not exist or was trashed / merged). */
export async function hospedaAccountPanel(database:Kysely<DB>,{accountId,viewer}:{accountId:string;viewer:{email:string;role:'admin'|'user'}}):Promise<AccountPanel|null> {
 const account=await database.selectFrom('crmAccounts').selectAll().where('id','=',accountId).where('deletedAt','is',null).where('mergedIntoId','is',null).executeTakeFirst();
 if(!account)return null;
 const [sale,tasks,history,links]=await Promise.all([
  database.selectFrom('crmAccountSales').select(['sellerEmail','soldAt']).where('accountId','=',accountId).where('status','=','pending').executeTakeFirst(),
  database.selectFrom('crmTasks').select(['id','title','dueDate','kind','assignedUserEmail']).where('accountId','=',accountId).where('status','=','pending').where('deletedAt','is',null).orderBy('dueDate').orderBy('id').limit(10).execute(),
  businessTimeline(database,{family:await accountFamily(database,accountId),viewer,limit:40}),
  database.selectFrom('hospedaLinks').select(['id','userId','vertical','status']).where('accountId','=',accountId).orderBy('id').execute(),
 ]);
 const emails=[...new Set([account.assignedUserEmail,sale?.sellerEmail,...tasks.map(t=>t.assignedUserEmail)].filter((e):e is string=>!!e))];
 const names=new Map((emails.length?await database.selectFrom('users').select(['email','displayName']).where('email','in',emails).execute():[]).map(u=>[u.email,u.displayName]));
 return {
  id:String(account.id),code:businessCode(account.id),name:account.nombre,status:account.status,city:account.ciudad,createdAt:account.createdAt,archived:!!account.archivedAt,
  responsible:account.assignedUserEmail?{email:account.assignedUserEmail,name:names.get(account.assignedUserEmail)??account.assignedUserEmail}:null,
  pendingSale:sale?{sellerEmail:sale.sellerEmail,sellerName:sale.sellerEmail?names.get(sale.sellerEmail)??null:null,soldAt:sale.soldAt}:null,
  tasks:tasks.map(t=>({id:String(t.id),title:t.title,dueDate:dayText(t.dueDate),kind:t.kind,assigneeName:t.assignedUserEmail?names.get(t.assignedUserEmail)??null:null})),
  history:history.items,links:links.map(l=>({id:String(l.id),userId:l.userId,vertical:l.vertical,status:l.status})),
 };
}

/** Contact data of the given businesses (trashed and merged ones are left out). */
async function linkBusinesses(database:Kysely<DB>,ids:readonly string[]):Promise<LinkBusinessInfo[]> {
 if(!ids.length)return [];
 const [accounts,contacts,classifications]=await Promise.all([
  database.selectFrom('crmAccounts as a').leftJoin('users as u','u.email','a.assignedUserEmail')
   .select(['a.id','a.status','a.archivedAt','a.tipo','a.ciudad','a.direccion','a.telefono','a.whatsapp','a.email','a.assignedUserEmail','u.displayName'])
   .where('a.id','in',ids).where('a.deletedAt','is',null).where('a.mergedIntoId','is',null).execute(),
  database.selectFrom('crmContacts').select(['accountId','name','position','phone','email']).where('accountId','in',ids).where('deletedAt','is',null).orderBy('isPrimary','desc').orderBy('id').execute(),
  database.selectFrom('crmAccountClassifications').select(['accountId','tipo']).where('accountId','in',ids).execute(),
 ]);
 return accounts.map(a=>{
  const id=String(a.id),own=<T extends {accountId:unknown}>(rows:readonly T[])=>rows.filter(r=>String(r.accountId)===id);
  const rubros=[...new Set(own(classifications).map(c=>c.tipo))];
  return {id,status:a.status,archived:!!a.archivedAt,rubros:rubros.length?rubros:a.tipo?[a.tipo]:[],city:a.ciudad,address:a.direccion,phone:a.telefono,whatsapp:a.whatsapp,email:a.email,
   people:own(contacts).map(c=>({name:c.name,position:c.position,phone:c.phone,email:c.email})),responsibleName:a.displayName??a.assignedUserEmail};
 });
}

/** Detail of a link: the row, the Hospeda data, the contact data of the businesses to choose from, the panel of `accountId` (default: the linked business; none for a suggestion until the admin picks one) and the sellers. */
export async function hospedaLinkDetail(database:Kysely<DB>,{linkId,accountId,viewer}:{linkId:string;accountId?:string;viewer:{email:string;role:'admin'|'user'}}):Promise<DetailOutput|null> {
 const link=await hospedaLinkRow(database,linkId);
 if(!link)return null;
 const panelId=accountId??link.account?.id;
 const businessIds=[...new Set([...link.candidates.map(c=>String(c.accountId)),link.account?.id,panelId].filter((id):id is string=>!!id))];
 const [hospeda,account,businesses,sellers]=await Promise.all([
  clientData(database,{userId:link.userId,vertical:link.vertical}),
  panelId?hospedaAccountPanel(database,{accountId:panelId,viewer}):Promise.resolve(null),
  linkBusinesses(database,businessIds),
  database.selectFrom('users').select(['email','displayName','role']).where('role','=','user').where('deactivatedAt','is',null).where(acceptedInvitation('users')).orderBy('displayName').execute(),
 ]);
 return {link,hospeda,account,businesses,sellers};
}
