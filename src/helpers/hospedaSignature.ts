import {createHmac,timingSafeEqual} from 'node:crypto';

/** Accepted clock difference between Hospeda and the CRM (anti-replay, contract «Entrega HTTP»). */
export const HOSPEDA_SIGNATURE_TOLERANCE_SECONDS=300;

/**
 * Spec 113: verifies `X-Hospeda-Signature` against HMAC-SHA256(secret, `${timestamp}.${rawBody}`) in lowercase hex. The header carries
 * one or more `v1=<hex>` entries separated by commas and/or spaces (two during a secret rotation); any valid one is enough. Entries of
 * other schemes are ignored. The timestamp (`X-Hospeda-Timestamp`, unix seconds) must be within ±5 minutes. Constant-time comparison,
 * same pattern as `verifyInstagramSignature`.
 */
export function verifyHospedaSignature({rawBody,timestamp,signature,secret,nowMs=Date.now()}:{rawBody:Buffer;timestamp:string|null;signature:string|null;secret:string|undefined;nowMs?:number}):boolean {
 if(!secret||!signature||!timestamp||!/^\d{1,12}$/.test(timestamp))return false;
 if(Math.abs(nowMs-Number(timestamp)*1000)>HOSPEDA_SIGNATURE_TOLERANCE_SECONDS*1000)return false;
 const supplied=signature.split(/[\s,]+/).filter(entry=>/^v1=[a-f0-9]{64}$/i.test(entry)).map(entry=>Buffer.from(entry.slice(3),'hex'));
 if(!supplied.length)return false;
 const expected=createHmac('sha256',secret).update(`${timestamp}.`).update(rawBody).digest();
 let valid=false;
 for(const candidate of supplied)if(candidate.length===expected.length&&timingSafeEqual(candidate,expected))valid=true;
 return valid;
}

/** Signs a body the way Hospeda does (tests and local tooling). */
export const signHospedaBody=({rawBody,timestamp,secret}:{rawBody:Buffer|string;timestamp:string;secret:string}):string=>
 'v1='+createHmac('sha256',secret).update(`${timestamp}.`).update(rawBody).digest('hex');
