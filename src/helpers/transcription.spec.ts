// @vitest-environment node
import {afterEach,describe,expect,it,vi} from 'vitest';
import {transcribeAudio,transcriptionConfig,TRANSCRIPTION_MAX_BYTES} from './transcription';

const KEY='sk-test-secret-key-123';
const base={audio:new Blob([new Uint8Array([1,2,3])],{type:'audio/ogg'}),fileName:'voice.ogg',language:'es' as const,apiKey:KEY,model:'gpt-transcribe'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
afterEach(()=>vi.restoreAllMocks());

describe('transcriptionConfig',()=>{
 it('is disabled without a key, defaults the model and accepts overrides',()=>{
  expect(transcriptionConfig({})).toBeNull();expect(transcriptionConfig({OPENAI_API_KEY:'  '})).toBeNull();
  expect(transcriptionConfig({OPENAI_API_KEY:KEY})).toEqual({apiKey:KEY,model:'gpt-transcribe',baseUrl:'https://api.openai.com/v1'});
  expect(transcriptionConfig({OPENAI_API_KEY:KEY,OPENAI_TRANSCRIBE_MODEL:'next-model',OPENAI_BASE_URL:'http://127.0.0.1:9/v1/'})).toEqual({apiKey:KEY,model:'next-model',baseUrl:'http://127.0.0.1:9/v1'});
  expect(transcriptionConfig({OPENAI_API_KEY:KEY,OPENAI_BASE_URL:'not a url'})?.baseUrl).toBe('https://api.openai.com/v1');
  // The base URL override is ignored in production unless the test database flag is set.
  expect(transcriptionConfig({OPENAI_API_KEY:KEY,OPENAI_BASE_URL:'http://127.0.0.1:9/v1',NODE_ENV:'production'})?.baseUrl).toBe('https://api.openai.com/v1');
  expect(transcriptionConfig({OPENAI_API_KEY:KEY,OPENAI_BASE_URL:'http://127.0.0.1:9/v1',NODE_ENV:'production',CRM_TEST_DATABASE:'1'})?.baseUrl).toBe('http://127.0.0.1:9/v1');
 });
});

describe('transcribeAudio',()=>{
 it('posts a multipart form with the bearer key and returns trimmed text',async()=>{
  const fetchImpl=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>json({text:'  Hola, me interesa \n'}));
  const result=await transcribeAudio({...base,fetchImpl});
  expect(result).toEqual({ok:true,text:'Hola, me interesa'});
  const [url,init]=fetchImpl.mock.calls[0]!;expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
  expect((init!.headers as Record<string,string>).Authorization).toBe(`Bearer ${KEY}`);
  const form=init!.body as FormData;expect(form.get('model')).toBe('gpt-transcribe');expect(form.get('language')).toBe('es');expect((form.get('file') as File).name).toBe('voice.ogg');
  expect(init!.signal).toBeInstanceOf(AbortSignal);
 });
 it('reports empty text as empty',async()=>{expect(await transcribeAudio({...base,fetchImpl:async()=>json({text:'   '})})).toEqual({ok:false,reason:'empty'});});
 it('reports disabled without a key and too_large above the provider limit without calling it',async()=>{
  const fetchImpl=vi.fn();
  expect(await transcribeAudio({...base,apiKey:'',fetchImpl})).toEqual({ok:false,reason:'disabled'});
  expect(await transcribeAudio({...base,audio:{size:TRANSCRIPTION_MAX_BYTES+1} as Blob,fetchImpl})).toEqual({ok:false,reason:'too_large'});
  expect(fetchImpl).not.toHaveBeenCalled();
 });
 it.each([[429,'provider_busy'],[400,'unsupported'],[415,'unsupported'],[413,'too_large'],[401,'provider_error'],[500,'provider_error'],[503,'provider_error']])('maps HTTP %i to %s',async(status,reason)=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  expect(await transcribeAudio({...base,fetchImpl:async()=>json({error:{message:'x'}},status)})).toEqual({ok:false,reason});
 });
 it('maps a network failure to provider_error',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  expect(await transcribeAudio({...base,fetchImpl:async()=>{throw new TypeError('fetch failed');}})).toEqual({ok:false,reason:'provider_error'});
 });
 it('maps a malformed 200 body to provider_error',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  expect(await transcribeAudio({...base,fetchImpl:async()=>json({nope:1})})).toEqual({ok:false,reason:'provider_error'});
  expect(await transcribeAudio({...base,fetchImpl:async()=>new Response('not json',{status:200})})).toEqual({ok:false,reason:'provider_error'});
 });
 it('times out when the provider never answers',async()=>{
  const fetchImpl=(_u:RequestInfo|URL,init?:RequestInit)=>new Promise<Response>((_res,rej)=>init!.signal!.addEventListener('abort',()=>rej(init!.signal!.reason)));
  expect(await transcribeAudio({...base,fetchImpl,timeoutMs:20})).toEqual({ok:false,reason:'timeout'});
 });
 it('logs a truncated provider body and never the key or the audio',async()=>{
  const spy=vi.spyOn(console,'error').mockImplementation(()=>{});
  await transcribeAudio({...base,fetchImpl:async()=>new Response('E'.repeat(5000),{status:500})});
  const logged=JSON.stringify(spy.mock.calls);expect(logged).toContain('openai_transcription_error');expect(logged.length).toBeLessThan(600);expect(logged).not.toContain(KEY);
 });
 it('logs only the type and code of an OpenAI error, never its message (a 401 echoes part of the key)',async()=>{
  const spy=vi.spyOn(console,'error').mockImplementation(()=>{});
  const body={error:{message:'Incorrect API key provided: sk-proj-****wxyz. You can find your API key at https://platform.openai.com.',type:'invalid_request_error',param:null,code:'invalid_api_key'}};
  await transcribeAudio({...base,fetchImpl:async()=>json(body,401)});
  expect(spy).toHaveBeenCalledWith('openai_transcription_error',{status:401,type:'invalid_request_error',code:'invalid_api_key'});
  expect(JSON.stringify(spy.mock.calls)).not.toContain('wxyz');
 });
});
