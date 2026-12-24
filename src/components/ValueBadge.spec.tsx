import {describe,expect,it} from 'vitest';
import {badgeTone,valueBadgeColors} from './ValueBadge';
import {businessStatusLabels,businessStatuses} from '../helpers/businessStatus';

describe('badgeTone',()=>{
 it('gives each business status its fixed semantic tone',()=>{
  expect(businessStatuses.map(key=>badgeTone('status',businessStatusLabels[key]))).toEqual(['slate','sky','pink','blue','violet','green','green','orange']);
 });
 it('gives retired management labels no semantic tone (spec 111)',()=>{
  expect(['Cerrada perdida','Revisado','Sin tarea agendada'].map(value=>badgeTone('status',value))).toEqual(['slate','slate','slate']);
 });
 it('assigns stable value-dependent hues to non-semantic values',()=>{
  for(const category of ['city','person','subtype','contact','generic'] as const){expect(valueBadgeColors(category,'Colón')).toEqual(valueBadgeColors(category,'Colón'));expect(valueBadgeColors(category,'Colón')['--badge-h' as never]).not.toBe(valueBadgeColors(category,'Gualeguaychú')['--badge-h' as never]);}
  expect(valueBadgeColors('city','Sin responsable')).toEqual(valueBadgeColors('status',''));
  expect(valueBadgeColors('city','Colón')).not.toEqual(valueBadgeColors('city','Gualeguaychú'));
  expect(badgeTone('status','Valor desconocido')).toBe('slate');
 });
 it('paints a vertical with its fixed rubro colour only in the vertical category',()=>{
  expect(valueBadgeColors('vertical','Gastronomía')['--badge-h' as never]).toBe('24');
  expect(valueBadgeColors('vertical','Alojamiento')).toEqual(valueBadgeColors('vertical','Alojamientos'));
  expect(valueBadgeColors('vertical','Gastronomía')).not.toEqual(valueBadgeColors('vertical','Alojamiento'));
  expect(valueBadgeColors('city','Gastronomía')).not.toEqual(valueBadgeColors('city','Colón'));
 });
 it('treats prototype property names as plain unknown values',()=>{
  for(const value of ['constructor','__proto__','toString','hasOwnProperty'])for(const category of ['status','city','generic'] as const){
   expect(badgeTone(category,value)).toBe('slate');
   expect(valueBadgeColors(category,value)).toEqual(valueBadgeColors(category,value));
  }
 });
});
