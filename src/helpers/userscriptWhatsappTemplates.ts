import {db} from './db';
import type {User} from './User';
import {loadSellerVerticals,sellerVerticalAllows} from './sellerVerticals';
import {assertBusinessAccess,canModifyBusiness} from './crmPermissions';
import {assertAccountContactAllowed} from './communicationService';
import {orderTemplatesBySpecificity,templateCompatibility} from './messageTemplatePolicy';
import {htmlToWhatsApp} from './templateChannelFormatting';
import {templateMaterialRefs} from './templateMaterialService';
import {labelMaterialReferences} from './templateMaterials';
import {defaultContactPurpose,type ContactPurpose} from './contactPurpose';
import {panelPurposes,type ScriptPurposeOption,type ScriptTemplate} from './userscriptInstagramTemplates';

/**
 * Spec 111 contract v2 of `templates?channel=whatsapp`: what the WhatsApp panel may prepare for a business. There are no managements: every draft
 * is `prepare_general` with a purpose and the chosen person (or the business phone). `templates` are the models of `defaultPurpose`; each purpose
 * carries its own. Every rule is checked again by `prepare`, `material_add` and `dispatch`: `blocked` is usability only.
 */
export type ScriptPerson={id:string;name:string;phone:string;default:boolean};
export type WhatsappTemplatesResponse={templates:ScriptTemplate[];contacts:ScriptPerson[];businessPhone:string|null;purposes:ScriptPurposeOption[];defaultPurpose:ContactPurpose|null;blocked:string|null};

/** Shown when the user can see the business but it is not hers to contact (another seller's, or archived for a seller). */
export const NOT_YOUR_BUSINESS='Solo el responsable del negocio o un administrador pueden escribirle.';
export const NO_PHONE='No hay un teléfono disponible para preparar el mensaje.';
type ContactRow={id:string|number;name:string;phone:string|null;isPrimary:boolean|null};

/**
 * Who a WhatsApp contact goes to (the service's `channelTarget`): when any person of the business has a phone, one of them must be chosen
 * (only those without a restriction are offered); otherwise the business WhatsApp or phone. Null when there is nobody.
 */
export function whatsappGeneralPeople({contacts,eligibleIds,accountPhone}:{contacts:readonly ContactRow[];eligibleIds:readonly string[];accountPhone:string|null}):{contacts:ScriptPerson[];businessPhone:string|null}|null{
 const withPhone=contacts.filter(c=>c.phone?.trim()),eligible=withPhone.filter(c=>eligibleIds.includes(String(c.id)));
 const businessPhone=withPhone.length?null:accountPhone?.trim()||null;
 if(!eligible.length&&!businessPhone)return null;
 const preferred=eligible.find(c=>c.isPrimary)??eligible[0];
 return {contacts:eligible.map(c=>({id:String(c.id),name:c.name,phone:c.phone!.trim(),default:c.id===preferred?.id})),businessPhone};
}

/** Why the panel cannot prepare anything (null = it can), before the restriction check: No contactar, not her business, then nobody to write to. */
export function whatsappBlockReason({doNotContact,canModify,people}:{doNotContact:boolean;canModify:boolean;people:boolean}):string|null{
 if(doNotContact)return 'El negocio tiene No contactar activo.';
 if(!canModify)return NOT_YOUR_BUSINESS;
 if(!people)return NO_PHONE;
 return null;
}

/**
 * The scope of the WhatsApp panel for a business: the people a contact can go to when the user can modify the business, and why WhatsApp is
 * blocked. Null when the business does not exist or the user cannot see it (both answered as «nothing to show»).
 */
export async function scriptWhatsappScope(accountId:string,user:User){
 const candidate=await db.selectFrom('crmAccounts').select('id').where('id','=',accountId).executeTakeFirst();if(!candidate)return null;
 let account;try{account=await assertBusinessAccess(db,accountId,user,false,false);}catch{return null;}
 const contacts=await db.selectFrom('crmContacts').select(['id','name','phone','isPrimary']).where('accountId','=',accountId).where('deletedAt','is',null).orderBy('id').execute() as ContactRow[];
 const canModify=canModifyBusiness(user,account);
 let people:ReturnType<typeof whatsappGeneralPeople>=null;
 if(canModify&&!account.doNotContact){const eligibleIds:string[]=[];for(const c of contacts){if(!c.phone?.trim())continue;try{await assertAccountContactAllowed(db,accountId,String(c.id),'whatsapp');eligibleIds.push(String(c.id));}catch{}}people=whatsappGeneralPeople({contacts,eligibleIds,accountPhone:account.whatsapp||account.telefono||null});}
 let blocked=whatsappBlockReason({doNotContact:!!account.doNotContact,canModify,people:!!people});
 if(!blocked){try{await assertAccountContactAllowed(db,accountId,null,'whatsapp');}catch(e){blocked=e instanceof Error?e.message:'Hay una restricción activa para WhatsApp.';}}
 return {account,people,blocked};
}

/** `templates?channel=whatsapp` (contract v2): purposes with their models and the people, or `blocked`. Null as {@link scriptWhatsappScope}. */
export async function whatsappTemplates(accountId:string,user:User):Promise<WhatsappTemplatesResponse|null>{
 const scope=await scriptWhatsappScope(accountId,user);if(!scope)return null;
 const {account,people,blocked}=scope;
 if(blocked||!people)return {templates:[],contacts:[],businessPhone:null,purposes:[],defaultPurpose:null,blocked:blocked??NO_PHONE};
 const businessVerticals=(await db.selectFrom('crmAccountClassifications').select('tipo').where('accountId','=',accountId).execute()).map(row=>row.tipo);
 const sellerVerticals=await loadSellerVerticals(db,user);
 const all=(await db.selectFrom('messageTemplates').select(['id','name','body','channel','vertical','commercialProfile','purpose']).where('active','=',true).where('channel','=','whatsapp').execute()).filter(t=>sellerVerticalAllows({sellerVerticals,itemVerticals:[t.vertical]}));
 const materialTitles=Object.fromEntries(Object.values(await templateMaterialRefs(db,{templates:all.map(t=>({id:String(t.id),body:t.body}))})).flat().map(r=>[r.materialId,r.title]));
 const listed=(rows:typeof all):ScriptTemplate[]=>orderTemplatesBySpecificity(rows).map((t,i)=>({id:String(t.id),name:t.name,recommended:i===0,body:labelMaterialReferences({text:htmlToWhatsApp(t.body).normalize('NFC'),titles:materialTitles,html:false})}));
 const purposes=panelPurposes({status:account.status}).map(option=>({...option,templates:listed(all.filter(t=>!templateCompatibility(t,{channel:'whatsapp',verticals:businessVerticals,commercialProfile:null,purpose:option.value})))}));
 const preferred=defaultContactPurpose(account.status),defaultPurpose=purposes.some(p=>p.value===preferred)?preferred:purposes[0]?.value??null;
 return {templates:purposes.find(p=>p.value===defaultPurpose)?.templates??[],contacts:people.contacts,businessPhone:people.businessPhone,purposes,defaultPurpose,blocked:null};
}
