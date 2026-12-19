import {describe,it,expect} from 'vitest';
import {assertBusinessVisible,BUSINESS_OTHER_SELLER_MESSAGE,BUSINESS_UNASSIGNED_MESSAGE,isForeignReadOnly,assertAccountNoteWritable,assertAccountReadable,assertAccountViewable,assertAccountWritable,assertBusinessAccess,assertCanRecordDoNotContact,assertContactDataWritable,canAddBusinessNote,canEditBusinessContactData,canModifyBusiness,CrmForbidden,isOwnBusiness} from './crmPermissions';
import {DO_NOT_CONTACT_RECORD_DENIED,RESTRICTION_RECORD_DENIED} from './doNotContactPermission';
import {businessTaskAssignees,businessTaskDefaultAssignee} from './businessPermissions';
const owner={email:'owner@example.com',role:'user' as const};
const colleague={email:'colleague@example.com',role:'user' as const};
const admin={email:'admin@example.com',role:'admin' as const};
const business={assignedUserEmail:owner.email,archivedAt:null,mergedIntoId:null};
describe('CRM shared reading and owner-only modifications',()=>{
 it('allows colleagues to read, but never to modify',()=>{
  expect(()=>assertAccountReadable(colleague,business)).not.toThrow();
  expect(()=>assertAccountWritable(colleague,business)).toThrow(CrmForbidden);
  expect(canModifyBusiness(colleague,business)).toBe(false);
 });
 it('allows owner and admin to modify active businesses',()=>{
  for(const actor of [owner,admin])expect(()=>assertAccountWritable(actor,business)).not.toThrow();
 });
 it('keeps unassigned businesses read-only for sellers',()=>{
  expect(()=>assertAccountReadable(owner,{assignedUserEmail:null})).not.toThrow();
  expect(canModifyBusiness(owner,{assignedUserEmail:null})).toBe(false);
 });
 it('reserves archived business access for admins, including its previous owner',()=>{
  const archived={...business,archivedAt:new Date()};
  for(const actor of [owner,colleague]){
   expect(()=>assertAccountReadable(actor,archived)).toThrow(CrmForbidden);
   expect(canModifyBusiness(actor,archived)).toBe(false);
  }
  expect(()=>assertAccountWritable(admin,archived)).not.toThrow();
 });
 it('lets the responsible seller view her archived business read-only (decision 1C)',()=>{
  const archived={...business,archivedAt:new Date(),doNotContact:true};
  expect(()=>assertAccountViewable(owner,archived)).not.toThrow();
  expect(()=>assertAccountViewable(admin,archived)).not.toThrow();
  expect(()=>assertAccountViewable(colleague,archived)).toThrow('Solo su responsable o un administrador puede consultarlo');
  expect(()=>assertAccountViewable(owner,{...archived,assignedUserEmail:null})).toThrow(CrmForbidden);
  // Write guards stay closed for the owner: viewing never grants modifying.
  expect(()=>assertAccountReadable(owner,archived)).toThrow(CrmForbidden);
  expect(()=>assertAccountWritable(owner,archived)).toThrow('Este negocio está archivado. Solo un administrador puede modificarlo.');
  expect(canModifyBusiness(owner,archived)).toBe(false);
 });
 it('keeps active and deleted businesses on the shared reading rules',()=>{
  expect(()=>assertAccountViewable(colleague,business)).not.toThrow();
  for(const actor of [owner,admin])expect(()=>assertAccountViewable(actor,{...business,archivedAt:new Date(),deletedAt:new Date()})).toThrow('papelera');
 });
 it('blocks deleted businesses even for administrators',()=>{
  const deleted={...business,deletedAt:new Date()};
  for(const actor of [owner,colleague,admin]){
   expect(()=>assertAccountReadable(actor,deleted)).toThrow(CrmForbidden);
   expect(canModifyBusiness(actor,deleted)).toBe(false);
  }
 });
 it('prevents editing merged source businesses',()=>{
  expect(canModifyBusiness(admin,{...business,mergedIntoId:'42'})).toBe(false);
 });
});

describe('ownership (spec 111 matrix; owner decision 2026-12-02: the responsible owns it in both referral modes)',()=>{
 const help={assignedUserEmail:owner.email,referredToLeandro:true,referralMode:'help',referredOriginalOwnerEmail:owner.email,archivedAt:null,mergedIntoId:null};
 const handover={assignedUserEmail:admin.email,referredToLeandro:true,referralMode:'handover',referredOriginalOwnerEmail:owner.email,archivedAt:null,mergedIntoId:null};
 it('keeps a business the seller asked help for as hers',()=>{
  expect(isOwnBusiness(owner,help)).toBe(true);
  expect(canModifyBusiness(owner,help)).toBe(true);
  expect(()=>assertBusinessVisible(owner,help)).not.toThrow();
  expect(()=>assertAccountViewable(owner,{...help,archivedAt:new Date()})).not.toThrow();
 });
 it('lets the seller read, never modify, a business she handed over to the admin',()=>{
  expect(isOwnBusiness(owner,handover)).toBe(false);
  expect(canModifyBusiness(owner,handover)).toBe(false);
  expect(()=>assertBusinessVisible(owner,handover)).not.toThrow();
  expect(()=>assertAccountWritable(owner,handover)).toThrow(CrmForbidden);
  expect(canModifyBusiness(admin,handover)).toBe(true);
 });
 it('never matches without user or email',()=>{
  expect(isOwnBusiness(undefined,business)).toBe(false);
  expect(isOwnBusiness({email:'',role:'user'},{assignedUserEmail:''})).toBe(false);
 });
});

