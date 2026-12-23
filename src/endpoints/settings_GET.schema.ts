import {apiJson} from "../helpers/apiClient";
import type { MessageVariableDefinition } from "../helpers/messageVariables";
import type {UserDeleteBlockers} from "../helpers/userDeletion";
import type { TemplateMaterialRef } from "../helpers/templateMaterials";

export type SettingsUser={
  id:number;
  email:string;
  fullName:string|null;
  displayName:string;
  phone:string|null;
  whatsappPhones:string[];
  /** Verticals the user sells (admin view); empty = all. */
  salesVerticals:string[];
  deactivatedAt:Date|null;
  sex:string|null;
  senderEmail:string|null;
  role:"admin"|"user";
  hasPassword:boolean;
  invitationPending:boolean;
  businessCount?:number; taskCount?:number; sellerGroupWarnings?:string[];
  /** Only for deactivated users (admin view): references that block a permanent delete. */
  deleteBlockers?:UserDeleteBlockers;
};

export type OperationalUser=Pick<SettingsUser,"id"|"email"|"displayName"|"role"> & Partial<Omit<SettingsUser,"id"|"email"|"displayName"|"role">>;

/**
 * GET /_api/settings: operational catalogs for every user (cities, subtypes, verticals, users, active templates, contact positions and
 * channels) plus the admin settings («Ajustes del CRM», `/admin/settings`). Spec 111 removed the management catalogs (stages, results)
 * and the template management type. The user «Configuración» reads `/_api/profile`, `/_api/notices` and `/_api/userscript/status`.
 */
export type SettingsOutput = {
  cities: {id:string; name:string}[];
  subtypes: {id:string; typeName:string|null; name:string}[];
  authorizedEmails: {id:string; email:string; displayName:string|null}[];
  users: OperationalUser[];
  templates: {id:string; channel:string; name:string; subject:string|null; body:string; vertical:string|null;commercialProfile:string|null;purpose:string|null;active?:boolean;/** Sales material references with title and availability (spec 89 §9). */materialRefs?:TemplateMaterialRef[]}[];
  messageVariables?: MessageVariableDefinition[];
  templateVersions?: {templateId:string;version:number;snapshot:Record<string,unknown>;actorEmail:string|null;createdAt:Date}[];
  emailDelivery?: {
    senderName:string;
    senderEmail:string;
    replyToEmail:string;
    brevoConnected:boolean;
  };
  userscriptAutoRegister?:{enabled:boolean};
  userscriptAttachFiles?:{enabled:boolean};
  contactPositions:string[];
  contactChannels:string[];
  types:string[];
};

export const getSettings=async():Promise<SettingsOutput>=>{
  return apiJson<SettingsOutput>("/_api/settings");
};
