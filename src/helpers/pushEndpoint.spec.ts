import {describe,expect,it} from 'vitest';
import {isPushServiceEndpoint} from './pushEndpoint';

const ok=(endpoint:string)=>isPushServiceEndpoint({endpoint});

describe('isPushServiceEndpoint (SSRF guard)',()=>{
 it('accepts the browsers\' push services',()=>{
  expect(ok('https://fcm.googleapis.com/fcm/send/abc:APA91b')).toBe(true);
  expect(ok('https://updates.push.services.mozilla.com/wpush/v2/gAAAA')).toBe(true);
  expect(ok('https://web.push.apple.com/QGuQyavXutnMH')).toBe(true);
  expect(ok('https://wns2-bl2p.notify.windows.com/w/?token=x')).toBe(true);
  expect(ok('https://FCM.googleapis.com/fcm/send/x')).toBe(true);
 });
 it('rejects internal or arbitrary hosts',()=>{
  expect(ok('https://localhost/x')).toBe(false);
  expect(ok('https://127.0.0.1/x')).toBe(false);
  expect(ok('https://[::1]/x')).toBe(false);
  expect(ok('https://10.0.0.5/x')).toBe(false);
  expect(ok('https://postgres/x')).toBe(false);
  expect(ok('https://push.example.com/x')).toBe(false);
 });
 it('rejects look-alike hosts, other schemes, ports and credentials',()=>{
  expect(ok('https://fcm.googleapis.com.evil.com/x')).toBe(false);
  expect(ok('https://evilfcm.googleapis.com/x')).toBe(false);
  expect(ok('https://push.services.mozilla.com/x')).toBe(false);
  expect(ok('https://evil-notify.windows.com/x')).toBe(false);
  expect(ok('http://fcm.googleapis.com/fcm/send/x')).toBe(false);
  expect(ok('https://fcm.googleapis.com:8443/fcm/send/x')).toBe(false);
  expect(ok('https://user:pass@fcm.googleapis.com/fcm/send/x')).toBe(false);
  expect(ok('not a url')).toBe(false);
 });
});
