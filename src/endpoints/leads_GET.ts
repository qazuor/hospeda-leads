import {normalizeSearchSql} from "../helpers/searchSql";
import {CrmForbidden,canAddBusinessNote,canModifyBusiness} from '../helpers/crmPermissions';
import {localDay,argentinaInstant} from "../helpers/workDates";
import type {z} from "zod";
import {db} from "../helpers/db";
import {getServerUserSession} from "../helpers/getServerUserSession";
import type {OutputType,AdvancedFilterRule} from "./leads_GET.schema";
import {dropUnknownFilterRules,schema} from "./leads_GET.schema";
import {sql,type Expression,type RawBuilder,type SqlBool} from "kysely";
import {businessTableSource,businessSearchSql} from "../helpers/businessTable";
import {CURRENT_USER_FILTER_VALUE,USER_FILTER_FIELDS} from '../helpers/filterRules';
import {businessStatuses} from '../helpers/businessStatus';
import {businessCode} from '../helpers/businessWorkflow';
import {lastContactText,type LastContact} from '../helpers/businessContactSummary';
import {sanitizeBusinessListInput} from '../helpers/businessListSanitize';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';

/**
 * GET /_api/leads (spec 111 §API Cambiados): the advanced business list over `crm_accounts` (no managements). Auth: session. Sellers and
 * admins list every live, non-archived business (owner decision 2026-12-19); a seller's rows carry `canModify` (false on other people's),
 * her next-task columns stay scoped to her own tasks, and only the admin exports (up to 5000 rows). Pre-111 filters in saved views are dropped (`removedLegacyFilters`).
 */

type ListInput=z.infer<typeof schema>;
type TextFilterField=ListInput["textFilters"][number]["field"];
/** Rows of an admin export. */
export const EXPORT_LIMIT=5000;
// Normalized SQL expression per text-filterable column, shared by the simple and the advanced filters.
const TEXT_COLUMNS:Readonly<Partial<Record<TextFilterField,string>>>={
  nombre:'nombre',contactName:'contact_name',email:'email',telefono:'telefono',contactPhone:'contact_phone',contactEmail:'contact_email',whatsapp:'whatsapp',
  sitioWeb:'sitio_web',urlGmap:'url_gmap',perfilInstagram:'perfil_instagram',perfilFacebook:'perfil_facebook',perfilAirbnb:'perfil_airbnb',perfilBooking:'perfil_booking',perfilMercadoLibre:'perfil_mercado_libre',
  perfilTurismoEntreRios:'perfil_turismo_entre_rios',fuenteReferencia:'fuente_referencia',
};
const textExpression=(field:string):RawBuilder<string>|null=>{const column=TEXT_COLUMNS[field as TextFilterField];return column?normalizeSearchSql(sql<string>`${sql.ref(`b.${column}`)}`):null;};
type CategoryField='assignedUserEmail'|'ciudad'|'businessStatus'|'suscripcion'|'origen';
const CATEGORY_FIELDS:ReadonlySet<string>=new Set<CategoryField>(['assignedUserEmail','ciudad','businessStatus','suscripcion','origen']);
type DateField='fechaCreacion'|'fechaUltimoContacto'|'fechaProximaAccion'|'createdAt'|'updatedAt';
const DATE_FIELDS:ReadonlySet<string>=new Set<DateField>(['fechaCreacion','fechaUltimoContacto','fechaProximaAccion','createdAt','updatedAt']);
// The next task date is a calendar day (UTC midnight); every other date is an instant read on the Argentine business day.
const dayStart=(field:string,day:string)=>field==='fechaProximaAccion'?new Date(day+"T00:00:00Z"):argentinaInstant(day+"T00:00");
const dayEnd=(field:string,day:string)=>field==='fechaProximaAccion'?new Date(day+"T23:59:59.999Z"):new Date(argentinaInstant(day+"T23:59").getTime()+59999);
const notesOf=(predicate?:RawBuilder<boolean>)=>sql<boolean>`exists(select 1 from crm_account_notes n where n.account_id=b.id and n.deleted_at is null${predicate?sql` and ${predicate}`:sql``})`;
const classificationExists=(field:'tipo'|'subtipo',value?:string)=>sql<boolean>`exists(select 1 from crm_account_classifications c where c.account_id=b.id and ${value===undefined?(field==='tipo'?sql`true`:sql`c.subtipo is not null`):sql`c.${sql.ref(field)}=${value}`})`;

