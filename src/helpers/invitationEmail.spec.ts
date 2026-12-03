import {describe,expect,it} from 'vitest';
import {invitationFailureMessage} from './invitationEmail';

describe('invitationFailureMessage (smoke 2)',()=>{
 it('is friendly Spanish, never the provider detail',()=>{
  // Arrange / Act
  const messages=(['invite','resend','reactivate'] as const).map(action=>invitationFailureMessage({action}));
  // Assert
  expect(messages[0]).toBe('El usuario quedó creado, pero no se pudo mandar el email de invitación. Reintentá más tarde con «Reenviar invitación».');
  expect(messages[1]).toBe('No se pudo mandar el email de invitación. Reintentá más tarde.');
  expect(messages[2]).toContain('sigue inactivo');
  for(const message of messages)expect(message).not.toMatch(/Brevo|unauthorized|Key not found/i);
 });
 it('does not say «quedó creado» for an email that already had a user (review of bc0f83ee)',()=>{
  const message=invitationFailureMessage({action:'invite_existing'});
  expect(message).not.toContain('quedó creado');
  expect(message).toContain('«Reenviar invitación»');
 });
});
