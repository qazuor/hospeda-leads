import { z } from "zod";
import {postJson,LONG_TIMEOUT_MS} from "../helpers/apiClient";

/**
 * POST /_api/leads_bulk (spec 111): bulk change of businesses from the advanced list. The legacy name stays (no `leads_*` renames in
 * 111); managements are gone, so only business fields change: the responsible (admin only, expanded to linked seller groups) the city and the legacy vertical/subtype (also used by the inline badges that `leads_quick` served).
 */
export const schema=z.object({
  entity:z.literal("business").default("business"),ids:z.array(z.union([z.string(),z.number()])).min(1).max(500),
  preview:z.boolean().default(false),expectedFingerprint:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  changes:z.object({
    assignedUserEmail:z.string().nullable().optional(),
    ciudad:z.string().nullable().optional(),
    tipo:z.string().nullable().optional(),
    subtipo:z.string().nullable().optional()
  }).strict().refine(value=>Object.keys(value).length>0,"Elegí al menos un cambio")
});
export type InputType=z.input<typeof schema>;
/** What the review dialog shows before applying. `linked` marks a business added because it shares a seller group with a selected one. */
export type BulkPreview={fingerprint:string;businesses:{id:string;nombre:string;ciudad:string|null;assignedUserEmail:string|null;linked?:boolean;linkedTo?:string|null}[]};
export type OutputType={ok:true;updated:number;preview?:BulkPreview};
export const postLeadsBulk=async(body:InputType):Promise<OutputType>=>{
  return postJson<OutputType>("/_api/leads_bulk",schema.parse(body),{timeoutMs:LONG_TIMEOUT_MS});
};
