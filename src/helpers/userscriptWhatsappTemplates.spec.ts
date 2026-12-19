// @vitest-environment node
import {describe,expect,it,vi} from 'vitest';
vi.mock('./db',()=>({db:{}}));
const {NO_PHONE,NOT_YOUR_BUSINESS,whatsappBlockReason,whatsappGeneralPeople}=await import('./userscriptWhatsappTemplates');
const {panelPurposes}=await import('./userscriptInstagramTemplates');

describe('WhatsApp panel people (contract v2)',()=>{
 it('without people with a phone, goes to the business WhatsApp or phone',()=>{
  expect(whatsappGeneralPeople({contacts:[{id:1,name:'Sin tel',phone:null,isPrimary:true}],eligibleIds:[],accountPhone:'+54 9 3442 45-3797'})).toEqual({contacts:[],businessPhone:'+54 9 3442 45-3797'});
 });
 it('with people with a phone, one must be chosen: only those without a restriction, the primary one by default, never the business phone',()=>{
  const contacts=[{id:1,name:'Ana',phone:'+5491111',isPrimary:false},{id:2,name:'Beto',phone:'+5492222',isPrimary:true},{id:3,name:'Ceci',phone:'+5493333',isPrimary:false}];
  expect(whatsappGeneralPeople({contacts,eligibleIds:['1','2'],accountPhone:'+5490000'})).toEqual({businessPhone:null,contacts:[{id:'1',name:'Ana',phone:'+5491111',default:false},{id:'2',name:'Beto',phone:'+5492222',default:true}]});
  expect(whatsappGeneralPeople({contacts,eligibleIds:['3'],accountPhone:null})?.contacts).toEqual([{id:'3',name:'Ceci',phone:'+5493333',default:true}]);
 });
 it('is null when nobody can receive it (every person restricted, or no phone at all)',()=>{
  expect(whatsappGeneralPeople({contacts:[{id:1,name:'Ana',phone:'+5491111',isPrimary:true}],eligibleIds:[],accountPhone:'+5490000'})).toBeNull();
  expect(whatsappGeneralPeople({contacts:[],eligibleIds:[],accountPhone:'  '})).toBeNull();
 });
});

describe('WhatsApp panel block reason (contract v2)',()=>{
 it('No contactar first, then a business that is not hers, then nobody to write to',()=>{
  expect(whatsappBlockReason({doNotContact:true,canModify:false,people:false})).toBe('El negocio tiene No contactar activo.');
  expect(whatsappBlockReason({doNotContact:false,canModify:false,people:true})).toBe(NOT_YOUR_BUSINESS);
  expect(whatsappBlockReason({doNotContact:false,canModify:true,people:false})).toBe(NO_PHONE);
  expect(whatsappBlockReason({doNotContact:false,canModify:true,people:true})).toBeNull();
 });
});

describe('panel purposes by business status (spec 111)',()=>{
 it('every status offers the sales purposes; «care» only for a client; never «verification»',()=>{
  const nuevo=panelPurposes({status:'new'}).map(p=>p.value);expect(nuevo).toContain('first_contact');expect(nuevo).not.toContain('verification');
  const contacted=panelPurposes({status:'contacted'}).map(p=>p.value);
  expect(contacted).not.toContain('verification');expect(contacted).not.toContain('care');expect(contacted).toContain('resume');
  expect(panelPurposes({status:'sold_pending'}).map(p=>p.value)).not.toContain('care');
  expect(panelPurposes({status:'client'}).map(p=>p.value)).toContain('care');
 });
});
