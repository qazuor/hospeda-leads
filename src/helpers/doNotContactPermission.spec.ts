import {describe,expect,it} from 'vitest';
import {canRecordDoNotContact,DO_NOT_CONTACT_RECORD_DENIED,RESTRICTION_RECORD_DENIED} from './doNotContactPermission';

const base={businessOwnerEmail:'owner@example.com'};
describe('canRecordDoNotContact (spec 111: admin or business owner only)',()=>{
  it('lets an admin record it',()=>expect(canRecordDoNotContact({...base,admin:true,userEmail:'admin@example.com'})).toBe(true));
  it('lets the business responsible record it',()=>expect(canRecordDoNotContact({...base,admin:false,userEmail:'owner@example.com'})).toBe(true));
  it('lets the original owner of a business referred to Leandro record it',()=>expect(canRecordDoNotContact({businessOwnerEmail:'leandro@example.com',referredOriginalOwnerEmail:'owner@example.com',admin:false,userEmail:'owner@example.com'})).toBe(true));
  it('rejects any other seller, whatever her tasks or communications on the business',()=>expect(canRecordDoNotContact({...base,admin:false,userEmail:'other@example.com'})).toBe(false));
  it('rejects a user without email even when the business has no owner',()=>{
    expect(canRecordDoNotContact({admin:false,userEmail:null,businessOwnerEmail:null})).toBe(false);
    expect(canRecordDoNotContact({admin:false,userEmail:undefined,businessOwnerEmail:undefined})).toBe(false);
  });
  it('does not match an unassigned business with an unassigned user',()=>expect(canRecordDoNotContact({admin:false,userEmail:'',businessOwnerEmail:'',referredOriginalOwnerEmail:''})).toBe(false));
  it('no longer mentions managements in its messages',()=>{
    for(const message of [DO_NOT_CONTACT_RECORD_DENIED,RESTRICTION_RECORD_DENIED])expect(message).not.toMatch(/gesti[oó]n/i);
  });
});
