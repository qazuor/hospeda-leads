import { z } from "zod";
import {postJson} from "../helpers/apiClient";
import {normalizeUserSex} from "../helpers/userSex";

const nullableSender=z.union([z.string().email(),z.literal(""),z.null()]).optional();
const sex=z.enum(["masculino","femenino","otro","prefiero_no_decir"]);

export const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("saveUserscriptAutoRegister"),enabled:z.boolean()}),
  z.object({action:z.literal("saveUserscriptAttachFiles"),enabled:z.boolean()}),
  z.object({action:z.literal("addCity"),name:z.string().min(1)}),
  z.object({action:z.literal("addSubtype"),name:z.string().min(1),typeName:z.string().nullable().optional()}),
  z.object({action:z.literal("editSubtype"),id:z.union([z.string(),z.number()]),name:z.string().min(1)}),
  z.object({action:z.literal("deleteSubtype"),id:z.union([z.string(),z.number()])}),
  z.object({action:z.literal("addEmail"),email:z.string().email(),displayName:z.string().nullable().optional()}),
  z.object({action:z.literal("saveUserSenderEmail"),userId:z.number().int().positive(),senderEmail:z.string().email().nullable()}),
  z.object({action:z.literal("inviteUser"),email:z.string().email()}),
  z.object({action:z.literal("resendUserInvite"),userId:z.number().int().positive()}),
  z.object({action:z.literal("setUserRole"),userId:z.number().int().positive(),role:z.enum(["admin","user"])}),
  z.object({action:z.literal("resetUserPassword"),userId:z.number().int().positive()}),
  z.object({action:z.literal("deactivateUser"),userId:z.number().int().positive(),reassignToUserId:z.number().int().positive().optional()}),
  z.object({action:z.literal("reactivateUser"),userId:z.number().int().positive()}),
  z.object({action:z.literal("deleteUser"),userId:z.number().int().positive()}),
  z.object({
    action:z.literal("updateUser"),
    userId:z.number().int().positive(),
    email:z.string().email(),
    fullName:z.string().nullable().optional(),
    displayName:z.string().min(1),
    phone:z.string().nullable().optional(),
    whatsappPhones:z.array(z.string()).max(5).optional(),
    salesVerticals:z.array(z.string().max(200)).max(20).optional(),
    sex:z.preprocess(value=>value===undefined?undefined:normalizeUserSex(value),z.union([sex,z.null()]).optional()),
    senderEmail:nullableSender
  }),
  z.object({
    action:z.literal("saveEmailDelivery"),
    senderName:z.string().min(1),
    senderEmail:z.string().email(),
    replyToEmail:z.string().email()
  }),
  z.object({action:z.literal("saveMessageVariables"),variables:z.array(z.unknown()).max(200)}),
  z.object({action:z.literal("deleteTemplate"),id:z.union([z.string(),z.number()])}),
  z.object({action:z.literal("setTemplateActive"),id:z.union([z.string(),z.number()]),active:z.boolean()}),
  z.object({action:z.literal("restoreTemplateVersion"),id:z.union([z.string(),z.number()]),version:z.number().int().positive()}),
  z.object({
    action:z.literal("saveTemplate"),
    id:z.union([z.string(),z.number()]).optional(),
    channel:z.enum(["email","whatsapp","social","other"]),
    name:z.string().min(1),
    subject:z.string().nullable().optional(),
    body:z.string().min(1),
    vertical:z.string().nullable().optional(),
    commercialProfile:z.enum(["Independiente","Consolidado","Referente"]).nullable().optional()
    ,purpose:z.enum(["verification","first_contact","resume","relationship","care","operations","other"]).nullable().optional()
  })
]);
export type InputType=z.infer<typeof schema>;
/** `city`: the catalog spelling kept or reactivated by `addCity` (spec 104, 37). */
/** `warning`: the action was saved but something secondary failed (an invited user whose email could not be sent). */
export type OutputType={ok:true;city?:string;warning?:string};
export const postSettingsSave=async(body:InputType):Promise<OutputType>=>{
  return postJson<OutputType>("/_api/settings_save",schema.parse(body));
};
