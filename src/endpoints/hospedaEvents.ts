import {hospedaWebhookSecret} from '../helpers/hospedaConfig';
import {hospedaEnvelopeSchema} from '../helpers/hospedaContract';
import {verifyHospedaSignature} from '../helpers/hospedaSignature';
import {kickHospedaProcessor,storeHospedaEvent} from '../helpers/hospedaProcessor';

/** Maximum push body (contract «Entrega HTTP»). The global /_api body limit is the same 256 KiB. */
export const HOSPEDA_MAX_BODY_BYTES=256*1024;

const plain=(status:number,error:string)=>Response.json({error},{status});

/**
 * POST /_api/integrations/hospeda/events (spec 113 §Recepción de eventos). No session: Hospeda signs each attempt.
 * 503 integration off or no secret · 413 over 256 KiB · 401 bad signature or stale timestamp · 415 not JSON · 400 invalid envelope
 * (logs the type only, never the body) · 200 stored or duplicate. Processing runs afterwards; the response never waits for it.
 */
export async function handle(request:Request):Promise<Response> {
 const secret=hospedaWebhookSecret();
 if(!secret)return plain(503,'Hospeda integration not configured');
 if(Number(request.headers.get('Content-Length')??0)>HOSPEDA_MAX_BODY_BYTES)return plain(413,'Payload too large');
 const raw=Buffer.from(await request.arrayBuffer());
 if(raw.length>HOSPEDA_MAX_BODY_BYTES)return plain(413,'Payload too large');
 if(!verifyHospedaSignature({rawBody:raw,timestamp:request.headers.get('X-Hospeda-Timestamp'),signature:request.headers.get('X-Hospeda-Signature'),secret}))return plain(401,'Invalid signature');
 if(!/^application\/json\b/i.test(request.headers.get('Content-Type')??''))return plain(415,'Expected application/json');
 let value:unknown;
 try{value=JSON.parse(raw.toString('utf8'));}catch{return plain(415,'Body is not JSON');}
 const parsed=hospedaEnvelopeSchema.safeParse(value);
 if(!parsed.success){
  const type=value&&typeof value==='object'&&typeof (value as {type?:unknown}).type==='string'?String((value as {type:string}).type).slice(0,100):'unknown';
  console.warn(`[hospeda] invalid event envelope (type ${type})`);
  return plain(400,'Invalid event envelope');
 }
 const stored=await storeHospedaEvent({envelope:parsed.data,via:'push'});
 void kickHospedaProcessor();
 return Response.json({received:true,duplicate:!stored});
}
