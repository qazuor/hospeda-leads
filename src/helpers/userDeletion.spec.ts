import {describe,expect,it} from 'vitest';
import {totalDeleteBlockers,userDeleteBlockedReason} from './userDeletion';

const none={businesses:0,sales:0,tasks:0,history:0};
const tail='Queda inactivo: borrarlo haría perder ese historial.';

describe('userDeleteBlockedReason',()=>{
  it('returns null when nothing blocks the deletion',()=>{
    expect(userDeleteBlockedReason(none)).toBeNull();
    expect(totalDeleteBlockers(none)).toBe(0);
  });
  // Closed, archived and deleted rows cannot be reassigned from the UI, so the reason never asks to reassign.
  it('never asks to reassign',()=>{
    expect(userDeleteBlockedReason({...none,sales:1})).not.toMatch(/Reasign/);
  });
  it('joins two kinds with y',()=>{
    expect(userDeleteBlockedReason({...none,businesses:23,tasks:4})).toBe(`Tiene a su nombre 23 negocios y 4 tareas. ${tail}`);
  });
  it('uses singular forms for exactly one',()=>{
    expect(userDeleteBlockedReason({...none,sales:1})).toBe(`Tiene a su nombre 1 venta. ${tail}`);
  });
  it('lists every kind with commas, history included',()=>{
    expect(userDeleteBlockedReason({businesses:2,sales:3,tasks:1,history:5})).toBe(`Tiene a su nombre 2 negocios, 3 ventas, 1 tarea y 5 registros de historial. ${tail}`);
  });
  it('mentions history alone',()=>{
    expect(userDeleteBlockedReason({...none,history:1})).toBe(`Tiene a su nombre 1 registro de historial. ${tail}`);
  });
  it('sums every blocker',()=>{
    expect(totalDeleteBlockers({businesses:1,sales:2,tasks:3,history:4})).toBe(10);
  });
});
