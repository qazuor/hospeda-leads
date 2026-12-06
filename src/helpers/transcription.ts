// Spec 114 §6.5: audio transcription with OpenAI (native fetch + FormData, no SDK). Never throws for provider errors.
import {z} from 'zod';

/** Why a transcription did not produce text. */
export type TranscriptionFailure='disabled'|'too_large'|'unsupported'|'rate_limited'|'provider_busy'|'provider_error'|'timeout'|'empty';
export type TranscriptionResult={readonly ok:true;readonly text:string}|{readonly ok:false;readonly reason:TranscriptionFailure};
/** OpenAI file limit per request (developers.openai.com, 05/12/2026). */
export const TRANSCRIPTION_MAX_BYTES=25*1024*1024;
export const TRANSCRIPTION_TIMEOUT_MS=60_000;
const DEFAULT_MODEL='gpt-transcribe',DEFAULT_BASE_URL='https://api.openai.com/v1';
const LOG_BODY_MAX=300;

const configSchema=z.object({OPENAI_API_KEY:z.string().trim().min(1).optional().catch(undefined),OPENAI_TRANSCRIBE_MODEL:z.string().trim().min(1).max(100).optional().catch(undefined),OPENAI_BASE_URL:z.string().trim().url().optional().catch(undefined)});
/**
 * Reads OPENAI_API_KEY (no key → null, the feature is disabled) and OPENAI_TRANSCRIBE_MODEL (default `gpt-transcribe`).
 * OPENAI_BASE_URL is a test-only override that points the integration suite at a mock; it is ignored unless CRM_TEST_DATABASE=1 or NODE_ENV is not production.
 * A provider HTTP 429 is `provider_busy`; `rate_limited` is the CRM's own hourly limit (set by the endpoint).
 */
export function transcriptionConfig(source:Record<string,string|undefined>=process.env):{apiKey:string;model:string;baseUrl:string}|null{
 const parsed=configSchema.parse(source);if(!parsed.OPENAI_API_KEY)return null;
 const overridable=source.CRM_TEST_DATABASE==='1'||source.NODE_ENV!=='production';
 return {apiKey:parsed.OPENAI_API_KEY,model:parsed.OPENAI_TRANSCRIBE_MODEL??DEFAULT_MODEL,baseUrl:((overridable?parsed.OPENAI_BASE_URL:undefined)??DEFAULT_BASE_URL).replace(/\/+$/,'')};
}

const responseSchema=z.object({text:z.string()});
const isAbort=(error:unknown)=>error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError');
const providerErrorSchema=z.object({error:z.object({type:z.string().nullish(),code:z.string().nullish()}).passthrough()}).passthrough();
const short=(value:string|null|undefined)=>value?value.slice(0,LOG_BODY_MAX):null;
/** Logs only the status and OpenAI's error `type`/`code`. The free-text message is never logged: a 401 echoes part of the key in it. */
async function logProviderError(status:number,response:Response):Promise<void>{
 let type:string|null=null,code:string|null=null;
 try{const parsed=providerErrorSchema.safeParse(await response.json());if(parsed.success){type=short(parsed.data.error.type);code=short(parsed.data.error.code);}}catch{}
 console.error('openai_transcription_error',{status,type,code});
}

/** Transcribes one audio clip with OpenAI. Returns a typed result; never throws for provider errors. `baseUrl` and `timeoutMs` exist for tests. */
export async function transcribeAudio({audio,fileName,language,fetchImpl=fetch,apiKey,model,baseUrl=DEFAULT_BASE_URL,timeoutMs=TRANSCRIPTION_TIMEOUT_MS}:{readonly audio:Blob;readonly fileName:string;readonly language:'es';readonly fetchImpl?:typeof fetch;readonly apiKey:string;readonly model:string;readonly baseUrl?:string;readonly timeoutMs?:number}):Promise<TranscriptionResult>{
 if(!apiKey)return {ok:false,reason:'disabled'};
 if(audio.size>TRANSCRIPTION_MAX_BYTES)return {ok:false,reason:'too_large'};
 const form=new FormData();form.append('file',audio,fileName);form.append('model',model);form.append('language',language);
 let response:Response;
 try{response=await fetchImpl(`${baseUrl.replace(/\/+$/,'')}/audio/transcriptions`,{method:'POST',headers:{Authorization:`Bearer ${apiKey}`},body:form,signal:AbortSignal.timeout(timeoutMs)});}
 catch(error){
  if(isAbort(error))return {ok:false,reason:'timeout'};
  console.error('openai_transcription_error',{status:0,body:'network error'});return {ok:false,reason:'provider_error'};
 }
 if(!response.ok){
  await logProviderError(response.status,response);
  return {ok:false,reason:response.status===429?'provider_busy':response.status===400||response.status===415?'unsupported':response.status===413?'too_large':'provider_error'};
 }
 let parsed:z.infer<typeof responseSchema>;
 try{parsed=responseSchema.parse(await response.json());}catch(error){
  if(isAbort(error))return {ok:false,reason:'timeout'};
  console.error('openai_transcription_error',{status:response.status,body:'invalid response'});return {ok:false,reason:'provider_error'};
 }
 const text=parsed.text.trim();
 return text?{ok:true,text}:{ok:false,reason:'empty'};
}
