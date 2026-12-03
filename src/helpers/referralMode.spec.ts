import {describe,expect,it} from 'vitest';
import {endReferralLabel,referralModeCopy,referralModeOf,switchReferralLabel} from './referralMode';
import {referralTimelineTitle} from './businessRecord';

describe('referral modes (owner decision 2026-12-02)',()=>{
 it('reads the mode of a referred business and treats a referral stored without mode as help',()=>{
  expect(referralModeOf({account:{referredToLeandro:false,referralMode:'handover'}})).toBeNull();
  expect(referralModeOf({account:{referredToLeandro:true,referralMode:'handover'}})).toBe('handover');
  expect(referralModeOf({account:{referredToLeandro:true,referralMode:null}})).toBe('help');
 });
 it('names the admin actions by mode and explains each option without naming the admin',()=>{
  expect([endReferralLabel({mode:'help'}),endReferralLabel({mode:'handover'})]).toEqual(['Cerrar ayuda','Devolver al vendedor']);
  expect([switchReferralLabel({mode:'help'}),switchReferralLabel({mode:'handover'})]).toEqual(['Pasar al admin','Cambiar a ayuda']);
  expect(referralModeCopy.help.description).toContain('la venta es tuya');
  expect(referralModeCopy.handover.description).toContain('la venta es del admin');
 });
 it('titles each referral entry of Historia',()=>{
  expect(referralTimelineTitle({item:{referred:true,mode:'help',previousMode:null}})).toBe('Pidieron ayuda al admin');
  expect(referralTimelineTitle({item:{referred:true,mode:'handover',previousMode:null}})).toBe('Se lo pasaron al admin');
  expect(referralTimelineTitle({item:{referred:true,mode:'handover',previousMode:'help'}})).toBe('El admin se quedó con el negocio');
  expect(referralTimelineTitle({item:{referred:true,mode:'help',previousMode:'handover'}})).toBe('Volvió a «Pedir ayuda al admin»');
  expect(referralTimelineTitle({item:{referred:false,mode:null,previousMode:'help'}})).toBe('El admin cerró la ayuda');
  expect(referralTimelineTitle({item:{referred:false,mode:null,previousMode:'handover'}})).toBe('El admin lo devolvió');
  expect(referralTimelineTitle({item:{referred:true}})).toBe('Derivado al admin');
 });
});
