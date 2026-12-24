import {describe,expect,it} from 'vitest';
import {contactPurposeBlockReason,contactPurposeLabel,contactPurposeOptions,defaultContactPurpose} from './contactPurpose';

describe('contact purposes',()=>{
 it('offers every purpose but the retired verification in every status, and still names it for old rows',()=>{
  const all=['first_contact','resume','relationship','care','operations','other'];
  for(const status of ['new','contacted','interested','client',null,undefined])expect(contactPurposeOptions(status).map(o=>o.value)).toEqual(all);
  expect(defaultContactPurpose('new')).toBe('first_contact');expect(defaultContactPurpose('unknown')).toBe('first_contact');
  expect(contactPurposeLabel('verification')).toBe('Verificar el negocio');expect(contactPurposeLabel('nope')).toBeNull();
 });
 it('spec 111: resumes after a contact and keeps the relationship once sold',()=>{
  for(const status of ['contacted','in_conversation','interested','not_interested'])expect(defaultContactPurpose(status)).toBe('resume');
  for(const status of ['sold_pending','client'])expect(defaultContactPurpose(status)).toBe('relationship');
 });
 it('asks for the clarification of "Otro" and the client confirmation of "Acompañamiento"',()=>{
  const base={otherPurpose:'',isClient:false,confirmedClient:false};
  expect(contactPurposeBlockReason({...base,purpose:'other'})).toContain('aclaración');
  expect(contactPurposeBlockReason({...base,purpose:'other',otherPurpose:' x '})).toBe('');
  expect(contactPurposeBlockReason({...base,purpose:'care'})).toContain('Cliente');
  expect(contactPurposeBlockReason({...base,purpose:'care',confirmedClient:true})).toBe('');
  expect(contactPurposeBlockReason({...base,purpose:'care',isClient:true})).toBe('');
  expect(contactPurposeBlockReason({...base,purpose:'first_contact'})).toBe('');
 });
});
