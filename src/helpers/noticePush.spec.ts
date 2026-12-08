import {describe,expect,it} from 'vitest';
import {PUSH_BODY_MAX,classifyPushError,noticePushPayload,noticePushTopic,pushConfig,pushDeliveryEnabled} from './noticePush';

describe('pushConfig (spec 115 §5.4)',()=>{
 it('needs both VAPID keys and defaults the subject',()=>{
  expect(pushConfig({env:{}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub'}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:' '}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv'}})).toEqual({publicKey:'pub',privateKey:'priv',subject:'mailto:notificaciones@hospeda.com.ar'});
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv',VAPID_SUBJECT:'mailto:x@example.com'}})?.subject).toBe('mailto:x@example.com');
 });
 it('is enabled only on an allowed host with keys',()=>{
  const env={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:'https://crm.hospeda.com.ar',VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv'};
  expect(pushDeliveryEnabled({env})).toBe(true);
  expect(pushDeliveryEnabled({env:{...env,VAPID_PRIVATE_KEY:undefined}})).toBe(false);
  expect(pushDeliveryEnabled({env:{...env,PUBLIC_APP_URL:'http://localhost:5173'}})).toBe(false);
 });
});

describe('noticePushPayload',()=>{
 it('keeps id, title, body and link',()=>{
  // Arrange
  const notice={id:'7',title:'Te respondió un negocio',body:'Hotel Sol',link:'/inbox?account=3'};
  // Act
  const payload=JSON.parse(noticePushPayload(notice));
  // Assert
  expect(payload).toEqual(notice);
 });
 it('keeps a null link',()=>{
  expect(JSON.parse(noticePushPayload({id:'1',title:'t',body:'',link:null})).link).toBeNull();
 });
 it('cuts the body to 200 characters without splitting a character',()=>{
  const body='ñ'.repeat(250)+'😀';
  const cut=JSON.parse(noticePushPayload({id:'1',title:'t',body,link:null})).body as string;
  expect([...cut]).toHaveLength(PUSH_BODY_MAX);
  expect(cut.endsWith('…')).toBe(true);
  expect(JSON.parse(noticePushPayload({id:'1',title:'t',body:'x'.repeat(200),link:null})).body).toBe('x'.repeat(200));
 });
 it('stays well under the 3 KB payload budget',()=>{
  expect(noticePushPayload({id:'9223372036854775807',title:'t'.repeat(200),body:'b'.repeat(5000),link:'/accounts/123456789'}).length).toBeLessThan(3000);
 });
});

describe('noticePushTopic',()=>{
 it('uses only URL-safe base64 characters and at most 32 of them, even for the largest id',()=>{
  const topic=noticePushTopic({id:'9223372036854775807'});
  expect(topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  expect(noticePushTopic({id:'1'})).not.toBe(noticePushTopic({id:'2'}));
 });
});

describe('classifyPushError',()=>{
 it('treats 404 and 410 as a gone subscription and anything else as a failure',()=>{
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:404})})).toBe('gone');
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:410})})).toBe('gone');
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:429})})).toBe('failed');
  expect(classifyPushError({error:new Error('Socket timeout')})).toBe('failed');
  expect(classifyPushError({error:null})).toBe('failed');
 });
});
