import {describe,expect,it} from 'vitest';
import {noticeDeliveryAllowed} from './noticeDelivery';

describe('noticeDeliveryAllowed (spec 115 D12)',()=>{
 const prod={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:'https://crm.hospeda.com.ar'};
 it('allows the production host by default',()=>{
  expect(noticeDeliveryAllowed({env:prod})).toBe(true);
 });
 it('needs NOTICE_DELIVERY_ENABLED=1',()=>{
  expect(noticeDeliveryAllowed({env:{...prod,NOTICE_DELIVERY_ENABLED:undefined}})).toBe(false);
  expect(noticeDeliveryAllowed({env:{...prod,NOTICE_DELIVERY_ENABLED:'true'}})).toBe(false);
 });
 it('stays silent on a host that is not listed',()=>{
  expect(noticeDeliveryAllowed({env:{...prod,PUBLIC_APP_URL:'https://staging-crm.hospeda.com.ar'}})).toBe(false);
  expect(noticeDeliveryAllowed({env:{...prod,PUBLIC_APP_URL:'not a url'}})).toBe(false);
  expect(noticeDeliveryAllowed({env:{...prod,PUBLIC_APP_URL:undefined}})).toBe(false);
 });
 it('reads a comma-separated host list, ignoring case and spaces',()=>{
  const env={...prod,PUBLIC_APP_URL:'https://Staging-CRM.hospeda.com.ar',NOTICE_DELIVERY_HOSTS:' crm.hospeda.com.ar , staging-crm.hospeda.com.ar '};
  expect(noticeDeliveryAllowed({env})).toBe(true);
  expect(noticeDeliveryAllowed({env:{...env,PUBLIC_APP_URL:'https://crm.hospeda.com.ar'}})).toBe(true);
  expect(noticeDeliveryAllowed({env:{...prod,NOTICE_DELIVERY_HOSTS:'other.example'}})).toBe(false);
 });
});
