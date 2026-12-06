import {localDay} from './workDates';
import {trialUntilText} from './hospedaLinkRules';
import type {SalePreviousStatus} from './businessStatus';
import type {DecideInput,HospedaLinkRow} from '../endpoints/admin_hospeda_links.schema';

/** Spec 113 phase 1b: screen texts and the decide body of «Clientes de Hospeda». Pure. */

const dayText=(value:Date|string):string=>{const [y,m,d]=localDay(new Date(value)).split('-');return `${Number(d)}/${Number(m)}/${y}`;};
const cycleLabels:Readonly<Record<string,string>>={monthly:'mensual',bimonthly:'bimestral',quarterly:'trimestral',semiannual:'semestral',annual:'anual',yearly:'anual'};

/** Trial / payment line of a client: «Pagó el 1/2/2027», «En prueba hasta el …», «Prueba vencida sin pago», «Sin prueba». */
export function clientStateText({trial,firstPaymentAt}:Pick<HospedaLinkRow,'trial'|'firstPaymentAt'>):string {
 if(firstPaymentAt)return `Pagó el ${dayText(firstPaymentAt)}`;
 if(trial.status==='active')return trial.endsAt?trialUntilText({endsAt:trial.endsAt}):'En prueba';
 if(trial.status==='expired')return 'Prueba vencida sin pago';
 if(trial.status==='converted')return 'Terminó la prueba: falta el primer pago';
 return 'Sin prueba ni pagos';
}

/** «Básico · mensual»; null without plan. */
export const planText=({plan}:Pick<HospedaLinkRow,'plan'>):string|null=>plan.name?[plan.name,plan.cycle?cycleLabels[plan.cycle]??plan.cycle:null].filter(Boolean).join(' · '):null;

/** «Venta de Ana · base precio de lista · ficha completa» or «No es venta de un vendedor · …». */
export function attributionText({attribution,sellerName,commissionBase,fichaCompleta}:Pick<HospedaLinkRow,'attribution'|'sellerName'|'commissionBase'|'fichaCompleta'>):string {
 return [attribution==='seller'?`Venta de ${sellerName??'un vendedor'}`:'No es venta de un vendedor',commissionBase==='charged'?'base lo cobrado':'base precio de lista',...(fichaCompleta?['ficha completa']:[])].join(' · ');
}

/** The admin's choices in the decision form. */
export type LinkDecisionForm={
 business:{kind:'existing';accountId:string}|{kind:'create'}|null;
 attribution:'seller'|'none';sellerEmail:string;commissionBase:'list'|'charged';fichaCompleta:boolean;note:string;
 /** '' = leave the business the link leaves as it is. */previousAccountStatus:SalePreviousStatus|'';confirmDuplicate:boolean;
};

/**
 * Initial form of a link: its current decision (business, attribution, seller) when confirmed. A suggestion starts with no business
 * (the admin picks one explicitly; the top candidate is never preselected) and no seller, with the list base.
 */
export function initialDecisionForm({link}:{link:Pick<HospedaLinkRow,'status'|'account'|'attribution'|'sellerEmail'|'commissionBase'|'fichaCompleta'|'note'>}):LinkDecisionForm {
 const confirmed=link.status==='confirmed';
 return {business:confirmed&&link.account?{kind:'existing',accountId:link.account.id}:null,attribution:confirmed&&link.attribution?link.attribution:'seller',sellerEmail:(confirmed?link.sellerEmail:null)??'',
  commissionBase:link.commissionBase,fichaCompleta:link.fichaCompleta,note:link.note??'',previousAccountStatus:'',confirmDuplicate:false};
}

/** Seller preselected when the admin picks a business: its responsible only when she is one of the active sellers, else none (''). */
export function defaultSellerEmail({responsibleEmail,sellers}:{responsibleEmail:string|null|undefined;sellers:readonly {email:string}[]}):string {
 const found=responsibleEmail?sellers.find(s=>s.email.toLowerCase()===responsibleEmail.toLowerCase()):undefined;
 return found?.email??'';
}

/** True when confirming moves an already confirmed link to another business. */
export const movesLink=({link,business}:{link:Pick<HospedaLinkRow,'status'|'account'>;business:LinkDecisionForm['business']}):boolean=>
 link.status==='confirmed'&&!!link.account&&(business?.kind==='create'||(business?.kind==='existing'&&business.accountId!==link.account.id));

/** Why «Confirmar» cannot be sent yet, or null. */
export function decisionBlocker({form}:{form:LinkDecisionForm}):string|null {
 if(!form.business)return 'Elegí el negocio, buscá otro o creá uno con los datos de Hospeda.';
 if(form.attribution==='seller'&&!form.sellerEmail)return 'Elegí el vendedor de la venta.';
 return null;
}

/** Confirm body of the form (the seller only with a seller attribution; the previous status only on a move). */
export function confirmBody({link,form}:{link:Pick<HospedaLinkRow,'version'|'status'|'account'>;form:LinkDecisionForm}):DecideInput {
 const business=form.business?.kind==='create'?{kind:'create' as const,...(form.confirmDuplicate?{confirmDuplicate:true}:{})}:form.business??undefined;
 return {action:'confirm',expectedVersion:link.version,...(business?{business}:{}),attribution:form.attribution,...(form.attribution==='seller'&&form.sellerEmail?{sellerEmail:form.sellerEmail}:{}),
  commissionBase:form.commissionBase,fichaCompleta:form.fichaCompleta,...(form.note.trim()?{note:form.note.trim()}:{}),
  ...(movesLink({link,business:form.business})&&form.previousAccountStatus?{previousAccountStatus:form.previousAccountStatus}:{})};
}
