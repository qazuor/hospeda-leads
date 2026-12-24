import { z } from "zod";
import {apiJson} from "../helpers/apiClient";
import type {BusinessStatus} from '../helpers/businessStatus';

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/**
 * GET /_api/analytics (spec 111, admin «Estadísticas del equipo»): business counts by status, city and vertical, and per-seller metrics
 * (contacts, sales by stage (`saleStage.ts`: only a business that became Cliente is a sale), tasks done and overdue). No stages, managements or loss reasons. `from`/`to` are Argentine
 * days (default: the last 30 days) and bound the period metrics; the status counts are a snapshot of live, non-archived businesses.
 */
export const schema=z.object({from:day.optional(),to:day.optional(),responsible:z.string().email().optional(),type:z.string().max(200).optional(),city:z.string().max(200).optional()}).strict();
export type Bucket={name:string;count:number};
/** Metrics of one seller in the period (tasks overdue are a snapshot). */
export type SellerMetrics={email:string;name:string;businesses:number;contacts:number;salesConfirmed:number;salesPending:number;salesTrial:number;tasksDone:number;tasksOverdue:number};
export type OutputType={
  period:{from:string;to:string};
  total:number;unverified:number;doNotContact:number;withPhone:number;withEmail:number;withWebsite:number;new7:number;
  byStatus:{status:BusinessStatus;count:number}[];byCity:Bucket[];byType:Bucket[];byResponsible:Bucket[];
  sales:{pending:number;trial:number;confirmed:number;rejected:number};contacts:number;
  sellers:SellerMetrics[];createdByDay:{date:string;count:number}[];
};
export const getAnalytics=async(input:z.input<typeof schema>={}):Promise<OutputType>=>{
  const p=schema.parse(input);const qs=new URLSearchParams();Object.entries(p).forEach(([k,v])=>{if(v)qs.set(k,v)});
  return apiJson<OutputType>("/_api/analytics"+(qs.size?"?"+qs.toString():""));
};
