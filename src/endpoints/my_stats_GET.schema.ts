import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';

/** Calendar day in Argentina, serialized as YYYY-MM-DD. */
export const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Strict query contract for the seller's private statistics. `user` (a user id) is admin-only: it shows that user's numbers. */
export const schema=z.object({from:day,to:day,user:z.string().regex(/^[1-9]\d{0,9}$/).refine(value=>Number(value)<=2147483647).optional()}).strict();
export type MyStatsInput=z.infer<typeof schema>;
/**
 * Spec 111: `managements` is replaced by `sales` (by `sold_at`, the day it accepted, in the period, grouped by `saleStage.ts`) and `notInterested` (changes
 * to «No le interesa» made by the user in the period, from the journal). `series.points[].won` counts the ones that became Cliente, by `sold_at`.
 * `contacts` counts registered communications, sent messages and incoming messages the user captured.
 */
export type OutputType={period:{from:string;to:string};asOf:string;work:{completed:number;overdue:number;today:number};businesses:{total:number;doNotContact:number;byStatus:{status:string;count:number}[]};sales:{pending:number;trial:number;confirmed:number;rejected:number};notInterested:number;contacts:{events:number;businesses:number;firstContactAverageDays:number|null;firstContactSamples:number};series:{granularity:'day'|'week';points:{period:string;contacts:number;won:number}[]}};
/** Fetches the authenticated user's statistics, or, for an admin passing `user`, that user's statistics. */
export const getMyStats=(input:MyStatsInput):Promise<OutputType>=>apiJson<OutputType>('/_api/my_stats?'+new URLSearchParams(Object.entries(input).filter((entry):entry is [string,string]=>entry[1]!==undefined)).toString());
