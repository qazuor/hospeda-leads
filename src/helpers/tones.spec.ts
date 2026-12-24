import {describe,expect,it} from 'vitest';
import {toneHue,toneOfStatus,toneOfValue} from './tones';

describe('tones',()=>{
 it('returns the configured vivid hue for each named tone',()=>{
  const actual=toneHue('blue');
  expect(actual).toEqual([217,91]);
 });
 it('maps business status labels to the approved tones',()=>{
  const actual=['Nuevo','Contactado','En conversación','Interesado','Aceptó','Cliente','No le interesa','Archivado'].map(toneOfStatus);
  expect(actual).toEqual(['slate','sky','pink','blue','violet','green','orange','slate']);
 });
 it('maps priority values semantically',()=>{
  const actual=[toneOfValue('priority','alta'),toneOfValue('priority','media'),toneOfValue('priority','baja')];
  expect(actual).toEqual(['red','orange','green']);
 });
 it('gives retired labels no special tone (spec 111)',()=>{
  expect(['Revisado','En gestión','Cerrada ganada'].map(toneOfStatus)).toEqual(['slate','slate','slate']);
 });
 it('falls back to slate for unknown values, categories and prototype keys',()=>{
  const actual=[toneOfStatus('constructor'),toneOfStatus('__proto__'),toneOfStatus('Inexistente'),toneOfValue('review','Otro'),toneOfValue('priority','urgente'),toneOfValue('vertical','Hotel')];
  expect(actual).toEqual(['slate','slate','slate','slate','slate','slate']);
 });
 it('matches priority case-insensitively',()=>{
  const actual=[toneOfValue('priority','Alta'),toneOfValue('priority','MEDIA')];
  expect(actual).toEqual(['red','orange']);
 });
});
