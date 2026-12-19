import { z } from "zod";
import {apiJson} from "../helpers/apiClient";
import type {BusinessListRow} from "../helpers/businessTable";
import type {BusinessStatus} from "../helpers/businessStatus";
const listSchema=z.preprocess(value=>{
  if(value===undefined||value===null||value==="")return [];
  if(Array.isArray(value))return value;
  if(typeof value==="string"){
    try{
      const parsed=JSON.parse(value);
      if(Array.isArray(parsed))return parsed;
    }catch{}
    return value.split(",").map(x=>x.trim()).filter(Boolean);
  }
  return [];
},z.array(z.string()).max(100)).default([]);
const parseJsonArray=(value:unknown):unknown[]=>{
  if(value===undefined||value===null||value==="")return [];
  if(Array.isArray(value))return value;
  if(typeof value==="string"){
    try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:[]}
    catch{return []}
  }
  return [];
};
const jsonArraySchema=<T extends z.ZodTypeAny>(item:T)=>z.preprocess(parseJsonArray,z.array(item).max(100)).default([]);
const textField=z.enum([
  "nombre","contactName","email","telefono","contactPhone","contactEmail","whatsapp","sitioWeb","urlGmap","perfilInstagram","perfilFacebook",
  "perfilAirbnb","perfilBooking","perfilTurismoEntreRios","perfilMercadoLibre","resultadoUltimoContacto","fuenteReferencia","archivoAdjunto"
]);
const textMode=z.enum(["contains","not_contains","equals","not_equals","empty","not_empty"]);
const dateField=z.enum(["fechaCreacion","fechaUltimoContacto","fechaProximaAccion","createdAt","updatedAt"]);
/** Fields of the advanced filter over the spec 111 business projection (`businessTable.ts`); every one is compiled by `leads_GET.ts`. */
export const advancedFilterField=z.enum([
  "id","nombre","contactName","assignedUserEmail","tipo","subtipo","ciudad","businessStatus",
  "suscripcion","email","telefono","contactPhone","contactEmail","whatsapp","sitioWeb","urlGmap","perfilInstagram","perfilFacebook","perfilAirbnb",
  "perfilBooking","perfilTurismoEntreRios","perfilMercadoLibre","origen","fechaCreacion","fechaUltimoContacto","fechaProximaAccion",
  "fuenteReferencia","createdAt","updatedAt","notes","deletedAt","verified","noAnswerStreak","doNotContact"
]);
export const advancedFilterOperator=z.enum([
  "eq","neq","contains","not_contains","empty","not_empty",
  "gte","lte","between","before","after","on","is_true","is_false"
]);
export const advancedFilterRule=z.object({
  field:advancedFilterField,
  operator:advancedFilterOperator,
  value:z.string().optional(),
  value2:z.string().optional()
}).refine(rule=>!["deletedAt","verified","doNotContact"].includes(rule.field)||["is_true","is_false"].includes(rule.operator),{message:"Este filtro requiere sí o no"})
  .refine(rule=>!['tipo','subtipo'].includes(rule.field)||['eq','neq','empty','not_empty'].includes(rule.operator),{message:"Tipo y subtipo solo admiten igualdad y vacío."});
export const advancedFilterGroup=z.object({
  rules:z.array(advancedFilterRule).min(1).max(20)
});
const isRecord=(value:unknown):value is Record<string,unknown>=>typeof value==="object"&&value!==null;
/**
 * Spec 111 (§Mis negocios avanzado): saved views, presets and URLs written before 111 may filter on fields that no longer exist
 * (management stage and type, priority, commercial profile, «quién cargó», «asignado a», «medio de contacto», last result, recurrent,
 * attachment, «creado por», the old review mark). Drops those rules before validation, and a group left empty (an empty OR would match
 * nothing); anything else malformed is left for the schema to reject. `removed` lets the caller say that some filters were removed.
 */
