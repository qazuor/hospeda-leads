import {describe,expect,it} from 'vitest';
import {isLandlineRecipient,whatsappNumber} from './whatsappNumber';

describe('whatsappNumber (spec 111 smoke M4)',()=>{
 it('adds the mobile 9 to an Argentine number typed locally',()=>{
  expect(whatsappNumber({phone:'3447 600700'})).toBe('5493447600700');
  expect(whatsappNumber({phone:'03447 600700'})).toBe('5493447600700');
  expect(whatsappNumber({phone:'+54 3447 600700'})).toBe('5493447600700');
 });
 it('keeps numbers that already carry the 9 and foreign numbers',()=>{
  expect(whatsappNumber({phone:'+54 9 3447 600700'})).toBe('5493447600700');
  expect(whatsappNumber({phone:'5493447600700'})).toBe('5493447600700');
  expect(whatsappNumber({phone:'+598 99 123 456'})).toBe('59899123456');
 });
 it('rejects what cannot be dialled',()=>{
  expect(whatsappNumber({phone:'3447 15 600700'})).toBeNull();
  expect(whatsappNumber({phone:'123456'})).toBeNull();
  expect(whatsappNumber({phone:null})).toBeNull();
 });
});

describe('the business landline as WhatsApp fallback (B-2)',()=>{
 it('is dialled as stored, without the 9',()=>{
  expect(whatsappNumber({phone:'03447 421180',mobile:false})).toBe('543447421180');
  expect(whatsappNumber({phone:'03447 421180'})).toBe('5493447421180');
 });
 it('is only the landline when no person and no business WhatsApp are involved',()=>{
  const account={whatsapp:null,telefono:'03447 421180'};
  expect(isLandlineRecipient({recipient:'03447 421180',contactId:null,account})).toBe(true);
  expect(isLandlineRecipient({recipient:'03447 421180',contactId:'5',account})).toBe(false);
  expect(isLandlineRecipient({recipient:'3447 600700',contactId:null,account:{whatsapp:'3447 600700',telefono:'03447 421180'}})).toBe(false);
  expect(isLandlineRecipient({recipient:'3447 600700',contactId:null,account})).toBe(false);
 });
});
