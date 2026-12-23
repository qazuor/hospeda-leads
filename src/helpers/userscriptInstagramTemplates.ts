import {db} from './db';
import type {User} from './User';
import {loadSellerVerticals,sellerVerticalAllows} from './sellerVerticals';
import {assertBusinessAccess,canModifyBusiness} from './crmPermissions';
import {INSTAGRAM_USERNAME_MISSING,assertAccountContactAllowed,instagramRecipient} from './communicationService';
import {orderTemplatesBySpecificity,templateCompatibility} from './messageTemplatePolicy';
import {htmlToPlainText} from './renderMessageTemplate';
import {contactPurposeOptions,defaultContactPurpose,type ContactPurpose} from './contactPurpose';

/**
 * Spec 97 §4.3 / §5.2 with the spec 111 contract v2 of `templates?channel=instagram`: what the Instagram panel may prepare for a business.
 * Instagram always goes to the business username (no persons); templates are the stored channel `social`. There are no managements: every
 * draft is `prepare_general` with a purpose. Every rule is checked again by `prepare` and `dispatch`: `blocked` is usability only.
 */
export type ScriptTemplate={id:string;name:string;recommended:boolean;body:string};
/** A purpose the panel offers, with its compatible models (recommended first). */
export type ScriptPurposeOption={value:ContactPurpose;label:string;templates:ScriptTemplate[]};
export type InstagramTemplatesResponse={templates:ScriptTemplate[];purposes:ScriptPurposeOption[];defaultPurpose:ContactPurpose|null;blocked:string|null;username:string|null};

type TemplateRow={id:string|number;name:string;body:string;channel:string;vertical:string|null;commercialProfile:string|null;purpose:string|null};
const listed=(rows:TemplateRow[]):ScriptTemplate[]=>orderTemplatesBySpecificity(rows).map((t,i)=>({id:String(t.id),name:t.name,recommended:i===0,body:htmlToPlainText(t.body).normalize('NFC')}));

/** Purposes the panels offer: the CRM's list (any status), «care» only for a client (the server refuses it otherwise). */
export function panelPurposes({status}:{status:string|null|undefined}):{value:ContactPurpose;label:string}[]{return contactPurposeOptions(status).filter(option=>option.value!=='care'||status==='client');}

/** Null when the business does not exist or the user cannot see it (answered as «nothing to show», like WhatsApp). */
export async function instagramTemplates(accountId:string,user:User):Promise<InstagramTemplatesResponse|null>{
 const candidate=await db.selectFrom('crmAccounts').select('id').where('id','=',accountId).executeTakeFirst();if(!candidate)return null;
 let account;try{account=await assertBusinessAccess(db,accountId,user,false,false);}catch{return null;}
 const recipient=instagramRecipient(account),username=recipient?recipient.slice(1):null;
 let blocked:string|null=account.doNotContact?'El negocio tiene No contactar activo.':!username?INSTAGRAM_USERNAME_MISSING:!canModifyBusiness(user,account)?'Solo el responsable del negocio o un administrador pueden escribirle.':null;
 if(!blocked){try{await assertAccountContactAllowed(db,accountId,null,'social');}catch(e){blocked=e instanceof Error?e.message:'Hay una restricción activa para Instagram.';}}
 if(blocked)return {templates:[],purposes:[],defaultPurpose:null,blocked,username};
 const businessVerticals=(await db.selectFrom('crmAccountClassifications').select('tipo').where('accountId','=',accountId).execute()).map(row=>row.tipo);
 const sellerVerticals=await loadSellerVerticals(db,user);
 const templates=(await db.selectFrom('messageTemplates').select(['id','name','body','channel','vertical','commercialProfile','purpose']).where('active','=',true).where('channel','=','social').execute() as TemplateRow[]).filter(t=>sellerVerticalAllows({sellerVerticals,itemVerticals:[t.vertical]}));
 const purposes=panelPurposes({status:account.status}).map(option=>({...option,templates:listed(templates.filter(t=>!templateCompatibility(t,{channel:'social',verticals:businessVerticals,commercialProfile:null,purpose:option.value})))}));
 const preferred=defaultContactPurpose(account.status),defaultPurpose=purposes.some(p=>p.value===preferred)?preferred:purposes[0]?.value??null;
 return {templates:purposes.find(p=>p.value===defaultPurpose)?.templates??[],purposes,defaultPurpose,blocked:null,username};
}
