import {describe,expect,it} from 'vitest';
import {subscribeSchema,unsubscribeSchema} from './push.schema';

const valid={endpoint:'https://fcm.googleapis.com/fcm/send/abc123',keys:{p256dh:'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',auth:'tBHItJI5svbpez7KI4CCXg'}};

describe('push subscribe schema (spec 115 §5.7)',()=>{
 it('accepts a browser subscription with an optional user agent',()=>{
  expect(subscribeSchema.safeParse(valid).success).toBe(true);
  expect(subscribeSchema.safeParse({...valid,userAgent:'Mozilla/5.0'}).success).toBe(true);
 });
 it('rejects a non-https endpoint',()=>{
  expect(subscribeSchema.safeParse({...valid,endpoint:'http://fcm.googleapis.com/fcm/send/abc'}).success).toBe(false);
  expect(subscribeSchema.safeParse({...valid,endpoint:'not a url'}).success).toBe(false);
 });
 it('rejects endpoints outside the known push services',()=>{
  expect(subscribeSchema.safeParse({...valid,endpoint:'https://10.0.0.5/admin'}).success).toBe(false);
  expect(subscribeSchema.safeParse({...valid,endpoint:'https://fcm.googleapis.com.evil.com/x'}).success).toBe(false);
 });
 it('rejects keys outside base64url',()=>{
  expect(subscribeSchema.safeParse({...valid,keys:{...valid.keys,p256dh:'abc+def/ghi'.repeat(3)}}).success).toBe(false);
  expect(subscribeSchema.safeParse({...valid,keys:{...valid.keys,auth:'short'}}).success).toBe(false);
 });
 it('rejects a long user agent and extra fields',()=>{
  expect(subscribeSchema.safeParse({...valid,userAgent:'x'.repeat(301)}).success).toBe(false);
  expect(subscribeSchema.safeParse({...valid,expirationTime:null}).success).toBe(false);
 });
 it('needs an https endpoint to unsubscribe',()=>{
  expect(unsubscribeSchema.safeParse({endpoint:valid.endpoint}).success).toBe(true);
  expect(unsubscribeSchema.safeParse({endpoint:'ftp://x'}).success).toBe(false);
 });
});
