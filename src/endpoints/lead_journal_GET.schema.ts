import { z } from "zod";
import {apiJson} from "../helpers/apiClient";

/**
 * GET /_api/lead_journal: the admin team history (spec 111 keeps the legacy name). It reads the journals that survive the removal of
 * managements; there is no per-management history any more (the business timeline is `/_api/business/timeline`).
 */
export const schema=z.object({
  accountId:z.string().regex(/^[1-9]\d*$/).optional(),
  q:z.string().max(200).optional(),action:z.string().max(200).optional(),actor:z.string().max(320).optional(),city:z.string().max(200).optional(),type:z.string().max(200).optional(),
  from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(10).max(100).default(50),
});
/** One journal event. `leadName`/`leadCity`/`leadType` keep their historical names: business (or area) name, city and vertical. */
export type JournalItem={accountId:string|null;accountName:string|null;accountDeleted:boolean;source:string;id:string;leadName:string;leadCity:string|null;leadType:string|null;actorUserId:number|null;actorEmail:string|null;actorName:string;action:string;fieldName:string|null;oldValue:string|null;newValue:string|null;metadata:unknown;createdAt:Date|string};
export type OutputType={rows:JournalItem[];total:number;page:number;pageSize:number;filters:{accounts:{id:string;name:string}[];actions:string[];actors:string[];cities:string[];types:string[]}};
export const getLeadJournal=async(input:z.input<typeof schema>):Promise<OutputType>=>{
  const p=schema.parse(input);const qs=new URLSearchParams();
  Object.entries(p).forEach(([k,v])=>{if(v!==undefined&&v!=="")qs.set(k,String(v))});
  return apiJson<OutputType>("/_api/lead_journal?"+qs.toString());
};