describe('contact data editing without managements (spec 111 D9)',()=>{
 it('lets only owner and admin edit',()=>{
  for(const actor of [owner,admin])expect(canEditBusinessContactData(actor,business)).toBe(true);
  expect(canEditBusinessContactData(colleague,business)).toBe(false);
  expect(()=>assertContactDataWritable(owner,business)).not.toThrow();
  expect(()=>assertContactDataWritable(colleague,business)).toThrow('Solo el responsable del negocio o un administrador puede modificarlo.');
 });
 it('never widens archived, trashed, merged, missing or No contactar businesses for sellers',()=>{
  for(const closed of [{...business,archivedAt:new Date()},{...business,deletedAt:new Date()},{...business,mergedIntoId:'42'},{...business,doNotContact:true}]){
   expect(canEditBusinessContactData(owner,closed)).toBe(false);
   expect(()=>assertContactDataWritable(owner,closed)).toThrow(CrmForbidden);
  }
  expect(canEditBusinessContactData(owner,undefined)).toBe(false);
  expect(canEditBusinessContactData(undefined,business)).toBe(false);
  expect(canEditBusinessContactData(admin,{...business,doNotContact:true})).toBe(true);
 });
 it('makes a No contactar business read-only for its responsible seller, with the admin lifting it (decision 1C)',()=>{
  const dnc={...business,doNotContact:true,deletedAt:null};
  expect(canModifyBusiness(owner,dnc)).toBe(false);
  expect(canModifyBusiness(admin,dnc)).toBe(true);
  expect(()=>assertAccountWritable(owner,dnc)).toThrow('pidió no ser contactado');
  expect(()=>assertAccountWritable(colleague,dnc)).toThrow(CrmForbidden);
  expect(()=>assertAccountWritable(admin,dnc)).not.toThrow();
  expect(()=>assertAccountViewable(owner,dnc)).not.toThrow();
 });
});

describe('assertCanRecordDoNotContact (HU-05)',()=>{
 it('allows the owner and an admin',()=>{
  expect(()=>assertCanRecordDoNotContact(owner,business)).not.toThrow();
  expect(()=>assertCanRecordDoNotContact(admin,{assignedUserEmail:null})).not.toThrow();
 });
 it('rejects another seller with the given message',()=>{
  expect(()=>assertCanRecordDoNotContact(colleague,business)).toThrow(DO_NOT_CONTACT_RECORD_DENIED);
  expect(()=>assertCanRecordDoNotContact(colleague,business,RESTRICTION_RECORD_DENIED)).toThrow(RESTRICTION_RECORD_DENIED);
  expect(()=>assertCanRecordDoNotContact(owner,{assignedUserEmail:null})).toThrow(CrmForbidden);
 });
 it('refuses the seller who handed a business over to the admin',()=>{
  expect(()=>assertCanRecordDoNotContact(owner,{assignedUserEmail:'leandro@example.com',referredToLeandro:true,referralMode:'handover',referredOriginalOwnerEmail:owner.email} as never)).toThrow(CrmForbidden);
 });
});