export async function handle(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const params=queryParams(request);
    const sanitized=sanitizeBusinessListInput({input:schema.parse(params)});
    const input=sanitized.input,removedLegacyFilters=sanitized.removed||dropUnknownFilterRules({value:params.filterGroups}).removed;
    if(input.exportAll&&user.role!=='admin')throw new CrmForbidden('Solo un administrador puede exportar la lista.');
    const includeDeleted=input.filterGroups.some(group=>group.rules.some(rule=>rule.field==="deletedAt"));
    if(includeDeleted&&user.role!=="admin")throw new CrmForbidden("Solo administradores pueden acceder a registros eliminados.");
    const source=()=>{
      let q=db.selectFrom(businessTableSource({includeDeleted,nextTaskAssignee:user.role==='admin'?null:user.email}).as("b"));
      if(!includeDeleted)q=q.where("deletedAt","is",null);
      return q;
    };
    let query=source();
    if(input.q?.trim())query=query.where(businessSearchSql(input.q));

    const setFilter=(column:'ciudad'|'assignedUserEmail'|'suscripcion'|'origen'|'tipo'|'subtipo',include:string[],exclude:string[])=>{
      const includeEmpty=include.includes("__EMPTY__"),values=include.filter(x=>x!=="__EMPTY__"),excludeEmpty=exclude.includes("__EMPTY__"),excluded=exclude.filter(x=>x!=="__EMPTY__");
      if(column==='tipo'||column==='subtipo'){
        if(values.length||includeEmpty)query=query.where(sql<boolean>`(${values.length?sql`exists(select 1 from crm_account_classifications c where c.account_id=b.id and c.${sql.ref(column)}=any(${values}::text[]))`:sql`false`} or ${includeEmpty?sql`not ${classificationExists(column)}`:sql`false`})`);
        if(excluded.length)query=query.where(sql<boolean>`not exists(select 1 from crm_account_classifications c where c.account_id=b.id and c.${sql.ref(column)}=any(${excluded}::text[]))`);
        if(excludeEmpty)query=query.where(classificationExists(column));
        return;
      }
      if(values.length||includeEmpty)query=query.where(eb=>eb.or([...(values.length?[eb(column,"in",values)]:[]),...(includeEmpty?[eb(column,"is",null),eb(column,"=","")]:[])]));
      if(excluded.length)query=query.where(eb=>eb.or([eb(column,"is",null),eb(column,"not in",excluded)]));
      if(excludeEmpty)query=query.where(column,"is not",null).where(column,"!=","");
    };
    const one=(list:string[],single?:string)=>list.length?list:single?[single]:[];
    setFilter('ciudad',one(input.ciudades,input.ciudad),input.excludeCiudades);
    setFilter('tipo',one(input.tipos,input.tipo),input.excludeTipos);
    setFilter('subtipo',one(input.subtipos,input.subtipo),input.excludeSubtipos);
    setFilter('assignedUserEmail',one(input.assignedUsers,input.assignedUser),input.excludeAssignedUsers);
    setFilter('suscripcion',input.suscripciones,input.excludeSuscripciones);
    setFilter('origen',input.origenes,input.excludeOrigenes);

    for(const filter of input.textFilters){
      const expr=textExpression(filter.field);
      if(!expr)continue;
      const value=(filter.value??"").trim(),raw=normalizeSearchSql(sql<string>`${value}`),like=normalizeSearchSql(sql<string>`${"%"+value+"%"}`);
      if(filter.mode==="contains"&&value)query=query.where(expr,"like",like);
      if(filter.mode==="not_contains"&&value)query=query.where(expr,"not like",like);
      if(filter.mode==="equals")query=query.where(expr,"=",raw);
      if(filter.mode==="not_equals")query=query.where(expr,"!=",raw);
      if(filter.mode==="empty")query=query.where(expr,"=","");
      if(filter.mode==="not_empty")query=query.where(expr,"!=","");
    }
    for(const filter of input.dateFilters){
      const field=filter.field;
      if(filter.presence==="with")query=query.where(field,"is not",null);
      if(filter.presence==="without")query=query.where(field,"is",null);
      if(filter.presence!=="without"&&filter.from)query=query.where(field,">=",dayStart(field,filter.from));
      if(filter.presence!=="without"&&filter.to)query=query.where(field,"<=",dayEnd(field,filter.to));
    }
    if(input.idExact?.trim())query=query.where("id","=",input.idExact.trim().replace(/^h/i,''));
    if(input.idMin?.trim())query=query.where("id",">=",input.idMin.trim());
    if(input.idMax?.trim())query=query.where("id","<=",input.idMax.trim());
    if(input.notesMode){// «Notas» now reads the business notes (crm_account_notes).
      const raw=(input.notesText??"").trim(),body=normalizeSearchSql(sql<string>`n.body`);
      const match=input.notesMode==="contains"||input.notesMode==="not_contains"?sql<boolean>`${body} like ${normalizeSearchSql(sql<string>`${"%"+raw+"%"}`)}`:sql<boolean>`${body}=${normalizeSearchSql(sql<string>`${raw}`)}`;
      if(raw&&(input.notesMode==="contains"||input.notesMode==="equals"))query=query.where(notesOf(match));
      if(raw&&(input.notesMode==="not_contains"||input.notesMode==="not_equals"))query=query.where(sql<boolean>`not ${notesOf(match)}`);
      if(input.notesMode==="empty")query=query.where(sql<boolean>`not ${notesOf()}`);
      if(input.notesMode==="not_empty")query=query.where(notesOf());
    }
    if(input.filterGroups.length){
      query=query.where(eb=>{
        const buildRule=(rule:AdvancedFilterRule):Expression<SqlBool>=>{
          const value=(rule.value??"").trim(),value2=(rule.value2??"").trim();
          if(rule.field==="deletedAt")return eb("deletedAt",rule.operator==="is_true"?"is not":"is",null);
          if(rule.field==="verified"||rule.field==="doNotContact")return eb(rule.field,"=",rule.operator==="is_true");
          if(rule.field==="notes"){
            const body=normalizeSearchSql(sql<string>`n.body`);
            if(rule.operator==="contains"&&value)return notesOf(sql<boolean>`${body} like ${normalizeSearchSql(sql<string>`${"%"+value+"%"}`)}`);
            if(rule.operator==="not_contains"&&value)return sql<boolean>`not ${notesOf(sql<boolean>`${body} like ${normalizeSearchSql(sql<string>`${"%"+value+"%"}`)}`)}`;
            if(rule.operator==="eq"&&value)return notesOf(sql<boolean>`${body}=${normalizeSearchSql(sql<string>`${value}`)}`);
            if(rule.operator==="neq"&&value)return sql<boolean>`not ${notesOf(sql<boolean>`${body}=${normalizeSearchSql(sql<string>`${value}`)}`)}`;
            if(rule.operator==="empty")return sql<boolean>`not ${notesOf()}`;
            if(rule.operator==="not_empty")return notesOf();
          }
          if(rule.field==="id"||rule.field==="noAnswerStreak"){
            const field=rule.field,number=(text:string)=>field==='id'?text.replace(/^h/i,''):Number(text);
            if(rule.operator==="eq"&&value)return eb(field,"=",number(value) as never);
            if(rule.operator==="gte"&&value)return eb(field,">=",number(value) as never);
            if(rule.operator==="lte"&&value)return eb(field,"<=",number(value) as never);
            if(rule.operator==="between"&&value&&value2)return eb.and([eb(field,">=",number(value) as never),eb(field,"<=",number(value2) as never)]);
          }
          if(DATE_FIELDS.has(rule.field)){
            const field=rule.field as DateField;
            if(rule.operator==="empty")return eb(field,"is",null);
            if(rule.operator==="not_empty")return eb(field,"is not",null);
            if(value){
              const start=dayStart(field,value),end=dayEnd(field,value);
              if(rule.operator==="on")return eb.and([eb(field,">=",start),eb(field,"<=",end)]);
              if(rule.operator==="before")return eb(field,"<",start);
              if(rule.operator==="after")return eb(field,">",end);
              if(rule.operator==="between"&&value2)return eb.and([eb(field,">=",start),eb(field,"<=",dayEnd(field,value2))]);
            }
          }
          if(rule.field==='tipo'||rule.field==='subtipo'){
            const empty=sql<boolean>`not ${classificationExists(rule.field)}`;
            if(rule.operator==='empty'||(rule.operator==='eq'&&value==='__EMPTY__'))return empty;
            if(rule.operator==='not_empty'||(rule.operator==='neq'&&value==='__EMPTY__'))return classificationExists(rule.field);
            if(rule.operator==='eq')return classificationExists(rule.field,value);
            if(rule.operator==='neq')return sql<boolean>`not ${classificationExists(rule.field,value)}`;
          }
          if(CATEGORY_FIELDS.has(rule.field)){
            const field=rule.field as CategoryField;
            const userValues=USER_FILTER_FIELDS.has(rule.field)&&value===CURRENT_USER_FILTER_VALUE?[user.email]:null;
            if(rule.operator==="empty"||(rule.operator==="eq"&&value==="__EMPTY__"))return eb.or([eb(field,"is",null),eb(field,"=","" as never)]);
            if(rule.operator==="not_empty"||(rule.operator==="neq"&&value==="__EMPTY__"))return eb.and([eb(field,"is not",null),eb(field,"!=","" as never)]);
            if(rule.operator==="eq")return eb(field,"in",(userValues??[value]) as never[]);
            if(rule.operator==="neq")return eb.or([eb(field,"is",null),eb(field,"not in",(userValues??[value]) as never[])]);
          }
          const expr=textExpression(rule.field);
          if(expr){
            const like=normalizeSearchSql(sql<string>`${"%"+value+"%"}`),normalized=normalizeSearchSql(sql<string>`${value}`);
            if(rule.operator==="contains"&&value)return eb(expr,"like",like);
            if(rule.operator==="not_contains"&&value)return eb(expr,"not like",like);
            if(rule.operator==="eq")return eb(expr,"=",normalized);
            if(rule.operator==="neq")return eb(expr,"!=",normalized);
            if(rule.operator==="empty")return eb(expr,"=","");
            if(rule.operator==="not_empty")return eb(expr,"!=","");
          }
          return eb(sql<boolean>`true`,"=",true);
        };
        return eb.and(input.filterGroups.map(group=>eb.or(group.rules.map(buildRule))));
      });
    }
    if(input.contactPresence)query=query.where('fechaUltimoContacto',input.contactPresence==='contacted'?'is not':'is',null);
    if(input.inactiveDays)query=query.where(sql<Date>`coalesce(b.fecha_ultimo_contacto,b.created_at)`,'<',new Date(Date.now()-input.inactiveDays*86400000));
    if(input.nextAction==="with")query=query.where("fechaProximaAccion","is not",null);
    if(input.nextAction==="without")query=query.where("fechaProximaAccion","is",null);
    if(input.nextAction==="overdue")query=query.where("fechaProximaAccion","<",new Date(localDay()+"T00:00:00Z"));
    if(input.commercialStatus)query=query.where("businessStatus",input.commercialStatus==='client'?'=':'!=','client');

    const count=await query.select(({fn})=>fn.countAll<string>().as("count")).executeTakeFirstOrThrow();
    const sortBy=input.sortBy??"fechaCreacion",sortDir=input.sortDir??"desc";
    const orderExpression=sql.ref(`b.${sortBy.replace(/[A-Z]/g,letter=>'_'+letter.toLowerCase())}`);
    let anchorPage:number|undefined;
    if(input.anchorAccountId&&!input.exportAll){
      const ranked=query.select('id').select(sql<number>`row_number() over(order by ${orderExpression} ${sql.raw(sortDir)}, b.id desc)`.as('rowPosition')).as('ranked');
      const anchor=await db.selectFrom(ranked).select('rowPosition').where('id','=',input.anchorAccountId).executeTakeFirst();
      if(anchor)anchorPage=Math.ceil(Number(anchor.rowPosition)/input.pageSize);
    }
    const page=input.exportAll?1:input.alignAnchorPage&&anchorPage?anchorPage:input.page;
    const loaded=await query.selectAll().orderBy(orderExpression,sortDir).orderBy("id","desc")
      .$if(input.exportAll,q=>q.limit(EXPORT_LIMIT)).$if(!input.exportAll,q=>q.limit(input.pageSize).offset((page-1)*input.pageSize)).execute();
    const now=new Date();
    const rows:OutputType["rows"]=loaded.map(row=>{
      const lastContact=row.lastContactKind&&row.fechaUltimoContacto?({kind:row.lastContactKind,at:row.fechaUltimoContacto,channel:row.lastContactChannel,how:row.lastContactHow,outcome:row.lastContactOutcome} as LastContact):null;
      return {...row,referredOriginalOwnerEmail:user.role==='admin'||row.referredOriginalOwnerEmail===user.email?row.referredOriginalOwnerEmail:null,id:String(row.id),accountId:String(row.accountId),code:businessCode(row.id),canModify:!row.deletedAt&&canModifyBusiness(user,row),canAddNote:!row.deletedAt&&canAddBusinessNote(user,row),lastContactText:lastContactText({lastContact,noAnswerStreak:row.noAnswerStreak,now})};
    });
    const distinct=async(column:'ciudad'|'suscripcion'|'origen')=>(await source().select(column).where(column,"is not",null).distinct().orderBy(column).execute()).map(x=>x[column]).filter((x):x is string=>!!x);
    const [ciudades,tipos,suscripciones,origenes]=input.filterOptions==="include"?await Promise.all([
      distinct('ciudad'),
      db.selectFrom('crmAccountClassifications').select('tipo').distinct().where('accountId','in',source().select('id')).orderBy('tipo').execute().then(list=>list.map(row=>row.tipo)),
      distinct('suscripcion'),distinct('origen'),
    ]):[[],[],[],[]];
    const total=Number(count.count);
    const out={rows,total,page,pageSize:input.exportAll?EXPORT_LIMIT:input.pageSize,...(anchorPage?{anchorPage}:{}),...(input.exportAll&&total>EXPORT_LIMIT?{truncated:true}:{}),...(removedLegacyFilters?{removedLegacyFilters:true}:{}),
      filters:{ciudades,tipos,businessStatuses:[...businessStatuses],suscripciones,origenes}} satisfies OutputType;
    return jsonResponse(out);
  }catch(error){return errorJson(error);}
}
