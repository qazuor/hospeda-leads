import {sql,type RawBuilder} from "kysely";
import {idSetSearchSql} from "./searchSql";
import {lastContactLateral,nextTaskLateral} from './businessContactSummary';
import type {BusinessStatus,CommunicationHow,CommunicationOutcome} from './businessStatus';

/**
 * Spec 111 (§API Cambiados, `/_api/leads`): the advanced business list is a projection of `crm_accounts` only (the `leads` table is gone).
 * One row per live business (archived and merged excluded; trash only for the admin's «Eliminados» filter) with its primary person,
 * classifications, status, verified mark, «No atendió» streak, last contact (communication, sent message or reply) and next pending task.
 */

/** One row of the projection (camelCase, as Kysely returns it). */
export type BusinessListRow={
  id:string;accountId:string;nombre:string;ciudad:string|null;provincia:string|null;direccion:string|null;tipo:string|null;subtipo:string|null;
  email:string|null;telefono:string|null;whatsapp:string|null;sitioWeb:string|null;urlGmap:string|null;perfilInstagram:string|null;perfilFacebook:string|null;
  perfilAirbnb:string|null;perfilBooking:string|null;perfilTurismoEntreRios:string|null;perfilMercadoLibre:string|null;origen:string|null;fuenteReferencia:string|null;suscripcion:string|null;
  assignedUserEmail:string|null;referredOriginalOwnerEmail:string|null;businessStatus:BusinessStatus;verified:boolean;doNotContact:boolean;referredToLeandro:boolean;noAnswerStreak:number;
  contactName:string|null;contactPhone:string|null;contactEmail:string|null;accountTipos:string[];accountSubtipos:string[];
  fechaCreacion:Date;fechaUltimoContacto:Date|null;lastContactKind:'communication'|'outbound'|'inbound'|null;lastContactChannel:string|null;lastContactHow:CommunicationHow|null;lastContactOutcome:CommunicationOutcome|null;
  fechaProximaAccion:Date|null;nextTaskId:string|null;nextTaskTitle:string|null;createdAt:Date;updatedAt:Date;deletedAt:Date|null;archivedAt:Date|null;
};

/** Primary person per business: `is_primary` first, then lowest id; deleted people never count. */
const PRIMARY_CONTACT=sql`(select distinct on (c.account_id) c.account_id,c.name,c.phone,c.email from crm_contacts c where c.deleted_at is null order by c.account_id,c.is_primary desc,c.id)`;
/** Unique classification types and subtypes per business. */
const CLASSIFICATIONS=sql`(select c.account_id,array_agg(distinct c.tipo) tipos,array_agg(distinct c.subtipo) filter (where c.subtipo is not null) subtipos from crm_account_classifications c group by c.account_id)`;

/**
 * Source of the advanced list, to alias as `b`. `nextTaskAssignee`: the «Próximo paso» of a seller is her first pending task of the
 * business; for an admin (null) the first pending task of anyone. `includeDeleted` adds the trash (admin «Eliminados» filter).
 */
export const businessTableSource=({includeDeleted=false,nextTaskAssignee=null}:{includeDeleted?:boolean;nextTaskAssignee?:string|null}={}):RawBuilder<BusinessListRow>=>sql<BusinessListRow>`(
  select a.id,a.id as account_id,a.nombre,a.ciudad,a.provincia,a.direccion,a.tipo,a.subtipo,a.email,a.telefono,a.whatsapp,a.sitio_web,a.url_gmap,a.perfil_instagram,a.perfil_facebook,
   a.perfil_airbnb,a.perfil_booking,a.perfil_turismo_entre_rios,a.perfil_mercado_libre,a.origin as origen,a.source_reference as fuente_referencia,a.subscription_label as suscripcion,
   a.assigned_user_email,a.referred_original_owner_email,a.status as business_status,(a.verified_at is not null) as verified,a.do_not_contact,a.referred_to_leandro,a.no_answer_streak,
   pc.name as contact_name,pc.phone as contact_phone,pc.email as contact_email,coalesce(ac.tipos,array[]::text[]) as account_tipos,coalesce(ac.subtipos,array[]::text[]) as account_subtipos,
   a.created_at as fecha_creacion,lc.at as fecha_ultimo_contacto,lc.kind as last_contact_kind,lc.channel as last_contact_channel,lc.how as last_contact_how,lc.outcome as last_contact_outcome,
   nt.due_date as fecha_proxima_accion,nt.id as next_task_id,nt.title as next_task_title,a.created_at,a.updated_at,a.deleted_at,a.archived_at
  from crm_accounts a
  left join ${PRIMARY_CONTACT} pc on pc.account_id=a.id
  left join ${CLASSIFICATIONS} ac on ac.account_id=a.id
  ${lastContactLateral({accountId:sql`a.id`,alias:'lc'})}
  ${nextTaskLateral({accountId:sql`a.id`,assigneeEmail:nextTaskAssignee,alias:'nt'})}
  where a.merged_into_id is null and a.archived_at is null and (${includeDeleted} or a.deleted_at is null)
)`;

/** A seller only lists her own businesses (responsible, or original owner while referred to Leandro), over the alias `b`. */
export const ownBusinessSql=({email}:{email:string}):RawBuilder<boolean>=>sql<boolean>`(b.assigned_user_email=${email} or (b.referred_to_leandro and b.referred_original_owner_email=${email}))`;

/**
 * Free search (`q=`) over the alias `b`: business name, email, phones, city, address and origin; Instagram profile; names and phones of
 * its active people; its notes. One id set per table so each trigram index applies (accent-insensitive, ñ ≠ n).
 */
export const businessSearchSql=(query:string):RawBuilder<boolean>=>idSetSearchSql([
  {key:"b.id",from:sql`crm_accounts s`,id:"s.id",columns:["s.nombre","s.email","s.telefono","s.whatsapp","s.ciudad","s.direccion","s.origin"],phoneColumns:["s.telefono","s.whatsapp"]},
  {key:"b.id",from:sql`crm_accounts s`,id:"s.id",columns:[],instagramColumns:["s.perfil_instagram"]},
  {key:"b.id",from:sql`crm_contacts s`,id:"s.account_id",where:sql<boolean>`s.deleted_at is null`,columns:["s.name"],phoneColumns:["s.phone"]},
  {key:"b.id",from:sql`crm_account_notes s`,id:"s.account_id",where:sql<boolean>`s.deleted_at is null`,columns:["s.body"]},
],query);
