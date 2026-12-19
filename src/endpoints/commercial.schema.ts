import {z} from "zod";
import {apiJson,postJson} from "../helpers/apiClient";
import type {Selectable} from "kysely";
import type {CrmAccounts,CrmContacts,CrmTaskKind,CrmTaskOrigin} from "../helpers/schema";
import type {BusinessStatus} from '../helpers/businessStatus';
import {myBusinessRubros} from '../helpers/workflowCatalogs';
import {referralModes} from '../helpers/referralMode';
import type {DuplicateCandidate as SimilarCandidate} from '../helpers/businessDuplicateMatch';

const id=z.string().regex(/^[1-9]\d*$/);
const optionalText=z.string().trim().max(2000).nullable().optional();
const storedEmail=z.string().trim().max(320).nullable().optional();
const email=z.union([z.string().trim().email().max(320),z.literal("")]).nullable().optional();
/** «Otros links» (stored in `verification_urls`, separated by spaces or lines): each one must be an HTTP(S) URL. */
const otherLinks=z.string().max(4000).nullable().optional().refine(value=>!value||value.split(/\s+/).filter(Boolean).every(url=>/^https?:\/\//i.test(url)&&z.string().url().safeParse(url).success),'Revisá los otros links: cada uno tiene que ser una dirección web completa (https://…).');
const classification=z.object({tipo:z.string().trim().min(1).max(200),subtipo:z.string().trim().max(200).nullable()}).strict();

/** GET /_api/commercial: the detail of one business (spec 111 §Ficha). `accountId` may be a merged id; it resolves to the survivor. */
export const commercialQuery=z.object({accountId:id}).strict();

/**
 * POST /_api/commercial (spec 111 §API, Cambiados). Management actions are gone (`opportunity_save`, `convert_client`, `set_client`,
 * `business_status`); status changes go through `/_api/business/status` and communications through `/_api/business/communication`.
 */
export const commercialMutation=z.discriminatedUnion("action",[
  z.object({action:z.literal("account_save"),id:id.optional(),requestKey:z.string().uuid().optional(),nombre:z.string().trim().min(1).max(300),
    /** Required to create: «Rubro» of «Agregar negocio». */rubro:z.enum(myBusinessRubros).optional(),subtipo:optionalText,
    /** A refine (custom issue), not `.max`: crmError turns `too_big` into a generic length message and the seller would lose this one. */
    classifications:z.array(classification).refine(pairs=>pairs.length<=8,'Un negocio puede tener como máximo 8 verticales.').optional(),
    personName:z.string().trim().min(1).max(300).optional(),personRole:z.string().trim().max(200).optional(),
    provincia:optionalText,direccion:optionalText,whatsapp:optionalText,businessNotes:z.string().max(10000).nullable().optional(),discoverySource:optionalText,
    ciudad:optionalText,telefono:optionalText,email:storedEmail,sitioWeb:optionalText,urlGmap:optionalText,perfilInstagram:optionalText,perfilFacebook:optionalText,
    perfilAirbnb:optionalText,perfilBooking:optionalText,perfilTurismoEntreRios:optionalText,perfilMercadoLibre:optionalText,
    /** «Otros links»: HTTP(S) URLs, one per line (the stored `verification_urls` format). */verificationUrls:otherLinks,
    /** Admin only. A new business created by a seller is always hers. */assignedUserEmail:email,
    /** Create or save an edit although a similar business blocks it. The server decides who may (owner decision «opción 4»): an admin always except a No contactar creation; a seller on an edit unless a match is No contactar, and on a creation only when every match is her own active business. */confirmDuplicate:z.boolean().optional()}).strict(),
  z.object({action:z.literal('account_link'),accountIds:z.array(id).min(2).max(10),sellerEmail:z.string().trim().email().max(320).optional(),note:z.string().trim().max(500).optional()}).strict(),
  z.object({action:z.literal('account_unlink'),accountId:id,reason:z.string().trim().max(1000).optional()}).strict(),
  z.object({action:z.literal("account_trash"),accountIds:z.array(id).min(1).max(1000),deleted:z.boolean(),reason:z.string().trim().min(3).max(1000)}).strict(),
  z.object({action:z.literal("account_archive"),accountId:id,archived:z.boolean(),reason:z.string().trim().min(3).max(1000)}).strict(),
  z.object({action:z.literal("contact_save"),accountId:id,id:id.optional(),name:z.string().trim().min(1).max(300),position:optionalText,phone:optionalText,email:storedEmail,preferredChannel:optionalText,isPrimary:z.boolean().default(false),notes:optionalText,personPhoneDncAcknowledged:z.boolean().optional()}).strict(),
  z.object({action:z.literal("contact_delete"),accountId:id,id}).strict(),
  /** «Derivar al admin» (`referred:true`, in `mode`, default `help`) or, admin only, end it (`referred:false`: close help / give back). */
  z.object({action:z.literal('refer'),accountId:id,referred:z.boolean(),mode:z.enum(referralModes).optional(),note:z.string().trim().max(1000).optional()}).strict(),
  /** Admin only: switch a referred business between «Pedir ayuda» and «Pasárselo al admin». */
  z.object({action:z.literal('referral_mode'),accountId:id,mode:z.enum(referralModes)}).strict(),
  z.object({action:z.literal('dnc_record'),accountId:id,reason:z.string().trim().min(3).max(1000)}).strict(),
  /** Admin only: removes «No contactar» (spec 111 §Matriz, «Quitar No contactar»). The reason goes to the history. */
  z.object({action:z.literal('dnc_clear'),accountId:id,reason:z.string().trim().min(3).max(1000)}).strict(),
]);
/** Validated mutation. */
export type CommercialMutation=z.infer<typeof commercialMutation>;

/** A person of the business. `dncPhoneBusinesses`: No contactar businesses (name and city only) with exactly this person's phone. */
export type Contact=Selectable<CrmContacts>&{dncPhoneBusinesses?:{nombre:string;ciudad:string|null}[]};
/** The business row plus what the header needs. */
export type Account=Selectable<CrmAccounts>&{status:BusinessStatus;code:string;classifications:{tipo:string;subtipo:string|null}[];responsibleName:string|null;assignedSince:Date|null;verified:boolean;
  /** B-1: there is a responsible / it is an admin. For a seller, user emails other than their own are sent as null. */hasResponsible:boolean;responsibleIsAdmin:boolean};
/** Linked seller group; members the viewer cannot open are masked. */
export type SellerGroup={id:string;state:'consistent'|'inconsistent'|'empty';members:{id:string;code:string;name:string;city:string|null;status:string|null;archived:boolean;deleted:boolean;merged:boolean;canOpen:boolean}[]};
/** A pending task of the business (any assignee): banner «Próxima tarea» and the Tareas tab. */
export type BusinessTask={id:string;title:string;dueDate:string;dueAt:Date|null;kind:CrmTaskKind;origin:CrmTaskOrigin;assigneeName:string|null;mine:boolean;overdue:boolean};
/** Detail of a business (spec 111 §API): no managements, stages or management journals. */
export type CommercialDetail={
  account:Account;contacts:Contact[];sellerGroup:SellerGroup|null;
  /** Active users for the responsible picker and «Registrar la venta» (admins only; empty for sellers). */users:{email:string;displayName:string;role:'admin'|'user'}[];
  nextTasks:BusinessTask[];/** Smoke 3 m6: the requested id was merged into this business. */mergedFrom?:{id:string;code:string}|null;pendingSale:{id:string;soldAt:Date;sellerName:string|null;previousStatus:BusinessStatus;/** Smoke 3 m1: the viewer is the seller the sale counts for. */mine?:boolean;/** Smoke 3 m1: the viewer marked it. */markedByMe?:boolean}|null;
  pendingReport:{id:string;createdAt:Date;reporterName:string|null}|null;canEditContactData:boolean;canModify:boolean;
  /** Owner decision 2026-12-19: set when a seller reads a live business that is not hers (read-only record). `requestKind`: what «Reclamar» sends, null when it cannot be requested (No contactar). Never names the responsible. Null for the owner and for admins. */
  access:{readOnly:true;unassigned:boolean;requestKind:'transfer'|'assign'|null;responsibleIsAdmin:boolean;handedOverByMe:boolean;requestPending:boolean}|null;
  /** Spec 113: end of the Hospeda trial of an En prueba business (from its confirmed links); null otherwise. */
  trialEndsAt:Date|null;
  /** Owner decision N15: «Agregar nota» is open on No contactar too (a note is not a contact). */
  canAddNote:boolean;
};
/** POST response. `duplicates` only with a 409 `DUPLICATE_BLOCKED`. */
export type CommercialResult={id:string;created?:boolean};
/** Body of a 409 `DUPLICATE_BLOCKED`. `confirmable`: the same request may be resent with `confirmDuplicate` (an edit, or a seller's creation that only matches her own businesses). */
export type DuplicateBlockedError={error:string;code:'DUPLICATE_BLOCKED';candidates:SimilarCandidate[];requestable:boolean;confirmable?:boolean};

/** Loads the detail of a business. */
export const getCommercialDetail=(accountId:string,init:RequestInit={})=>apiJson<CommercialDetail>("/_api/commercial?"+new URLSearchParams({accountId}),init,{fallback:"No se pudo cargar el negocio."});
/** Applies one business mutation. Reuse the same `requestKey` when retrying a creation. */
export const saveCommercial=(body:CommercialMutation)=>postJson<CommercialResult>("/_api/commercial",commercialMutation.parse(body),{fallback:"No se pudo guardar el negocio."});
