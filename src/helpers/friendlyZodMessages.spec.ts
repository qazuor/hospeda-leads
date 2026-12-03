import {describe,expect,it} from 'vitest';
import {z} from 'zod';
import {installFriendlyZodMessages} from './friendlyZodMessages';

describe('installFriendlyZodMessages (smoke B1)',()=>{
 it('a client-side parse error reads as friendly Spanish, never as Zod JSON',()=>{
  installFriendlyZodMessages();installFriendlyZodMessages();
  const schema=z.object({nombre:z.string().min(1)}).strict();
  let message='';
  try{schema.parse({nombre:'Hotel',verifiedOn:'2026-01-01'});}catch(e){message=(e as Error).message;}
  expect(message).toBe('Revisá los datos del formulario y elegí un valor válido.');
  expect(message).not.toContain('unrecognized_keys');
 });
});
