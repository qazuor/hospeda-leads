import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';
import {argentinaMonth} from './earningsReal';
import {computeEarningsBalance,type EarningsBalance} from './earningsBalance';
import {formatArs} from './earningsSimulator';
import {formatDate} from './crmDates';
import {createNotice} from './notices';
import {WorkflowError} from './workflowHttp';
import type {AdminPayoutsOutput,EarnedMonth,PayoutInput,SellerPayout} from '../endpoints/admin_payouts.schema';

/**
 * Spec 113 §Liquidación (P6): payouts the admin records for each seller and the balance «ganado − pagado». Payouts are never deleted:
 * a mistake is voided with a reason (`seller_payouts` refuses any other change). The balance counts the ledger only up to the current
 * Argentina month (see `earningsBalance.ts`).
 */

type Executor=Kysely<DB>|Transaction<DB>;
type PayoutRow={id:string;sellerEmail:string;paidOn:string;amount:number;note:string|null;createdAt:Date;createdByName:string|null;voidedAt:Date|null;voidedByName:string|null;voidReason:string|null};

const payoutSelect=sql`SELECT p.id::text AS id,p.seller_email,p.paid_on::text AS paid_on,p.amount,p.note,p.created_at,cu.display_name AS created_by_name,p.voided_at,vu.display_name AS voided_by_name,p.void_reason
 FROM seller_payouts p LEFT JOIN users cu ON cu.email=p.created_by_email LEFT JOIN users vu ON vu.email=p.voided_by_email`;
const toPayout=(row:PayoutRow):SellerPayout=>({...row,amount:Number(row.amount)});

/** Payouts of one seller (or of everyone), newest payment first. */
export async function listSellerPayouts(executor:Executor,{sellerEmail}:{sellerEmail?:string}={}):Promise<SellerPayout[]> {
 const where=sellerEmail?sql`WHERE lower(p.seller_email)=lower(${sellerEmail})`:sql``;
 return (await sql<PayoutRow>`${payoutSelect} ${where} ORDER BY p.paid_on DESC,p.id DESC`.execute(executor)).rows.map(toPayout);
}

/** Ledger total per seller and month (months without a net amount are skipped). */
async function earnedMonths(executor:Executor,{sellerEmail}:{sellerEmail?:string}={}):Promise<{sellerEmail:string;month:string;total:number}[]> {
 const where=sellerEmail?sql`WHERE lower(seller_email)=lower(${sellerEmail})`:sql``;
 return (await sql<{sellerEmail:string;month:string;total:number}>`SELECT seller_email,earned_month AS month,sum(amount)::int AS total FROM seller_earnings ${where}
  GROUP BY seller_email,earned_month HAVING sum(amount)<>0 ORDER BY earned_month DESC`.execute(executor)).rows;
}

const balanceOf=({months,payouts,currentMonth}:{months:readonly {month:string;total:number}[];payouts:readonly SellerPayout[];currentMonth:string}):EarningsBalance=>
 computeEarningsBalance({months,payouts:payouts.map(p=>({amount:p.amount,voided:!!p.voidedAt})),currentMonth});

/** «Mis ganancias»: the signed-in seller's own payouts and balance. */
export async function sellerPayoutSummary(executor:Executor,{sellerEmail,now=new Date()}:{sellerEmail:string;now?:Date}):Promise<{payouts:SellerPayout[];balance:EarningsBalance}> {
 const [months,payouts]=await Promise.all([earnedMonths(executor,{sellerEmail}),listSellerPayouts(executor,{sellerEmail})]);
 return {payouts,balance:balanceOf({months,payouts,currentMonth:argentinaMonth(now)})};
}

/**
 * Admin «Ganancias» tab: every active seller (role user) plus anyone of any role with ledger rows or payouts (a seller who left or was
 * promoted keeps her history), with the ledger by month, the payouts and the balance. Largest balance first.
 */