describe('assertBusinessAccess',()=>{
 const executorFor=(account:object)=>{const q={selectAll:()=>q,where:()=>q,forUpdate:()=>q,executeTakeFirstOrThrow:async()=>account};return {selectFrom:()=>q} as unknown as Parameters<typeof assertBusinessAccess>[0];};
 it('reads with the view guard and writes with the write guard',async()=>{
  const archived={id:'7',...business,archivedAt:new Date(),deletedAt:null};
  await expect(assertBusinessAccess(executorFor(archived),'7',owner)).resolves.toBe(archived);
  await expect(assertBusinessAccess(executorFor(archived),'7',owner,true)).rejects.toThrow('Este negocio está archivado. Solo un administrador puede modificarlo.');
  await expect(assertBusinessAccess(executorFor(archived),'7',admin,true)).resolves.toBe(archived);
  await expect(assertBusinessAccess(executorFor(archived),'7',colleague)).rejects.toThrow('Solo su responsable o un administrador puede consultarlo');
 });
});
describe('Owner decisions N15 (notes on No contactar) and N14 (business task assignees)',()=>{
 it('lets the owner add notes on No contactar but not on archived or someone else\'s businesses',()=>{
  const dnc={...business,doNotContact:true};
  expect(()=>assertAccountWritable(owner,dnc)).toThrow(CrmForbidden);
  expect(()=>assertAccountNoteWritable(owner,dnc)).not.toThrow();
  expect(canAddBusinessNote(owner,dnc)).toBe(true);
  expect(()=>assertAccountNoteWritable(colleague,dnc)).toThrow(CrmForbidden);
  expect(()=>assertAccountNoteWritable(owner,{...business,archivedAt:new Date()})).toThrow('archivado');
  expect(()=>assertAccountNoteWritable(admin,{...business,archivedAt:new Date()})).not.toThrow();
 });
 it('allows a business task only for its effective responsible or the acting admin',()=>{
  expect(businessTaskAssignees({account:business,actor:admin})).toEqual([owner.email,admin.email]);
  expect(businessTaskAssignees({account:business,actor:owner})).toEqual([owner.email]);
  // Owner decision 2026-12-02: a handed-over business is the admin's, so its tasks go to the admin, never to the seller who handed it over.
  const handedOver={assignedUserEmail:admin.email,referredToLeandro:true,referredOriginalOwnerEmail:owner.email};
  expect(businessTaskAssignees({account:handedOver,actor:admin})).toEqual([admin.email]);
  expect(businessTaskDefaultAssignee({account:handedOver,actor:admin})).toBe(admin.email);
  const help={assignedUserEmail:owner.email,referredToLeandro:true,referredOriginalOwnerEmail:owner.email};
  expect(businessTaskAssignees({account:help,actor:admin})).toEqual([owner.email,admin.email]);
  expect(businessTaskDefaultAssignee({account:help,actor:admin})).toBe(owner.email);
  expect(businessTaskDefaultAssignee({account:business,actor:admin})).toBe(owner.email);
  expect(businessTaskDefaultAssignee({account:{assignedUserEmail:null},actor:admin})).toBe(admin.email);
  expect(businessTaskAssignees({account:{assignedUserEmail:null},actor:admin})).toEqual([admin.email]);
 });
});

describe('assertBusinessVisible: sellers read every live business (owner decision 2026-12-19)',()=>{
 const foreign={id:'7',assignedUserEmail:colleague.email,archivedAt:null,deletedAt:null,mergedIntoId:null,doNotContact:false};
 const code=(check:()=>void):unknown=>{try{check();}catch(error){return (error as CrmForbidden).code;}return undefined;};
 it('opens a live business of another seller, an unassigned one and a No contactar one for reading only',()=>{
  for(const open of [foreign,{...foreign,assignedUserEmail:null},{...foreign,doNotContact:true}]){
   expect(()=>assertBusinessVisible(owner,open)).not.toThrow();
   expect(isForeignReadOnly(owner,open)).toBe(true);
   expect(()=>assertAccountWritable(owner,open)).toThrow(CrmForbidden);
   expect(()=>assertAccountNoteWritable(owner,open)).toThrow(CrmForbidden);
   expect(()=>assertContactDataWritable(owner,open)).toThrow(CrmForbidden);
   expect(canModifyBusiness(owner,open)).toBe(false);
  }
 });
 it('keeps the seller\'s own business and the admin out of the read-only case',()=>{
  expect(isForeignReadOnly(owner,{...foreign,assignedUserEmail:owner.email})).toBe(false);
  expect(isForeignReadOnly(admin,foreign)).toBe(false);
  expect(isForeignReadOnly(owner,{...foreign,deletedAt:new Date()})).toBe(false);
 });
 it('still answers 403 with the request kind for an archived business of another seller',()=>{
  const archived={...foreign,archivedAt:new Date()};
  expect(code(()=>assertBusinessVisible(owner,archived,{requestPending:true}))).toBe('BUSINESS_OTHER_SELLER');
  expect(()=>assertBusinessVisible(owner,archived)).toThrow(BUSINESS_OTHER_SELLER_MESSAGE);
  try{assertBusinessVisible(owner,archived,{requestPending:true});}catch(error){expect((error as CrmForbidden).details).toMatchObject({requestKind:'assign',accountId:'7',requestPending:true});}
  expect(code(()=>assertBusinessVisible(owner,{...archived,assignedUserEmail:null}))).toBe('BUSINESS_UNASSIGNED');
  expect(()=>assertBusinessVisible(owner,{...archived,assignedUserEmail:null})).toThrow(BUSINESS_UNASSIGNED_MESSAGE);
  expect(()=>assertBusinessVisible(admin,archived)).not.toThrow();
  expect(()=>assertBusinessVisible(owner,{...archived,assignedUserEmail:owner.email})).not.toThrow();
 });
 it('still answers 403 without a request kind for a merged business of another seller, and always closes the trash',()=>{
  try{assertBusinessVisible(owner,{...foreign,mergedIntoId:'9'});}catch(error){expect((error as CrmForbidden).details).toMatchObject({requestKind:null});}
  expect(()=>assertBusinessVisible(owner,{...foreign,mergedIntoId:'9'})).toThrow(CrmForbidden);
  expect(()=>assertBusinessVisible(owner,{...foreign,deletedAt:new Date()})).toThrow(CrmForbidden);
  expect(()=>assertBusinessVisible(admin,{...foreign,deletedAt:new Date()})).toThrow(CrmForbidden);
 });
});
