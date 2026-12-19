import {INSTALLED_ATTRIBUTE} from '../../userscript/src/announce';

/**
 * Owner decision 2026-12-19 (Android tablet): when this browser runs the CRM userscript, a `wa.me` send link opens WhatsApp Web
 * directly (`web.whatsapp.com/send`), where the script lives. On Android `wa.me` is claimed by the WhatsApp app, which took the seller
 * out of the browser; on a computer it also skips the api.whatsapp.com interstitial. Any other URL, or a browser without the script
 * (a phone that should open the app), is returned unchanged.
 */
export function whatsappWebUrl({url,scriptInstalled}:{url:string;scriptInstalled:boolean}):string{
 if(!scriptInstalled)return url;
 let parsed:URL;try{parsed=new URL(url);}catch{return url;}
 if(parsed.hostname!=='wa.me')return url;
 const phone=parsed.pathname.replace(/\D/g,'');if(!phone)return url;
 const target=new URL('https://web.whatsapp.com/send');target.searchParams.set('phone',phone);
 const text=parsed.searchParams.get('text');if(text)target.searchParams.set('text',text);
 return target.toString();
}

/** True when the CRM userscript announced itself on this page. */
export const userscriptInstalledHere=():boolean=>typeof document!=='undefined'&&document.documentElement.hasAttribute(INSTALLED_ATTRIBUTE);
