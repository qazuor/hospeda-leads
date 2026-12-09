import {describe,expect,it,vi} from 'vitest';
import {brevoNoticeSender,classifyBrevoStatus,classifyFetchError,crmUrl,noticeEmailConfig,noticeEmailContent} from './noticeEmail';

const sender={name:'Hospeda',email:'notificaciones@hospeda.com.ar',replyTo:'contacto@hospeda.com.ar'};
const networkError=(code:string)=>Object.assign(new TypeError('fetch failed'),{cause:Object.assign(new Error(code),{code})});

describe('Brevo outcome classification (spec 115 §5.5)',()=>{
 it('maps HTTP statuses',()=>{
  expect(classifyBrevoStatus({status:201})).toBe('sent');
  expect(classifyBrevoStatus({status:429})).toBe('retryable');
  expect(classifyBrevoStatus({status:503})).toBe('retryable');
  expect(classifyBrevoStatus({status:500})).toBe('uncertain');
  expect(classifyBrevoStatus({status:502})).toBe('uncertain');
  expect(classifyBrevoStatus({status:400})).toBe('failed');
  expect(classifyBrevoStatus({status:401})).toBe('failed');
 });
 it('retries only network errors that prove nothing was sent',()=>{
  for(const code of ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ENETUNREACH'])expect(classifyFetchError({error:networkError(code)})).toBe('retryable');
  expect(classifyFetchError({error:networkError('ECONNRESET')})).toBe('uncertain');
  expect(classifyFetchError({error:networkError('UND_ERR_SOCKET')})).toBe('uncertain');
  expect(classifyFetchError({error:new DOMException('The operation was aborted due to timeout','TimeoutError')})).toBe('uncertain');
  expect(classifyFetchError({error:'weird'})).toBe('uncertain');
 });
});

describe('brevoNoticeSender',()=>{
 it('posts one email to Brevo with the sender and both bodies',async()=>{
  // Arrange
  const fetcher=vi.fn(async()=>new Response('{}',{status:201}));
  const send=brevoNoticeSender({apiKey:'key',sender,fetcher});
  // Act
  const status=await send({to:'seller@example.com',subject:'Asunto',html:'<p>Hola</p>',text:'Hola'});
  // Assert
  expect(status).toBe('sent');
  const [url,init]=fetcher.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe('https://api.brevo.com/v3/smtp/email');
  expect((init.headers as Record<string,string>)['api-key']).toBe('key');
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(String(init.body))).toEqual({sender:{name:'Hospeda',email:'notificaciones@hospeda.com.ar'},to:[{email:'seller@example.com'}],replyTo:{email:'contacto@hospeda.com.ar'},subject:'Asunto',htmlContent:'<p>Hola</p>',textContent:'Hola'});
 });
 it('classifies responses and thrown errors',async()=>{
  expect(await brevoNoticeSender({apiKey:'k',sender,fetcher:async()=>new Response('',{status:503})})({to:'a@b.c',subject:'s',html:'h',text:'t'})).toBe('retryable');
  expect(await brevoNoticeSender({apiKey:'k',sender,fetcher:async()=>{throw networkError('ECONNRESET');}})({to:'a@b.c',subject:'s',html:'h',text:'t'})).toBe('uncertain');
  expect(await brevoNoticeSender({apiKey:'k',sender,fetcher:async()=>{throw networkError('ENOTFOUND');}})({to:'a@b.c',subject:'s',html:'h',text:'t'})).toBe('retryable');
 });
});

describe('noticeEmailContent',()=>{
 const appUrl='https://crm.hospeda.com.ar/';
 it('uses the title as subject and links to the notice and to the settings',()=>{
  const email=noticeEmailContent({appUrl,notice:{title:'Te respondió un negocio',body:'Hotel <Sol>',link:'/inbox?account=3'}});
  expect(email.subject).toBe('Te respondió un negocio');
  expect(email.html).toContain('Hotel &lt;Sol&gt;');
  expect(email.html).toContain('href="https://crm.hospeda.com.ar/inbox?account=3"');
  expect(email.html).toContain('Abrir en el CRM');
  expect(email.html).toContain('https://crm.hospeda.com.ar/settings');
  expect(email.html).toContain('https://crm.hospeda.com.ar/hospeda-logo.jpg');
  expect(email.text).toContain('Abrir en el CRM: https://crm.hospeda.com.ar/inbox?account=3');
  expect(email.text).toContain('Te llegó porque no lo viste en 2 horas');
 });
 it('opens the home page without a link and skips an empty body',()=>{
  const email=noticeEmailContent({appUrl,notice:{title:'Aviso',body:'  ',link:null}});
  expect(email.text.startsWith('Abrir en el CRM: https://crm.hospeda.com.ar/')).toBe(true);
  expect(crmUrl({appUrl,path:'https://evil.example/x'})).toBe('https://crm.hospeda.com.ar/');
 });
});

describe('noticeEmailConfig',()=>{
 const env={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:'https://crm.hospeda.com.ar',BREVO_API_KEY:'key'};
 it('needs the delivery gate, a Brevo key and the public URL',()=>{
  expect(noticeEmailConfig({env})).toEqual({apiKey:'key',appUrl:'https://crm.hospeda.com.ar'});
  expect(noticeEmailConfig({env:{...env,BREVO_API_KEY:''}})).toBeNull();
  expect(noticeEmailConfig({env:{...env,NOTICE_DELIVERY_ENABLED:''}})).toBeNull();
  expect(noticeEmailConfig({env:{...env,PUBLIC_APP_URL:'https://staging.example'}})).toBeNull();
 });
});
