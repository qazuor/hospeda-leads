import {describe,expect,it} from 'vitest';
import {ARCHIVED_ACTION_REASON,ARCHIVED_ADD_REASON,DNC_ACTION_REASON,OTHER_OWNER_ACTION_REASON,recordChannelActions,recordLockedReason} from './businessRecord';

const account=(over:Record<string,unknown>={})=>({telefono:null,whatsapp:null,perfilInstagram:null,email:null,doNotContact:false,archivedAt:null,deletedAt:null,...over});
const gate={canModify:true,admin:false};

describe('recordChannelActions',()=>{
 it('opens every channel the business has data for',()=>{
  // Arrange + Act
  const actions=recordChannelActions({account:account({whatsapp:'3447 421180',perfilInstagram:'hotelsol',email:'a@b.com'}),contacts:[],...gate});
  // Assert
  expect(Object.values(actions).every(action=>action.kind==='open')).toBe(true);
 });

 it('offers «Agregar …» on the business field when the data is missing and the viewer can edit',()=>{
  const actions=recordChannelActions({account:account(),contacts:[],...gate});
  expect(actions).toEqual({
   whatsapp:{kind:'add',field:'whatsapp',label:'Agregar WhatsApp'},call:{kind:'add',field:'telefono',label:'Agregar teléfono fijo'},
   instagram:{kind:'add',field:'perfilInstagram',label:'Agregar Instagram'},email:{kind:'add',field:'email',label:'Agregar email'},
  });
 });

 it('also offers «Agregar …» to an admin',()=>{
  expect(recordChannelActions({account:account(),contacts:[],canModify:true,admin:true}).email.kind).toBe('add');
 });

 it('counts a person\'s phone and email as the business having them, but not a removed person\'s',()=>{
  const actions=recordChannelActions({account:account(),contacts:[{phone:'3447 1',email:null},{phone:null,email:'x@y.com',deletedAt:new Date()}],...gate});
  expect(actions.whatsapp.kind).toBe('open');expect(actions.call.kind).toBe('open');expect(actions.email.kind).toBe('add');
 });

 it('keeps the disabled button and its reason on someone else\'s business',()=>{
  const actions=recordChannelActions({account:account({whatsapp:'3447 1'}),contacts:[],canModify:false,admin:false});
  expect(actions.whatsapp).toEqual({kind:'off',reason:OTHER_OWNER_ACTION_REASON});
  expect(actions.email).toEqual({kind:'off',reason:OTHER_OWNER_ACTION_REASON});
 });

 it('keeps the archived reason on a seller\'s archived business',()=>{
  const actions=recordChannelActions({account:account({archivedAt:'2026-11-01'}),contacts:[],canModify:false,admin:false});
  expect(actions.instagram).toEqual({kind:'off',reason:ARCHIVED_ACTION_REASON});
 });

 it('never offers «Agregar …» on an archived business; an admin who can edit it is told to unarchive it',()=>{
  const actions=recordChannelActions({account:account({archivedAt:'2026-11-01',whatsapp:'3447 1'}),contacts:[],canModify:true,admin:true});
  expect(actions.whatsapp.kind).toBe('open');
  expect(actions.email).toEqual({kind:'off',reason:ARCHIVED_ADD_REASON});
 });

 it('blocks every channel of a No contactar business, with or without data, for sellers and admins',()=>{
  for(const admin of [false,true]){
   const actions=recordChannelActions({account:account({doNotContact:true,whatsapp:'3447 1'}),contacts:[],canModify:true,admin});
   expect(Object.values(actions)).toEqual(Array(4).fill({kind:'off',reason:DNC_ACTION_REASON}));
  }
 });
});

describe('recordLockedReason',()=>{
 it('locks No contactar for sellers only, then archived or someone else\'s',()=>{
  expect(recordLockedReason({account:account({doNotContact:true}),canModify:true,admin:false})).toBe(DNC_ACTION_REASON);
  expect(recordLockedReason({account:account({doNotContact:true}),canModify:true,admin:true})).toBe('');
  expect(recordLockedReason({account:account({archivedAt:'2026-11-01'}),canModify:false,admin:false})).toBe(ARCHIVED_ACTION_REASON);
  expect(recordLockedReason({account:account(),canModify:false,admin:false})).toBe(OTHER_OWNER_ACTION_REASON);
  expect(recordLockedReason({account:account(),canModify:true,admin:false})).toBe('');
 });
});
