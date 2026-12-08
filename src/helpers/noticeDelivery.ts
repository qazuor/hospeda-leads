/** Hosts allowed to deliver notices when `NOTICE_DELIVERY_HOSTS` is unset (spec 115 D12). */
export const DEFAULT_NOTICE_DELIVERY_HOSTS=['crm.hospeda.com.ar'] as const;

/** The environment variables the notice delivery reads. */
export type DeliveryEnv=Readonly<Record<string,string|undefined>>;

/**
 * Spec 115 D12: notices go out as push or email only with `NOTICE_DELIVERY_ENABLED=1` and the host of `PUBLIC_APP_URL` listed in
 * `NOTICE_DELIVERY_HOSTS` (comma-separated, default `crm.hospeda.com.ar`). A staging copy of production with real keys stays silent.
 */
export function noticeDeliveryAllowed({env=process.env}:{env?:DeliveryEnv}={}):boolean {
 if(env.NOTICE_DELIVERY_ENABLED!=='1')return false;
 let host:string;
 try{host=new URL(env.PUBLIC_APP_URL??'').hostname.toLowerCase();}catch{return false;}
 const configured=env.NOTICE_DELIVERY_HOSTS?.trim();
 const hosts=(configured?configured.split(','):[...DEFAULT_NOTICE_DELIVERY_HOSTS]).map(value=>value.trim().toLowerCase()).filter(Boolean);
 return hosts.includes(host);
}
