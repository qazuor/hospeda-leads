import {describe,expect,it} from 'vitest';
import {DNC_TASK_CANCEL_REASON} from './recontactTask';

describe('recontact task helpers (spec 111)',()=>{
 it('keeps the factual No contactar cancel reason the history shows',()=>{
  expect(DNC_TASK_CANCEL_REASON).toBe('Se canceló porque el negocio quedó marcado No contactar.');
 });
});
