/**
 * Push services browsers subscribe through (spec 115). The server POSTs to every stored endpoint, so only these hosts are accepted:
 * anything else would let a signed-in user point the server at an internal address (SSRF).
 * Chrome/Android: FCM. Firefox: Mozilla autopush. Safari (macOS, iOS PWA): Apple. Edge/Windows: WNS.
 */
const EXACT_HOSTS=['fcm.googleapis.com','web.push.apple.com'] as const;
const HOST_SUFFIXES=['.push.services.mozilla.com','.notify.windows.com','.push.apple.com'] as const;

/** True for an https URL on a known push service host, default port, no credentials. */
export function isPushServiceEndpoint({endpoint}:{endpoint:string}):boolean {
 let url:URL;
 try{url=new URL(endpoint);}catch{return false;}
 if(url.protocol!=='https:'||url.port!==''||url.username||url.password)return false;
 const host=url.hostname.toLowerCase();
 return (EXACT_HOSTS as readonly string[]).includes(host)||HOST_SUFFIXES.some(suffix=>host.endsWith(suffix)&&host.length>suffix.length);
}
