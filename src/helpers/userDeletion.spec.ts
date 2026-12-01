import {describe,expect,it} from 'vitest';
import {totalDeleteBlockers,userDeleteBlockedReason} from './userDeletion';

const none={businesses:0,managements:0,tasks:0,history:0};

describe('userDeleteBlockedReason',()=>{
  it('returns null when nothing blocks the deletion',()=>{
    expect(userDeleteBlockedReason(none)).toBeNull();
    expect(totalDeleteBlockers(none)).toBe(0);
  });
  it('joins businesses and tasks with y',()=>{
    expect(userDeleteBlockedReason({...none,businesses:23,tasks:4})).toBe('Tiene 23 negocios y 4 tareas asignados. Reasignalos antes de borrar.');
  });
  it('uses singular forms for exactly one',()=>{
    expect(userDeleteBlockedReason({...none,managements:1})).toBe('Tiene 1 gestión asignada. Reasignala antes de borrar.');
  });
  it('lists three kinds with commas',()=>{
    expect(userDeleteBlockedReason({businesses:2,managements:3,tasks:1,history:0})).toBe('Tiene 2 negocios, 3 gestiones y 1 tarea asignados. Reasignalos antes de borrar.');
  });
  it('mentions history alone and after assignments',()=>{
    expect(userDeleteBlockedReason({...none,history:5})).toBe('Tiene 5 registros de historial a su nombre, que se perderían.');
    expect(userDeleteBlockedReason({...none,businesses:1,history:1})).toBe('Tiene 1 negocio asignado. Reasignalo antes de borrar. También tiene 1 registro de historial a su nombre, que se perdería.');
  });
  it('sums every blocker',()=>{
    expect(totalDeleteBlockers({businesses:1,managements:2,tasks:3,history:4})).toBe(10);
  });
});
