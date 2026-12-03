import {describe,expect,it} from 'vitest';
import {generalRecipientChoice} from './generalRecipient';

describe('generalRecipientChoice (spec 111 smoke N17)',()=>{
 const people=[{id:'22',isPrimary:false},{id:'21',isPrimary:true}];
 it('the business WhatsApp/phone wins over people, unless a person was asked for',()=>{
  expect(generalRecipientChoice({candidates:people,businessValue:'+5493447111111'})).toEqual({recipientId:'',mustChoose:false});
  expect(generalRecipientChoice({candidates:people,businessValue:'+5493447111111',requestedId:'22'})).toEqual({recipientId:'22',mustChoose:false});
 });
 it('without a business value: the primary person, then the only one, else choose',()=>{
  expect(generalRecipientChoice({candidates:people,businessValue:''})).toEqual({recipientId:'21',mustChoose:false});
  expect(generalRecipientChoice({candidates:[{id:'22'}],businessValue:''})).toEqual({recipientId:'22',mustChoose:false});
  expect(generalRecipientChoice({candidates:[{id:'1'},{id:'2'}],businessValue:''})).toEqual({recipientId:'',mustChoose:true});
 });
});
