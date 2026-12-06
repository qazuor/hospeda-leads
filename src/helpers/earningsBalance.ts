/**
 * Spec 113 §Liquidación: what a seller still has to collect. Pure, shared by «Mis ganancias» and the admin «Ganancias» tab.
 * Earned counts only ledger months up to the current Argentina month: rows written ahead (the second half of an annual plan, a
 * continuity or quantity bonus of a later month) are not owed yet. Voided payouts do not count. Payouts are not tied to months or rows.
 */

/** Earned to date, paid and the difference (whole pesos; the balance is negative when the seller was paid ahead). */
export type EarningsBalance={readonly earned:number;readonly paid:number;readonly balance:number};

/** Balance of one seller from her ledger totals per month and her payouts. */
export function computeEarningsBalance({months,payouts,currentMonth}:{months:readonly {month:string;total:number}[];payouts:readonly {amount:number;voided:boolean}[];currentMonth:string}):EarningsBalance {
 const earned=months.reduce((sum,m)=>m.month<=currentMonth?sum+m.total:sum,0);
 const paid=payouts.reduce((sum,p)=>p.voided?sum:sum+p.amount,0);
 return {earned,paid,balance:earned-paid};
}

/** Short rule shown next to the balance. */
export const BALANCE_RULE='Incluye lo ganado hasta este mes; lo que ya está ganado para meses próximos se suma cuando llega ese mes. Los pagos anulados no cuentan.';
