import {useQuery} from '@tanstack/react-query';
import {ContactTemplateDialog} from './ContactTemplateDialog';
import {UserscriptGateNotice} from './UserscriptGateNotice';
import type {PickedSalesMaterial} from './SalesMaterialPicker';
import {getSettings} from '../endpoints/settings_GET.schema';
import type {CommercialDetail} from '../endpoints/commercial.schema';
import {defaultContactPurpose} from '../helpers/contactPurpose';
import {CONTACT_ARCHIVED_REASON,CONTACT_DNC_REASON,CONTACT_PERMISSION_REASON,contactChannelBlock,type MessageChannel} from '../helpers/contactChannels';
import {useUserscriptContactBlock} from '../helpers/useUserscriptStatus';

export {INSTAGRAM_MISSING_REASON} from '../helpers/contactChannels';

/** Why the business cannot receive a message from this user (empty = it can). The server repeats every check. */
export function businessContactReason({detail}:{detail:Pick<CommercialDetail,'account'|'canModify'>}):string {
 if(detail.account.doNotContact)return CONTACT_DNC_REASON;
 if(!detail.canModify)return detail.account.archivedAt?CONTACT_ARCHIVED_REASON:CONTACT_PERMISSION_REASON;
 return '';
}

/**
 * WhatsApp, Instagram or Email from the business record (spec 111 §Ficha, botones grandes): the message composer of the business with its
 * templates. There are no managements: the message is about the business, with the purpose that fits its status (`defaultContactPurpose`).
 * WhatsApp keeps the user-script gate. Opening the composer records nothing; the result is registered with «Registrar comunicación».
 */
export function BusinessContactDialog({detail,onClose,returnFocusTo,initialChannel,initialContactId,initialMaterial,onLog}:{detail:CommercialDetail;onClose:()=>void;returnFocusTo?:HTMLElement|null;
 /** Channel of the button that opened it; without one, WhatsApp when the business has a phone, otherwise Email. */initialChannel?:MessageChannel;initialContactId?:string;
 /** «Enviar material»: added to the draft once it is ready. */initialMaterial?:PickedSalesMaterial;/** A task's completion path keeps the composer open to log the result. */onLog?:(contactId:string,channel:string)=>void}){
 const settings=useQuery({queryKey:['settings'],queryFn:getSettings});
 const gate=useUserscriptContactBlock();
 const contacts=detail.contacts.filter(c=>!c.deletedAt);
 const hasPhone=!!(detail.account.telefono?.trim()||detail.account.whatsapp?.trim()||contacts.some(c=>c.phone?.trim()));
 const channel:MessageChannel=initialChannel??(hasPhone?'whatsapp':'email');
 const reason=businessContactReason({detail});
 const dataBlock=contactChannelBlock({channel,account:detail.account,contacts,canContact:!reason,gateReason:''});
 const gateReason=channel==='whatsapp'?gate.reason:'';
 const purpose=defaultContactPurpose(detail.account.status);
 const notices=(initialMaterial||gateReason)?<>
  {initialMaterial&&<p role="status">Material a enviar: «{initialMaterial.title}». Se agrega al mensaje cuando prepares el borrador; no se manda nada hasta que lo confirmes.</p>}
  {gateReason&&<UserscriptGateNotice gate={gate}/>}
 </>:undefined;
 return <ContactTemplateDialog open presentation="dialog" returnFocusTo={returnFocusTo} channel={channel} initialContactId={initialContactId}
  general={settings.data?{accountId:String(detail.account.id),purpose,otherPurpose:''}:undefined}
  contextNotices={notices} contextRequired={!!dataBlock} blockReason={settings.isPending?'Cargando los mensajes modelo…':settings.error?settings.error.message:reason||dataBlock||gateReason}
  templates={settings.data?.templates??[]} initialMaterialId={initialMaterial?.id} onLog={onLog} onFinished={onClose}
  onOpenChange={open=>{if(!open)onClose()}}/>;
}