export async function adminPayoutsSummary(executor:Executor,{now=new Date()}:{now?:Date}={}):Promise<AdminPayoutsOutput> {
 const currentMonth=argentinaMonth(now);
 const [months,payouts,users]=await Promise.all([earnedMonths(executor),listSellerPayouts(executor),
  executor.selectFrom('users').select(['email','displayName','deactivatedAt','role']).execute()]);
 const byEmail=<T extends {sellerEmail:string}>(rows:readonly T[],email:string)=>rows.filter(r=>r.sellerEmail.toLowerCase()===email.toLowerCase());
 const sellers=users.flatMap(user=>{
  const own=byEmail(months,user.email).map((m):EarnedMonth=>({month:m.month,total:m.total,counted:m.month<=currentMonth})),paid=byEmail(payouts,user.email),active=!user.deactivatedAt;
  const history=own.length>0||paid.length>0,activeSeller=active&&user.role==='user';
  if(!activeSeller&&!history)return [];
  return [{email:user.email,name:user.displayName,active,canRecord:activeSeller||history,months:own,payouts:paid,balance:balanceOf({months:own,payouts:paid,currentMonth})}];
 }).sort((a,b)=>b.balance.balance-a.balance.balance||a.name.localeCompare(b.name,'es'));
 return {currentMonth,sellers};
}

/**
 * Records a payout and notifies the seller (`payout_recorded`). Allowed for an active seller (role user, not deactivated) and for anyone
 * with ledger rows or payouts (a seller who left or was promoted still gets paid what she earned); an admin without history is refused
 * (400). Runs in the caller's transaction. The input is already validated with `payoutInput`.
 */
export async function recordPayout(trx:Transaction<DB>,{input,actor}:{input:Required<Pick<PayoutInput,'sellerEmail'|'paidOn'|'amount'>>&{note?:string|undefined};actor:{email:string}}):Promise<SellerPayout> {
 const seller=await trx.selectFrom('users').select(['email','role','deactivatedAt']).where(sql<boolean>`lower(email)=lower(${input.sellerEmail})`).executeTakeFirst();
 const history=!!seller&&!!(await sql<{found:number}>`SELECT 1 AS found WHERE EXISTS(SELECT 1 FROM seller_earnings WHERE seller_email=${seller.email}) OR EXISTS(SELECT 1 FROM seller_payouts WHERE seller_email=${seller.email})`.execute(trx)).rows[0];
 if(!seller||!(history||(seller.role==='user'&&!seller.deactivatedAt)))throw new WorkflowError('Elegí un vendedor: los pagos se anotan a vendedores activos o a quien ya tiene ganancias o pagos.',400);
 const note=input.note?.trim()||null;
 const inserted=await trx.insertInto('sellerPayouts').values({sellerEmail:seller.email,paidOn:input.paidOn,amount:input.amount,note,createdByEmail:actor.email}).returning('id').executeTakeFirstOrThrow();
 const payout=(await sql<PayoutRow>`${payoutSelect} WHERE p.id=${inserted.id}`.execute(trx)).rows.map(toPayout)[0]!;
 const shortNote=note?` ${note.length>200?`${note.slice(0,199)}…`:note}`:'';
 await createNotice(trx,{userEmail:seller.email,kind:'payout_recorded',link:'/earnings/mine',
  title:`Te anotamos un pago de ${formatArs({amount:payout.amount})}`,body:`Pago del ${formatDate(payout.paidOn)}.${shortNote} Tu saldo a cobrar está en Mis ganancias.`});
 return payout;
}

/** Voids a live payout with a reason: 404 when it does not exist, 409 when it was already voided. No notice to the seller. */
export async function voidPayout(trx:Transaction<DB>,{id,reason,actor}:{id:string;reason:string;actor:{email:string}}):Promise<SellerPayout> {
 const current=await trx.selectFrom('sellerPayouts').select(['id','voidedAt']).where('id','=',id).forUpdate().executeTakeFirst();
 if(!current)throw new WorkflowError('No encontramos ese pago.',404);
 if(current.voidedAt)throw new WorkflowError('Ese pago ya estaba anulado.',409);
 await trx.updateTable('sellerPayouts').set({voidedAt:sql`now()`,voidedByEmail:actor.email,voidReason:reason.trim()}).where('id','=',id).execute();
 return (await sql<PayoutRow>`${payoutSelect} WHERE p.id=${id}`.execute(trx)).rows.map(toPayout)[0]!;
}
