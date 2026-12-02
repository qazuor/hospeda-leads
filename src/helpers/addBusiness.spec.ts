import {describe,expect,it} from 'vitest';
import {candidateAction,canSearch,createLabel,instagramUser,isStrongMatch,matchLabel,prefillFromSearch,relationLabel,searchKind,showRequestHint} from './addBusiness';

describe('search text',()=>{
 it('classifies phones, Instagram users and names',()=>{
  expect(searchKind({q:'3447 421180'})).toBe('phone');
  expect(searchKind({q:'+54 (3447) 42-1180'})).toBe('phone');
  expect(searchKind({q:'reservas@hosteria.com.ar'})).toBe('email');
  expect(searchKind({q:'@hosteriadelrio'})).toBe('instagram');
  expect(searchKind({q:'https://instagram.com/hotel.sol/'})).toBe('instagram');
  expect(searchKind({q:'hotel.sol'})).toBe('instagram');
  expect(searchKind({q:'Hostería del Río'})).toBe('name');
  expect(searchKind({q:'Hotel 3447421'})).toBe('name');
 });
 it('searches from 3 letters, or 6 digits for a phone',()=>{
  expect(canSearch({q:'ho'})).toBe(false);
  expect(canSearch({q:'hos'})).toBe(true);
  expect(canSearch({q:'34474'})).toBe(false);
  expect(canSearch({q:'344742'})).toBe(true);
 });
 it('prefills only the matching field',()=>{
  expect(prefillFromSearch({q:' Hotel Sol '})).toEqual({nombre:'Hotel Sol',telefono:'',instagram:''});
  expect(prefillFromSearch({q:'3447 421180'})).toEqual({nombre:'',telefono:'3447 421180',instagram:''});
  expect(prefillFromSearch({q:'@hotel.sol'})).toEqual({nombre:'',telefono:'',instagram:'hotel.sol'});
  expect(instagramUser('https://www.instagram.com/hotel.sol/?hl=es')).toBe('hotel.sol');
 });
});

describe('candidates',()=>{
 it('never names another seller to a seller; an admin reads the responsible',()=>{
  const candidate={relation:'other' as const,ownerName:'Marta'};
  expect(relationLabel({candidate,admin:false})).toBe('a cargo de otro vendedor');
  expect(relationLabel({candidate,admin:true})).toBe('a cargo de Marta');
  expect(relationLabel({candidate:{relation:'unassigned'},admin:false})).toBe('sin responsable');
 });
 it('shows the match reason',()=>{
  expect(matchLabel({candidate:{reason:'phone',score:100}})).toBe('Mismo teléfono');
  expect(matchLabel({candidate:{reason:'whatsapp',score:100}})).toBe('Mismo WhatsApp');
  expect(matchLabel({candidate:{reason:'email',score:100}})).toBe('Mismo email');
  expect(matchLabel({candidate:{reason:'instagram',score:100}})).toBe('Mismo Instagram');
  expect(matchLabel({candidate:{reason:'name',score:88}})).toBe('88% parecido');
  expect(matchLabel({candidate:{reason:'name',score:50}})).toBe('50% parecido');
  expect(isStrongMatch({candidate:{reason:'name',nameMatch:false}})).toBe(false);
  expect(isStrongMatch({candidate:{reason:'name',nameMatch:true}})).toBe(true);
  expect(isStrongMatch({candidate:{reason:'instagram',nameMatch:false}})).toBe(true);
 });
 it('offers open, transfer or assign by relation',()=>{
  expect(candidateAction({candidate:{relation:'mine',doNotContact:false,reason:'name'},admin:false})).toEqual({kind:'open'});
  expect(candidateAction({candidate:{relation:'other',doNotContact:false,reason:'name'},admin:false})).toMatchObject({kind:'request',request:'transfer',label:'Pedir que me lo pasen'});
  expect(candidateAction({candidate:{relation:'archived',doNotContact:false,reason:'name'},admin:false})).toMatchObject({request:'assign',label:'Pedir que me lo asignen'});
  expect(candidateAction({candidate:{relation:'other',doNotContact:true,reason:'phone'},admin:false})).toEqual({kind:'none'});
  expect(candidateAction({candidate:{relation:'other',doNotContact:true,reason:'whatsapp'},admin:false})).toEqual({kind:'none'});
  expect(candidateAction({candidate:{relation:'other',doNotContact:false,reason:'name'},admin:true})).toEqual({kind:'open'});
 });
 it('cuts the create label',()=>{
  expect(createLabel({q:'Sol'})).toBe('Crear “Sol” nuevo');
  expect(createLabel({q:'Hostería del Río Uruguay'})).toBe('Crear “Hostería del Río…” nuevo');
 });
});

describe('showRequestHint (smoke N1)',()=>{
 it('only when a match can be requested by a seller',()=>{
  const c=(relation:'mine'|'other'|'unassigned',doNotContact=false)=>({relation,doNotContact,reason:'name' as const});
  expect(showRequestHint({candidates:[c('mine')],admin:false})).toBe(false);
  expect(showRequestHint({candidates:[c('mine'),c('other')],admin:false})).toBe(true);
  expect(showRequestHint({candidates:[c('other')],admin:true})).toBe(false);
 });
});