export function dropUnknownFilterRules({value}:{value:unknown}):{groups:unknown[];removed:boolean}{
  let removed=false;
  const groups=parseJsonArray(value).flatMap(group=>{
    if(!isRecord(group)||!Array.isArray(group.rules))return [group];
    const rules=group.rules.filter(rule=>!isRecord(rule)||typeof rule.field!=="string"||advancedFilterField.safeParse(rule.field).success);
    if(rules.length===group.rules.length)return [group];
    removed=true;
    return rules.length?[{...group,rules}]:[];
  });
  return {groups,removed};
}
/** Filter groups as stored or sent: unknown-field rules are dropped first (see {@link dropUnknownFilterRules}). */
export const filterGroupsSchema=(max:number)=>z.preprocess(value=>dropUnknownFilterRules({value}).groups,z.array(advancedFilterGroup).max(max));;
export type AdvancedFilterRule=z.infer<typeof advancedFilterRule>;
export type AdvancedFilterGroup=z.infer<typeof advancedFilterGroup>;
export const schema=z.object({
  contactPresence:z.enum(["contacted","noContact"]).optional(),view:z.enum(["table","board"]).default("table"),filterOptions:z.enum(["include","omit"]).default("omit"),classification:z.enum(["open","won","lost"]).optional(),commercialStatus:z.enum(["prospect","client"]).optional(),entity:z.enum(["opportunity","business"]).default("opportunity"),
  q:z.string().optional(),ciudad:z.string().optional(),estado:z.string().optional(),tipo:z.string().optional(),subtipo:z.string().optional(),commercialProfile:z.string().optional(),prioridad:z.string().optional(),asignado:z.string().optional(),assignedUser:z.string().optional(),
  ciudades:listSchema,excludeCiudades:listSchema,
  estados:listSchema,excludeEstados:listSchema,
  tipos:listSchema,excludeTipos:listSchema,
  subtipos:listSchema,excludeSubtipos:listSchema,
  commercialProfiles:listSchema,excludeCommercialProfiles:listSchema,
  prioridades:listSchema,excludePrioridades:listSchema,
  asignados:listSchema,excludeAsignados:listSchema,
  assignedUsers:listSchema,excludeAssignedUsers:listSchema,
  suscripciones:listSchema,excludeSuscripciones:listSchema,
  origenes:listSchema,excludeOrigenes:listSchema,
  quienesCargaron:listSchema,excludeQuienesCargaron:listSchema,
  mediosContacto:listSchema,excludeMediosContacto:listSchema,
  creadosPor:listSchema,excludeCreadosPor:listSchema,
  textFilters:jsonArraySchema(z.object({field:textField,mode:textMode,value:z.string().optional()})),
  dateFilters:jsonArraySchema(z.object({
    field:dateField,
    from:z.string().optional(),
    to:z.string().optional(),
    presence:z.enum(["all","with","without"]).default("all")
  })),
  idExact:z.string().optional(),idMin:z.string().optional(),idMax:z.string().optional(),
  recurrent:z.enum(["true","false"]).optional(),
  notesMode:textMode.optional(),notesText:z.string().optional(),
  filterGroups:filterGroupsSchema(100).default([]),
  inactiveDays:z.coerce.number().int().min(1).max(365).optional(),
  nextAction:z.enum(["with","without","overdue"]).optional(),
  sortBy:z.enum([
    "id","nombre","contactName","tipo","subtipo","commercialProfile","ciudad","estado","businessStatus","reviewStatus","suscripcion","email","telefono","contactPhone","contactEmail","whatsapp","assignedUserEmail",
    "sitioWeb","urlGmap","perfilInstagram","perfilFacebook","perfilAirbnb","perfilBooking",
    "perfilTurismoEntreRios","perfilMercadoLibre","origen","quienCargo","asignadoA","fechaCreacion","fechaUltimoContacto",
    "medioContactoPreferido","resultadoUltimoContacto","prioridad","fechaProximaAccion",
    "fuenteReferencia","clientePotencialRecurrente","archivoAdjunto","creadoPor","createdAt","updatedAt",
    /* Spec 111 */"verified","noAnswerStreak"
  ]).optional(),
  sortDir:z.enum(["asc","desc"]).optional(),
  anchorAccountId:z.string().regex(/^[0-9]+$/).optional(),alignAnchorPage:z.preprocess(v=>v==='true'?true:v==='false'?false:v,z.boolean()).default(false),
  page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(10).max(100).default(50),
  /** Spec 111: admin export (up to 5000 rows, no paging); a seller gets 403. */exportAll:z.preprocess(v=>v==='true'?true:v==='false'?false:v,z.boolean()).default(false)
});
/** What each row adds to the projection: stable business id, code, write permission and the «Último contacto» text. */
export type BusinessTableMetadata={code:string;canModify:boolean;/** Owner decision N15: a note is not a contact, so her own No contactar business still takes one; false on someone else's (read only). */canAddNote:boolean;lastContactText:{line:string;detail:string|null}};
/**
 * Spec 111 response of the advanced list. The input schema still parses pre-111 set filters and sorts so saved views keep loading, and
 * drops advanced-filter rules on removed fields before validation; the server says so with `removedLegacyFilters`.
 */
export type OutputType={rows:(BusinessListRow&BusinessTableMetadata)[];total:number;page:number;pageSize:number;anchorPage?:number;truncated?:boolean;removedLegacyFilters?:boolean;
  filters:{ciudades:string[];tipos:string[];businessStatuses:BusinessStatus[];suscripciones:string[];origenes:string[]}};
export const getLeads = async (input:z.input<typeof schema>): Promise<OutputType> => {
  const p=schema.parse(input); const qs=new URLSearchParams();
  Object.entries(p).forEach(([k,v])=>{
    if(Array.isArray(v)){if(v.length)qs.set(k,JSON.stringify(v));return}
    if(v!==undefined&&v!=="")qs.set(k,String(v));
  });
  return apiJson<OutputType>("/_api/leads?"+qs.toString());
};
