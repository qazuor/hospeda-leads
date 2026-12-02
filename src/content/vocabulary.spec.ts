import {describe,expect,it} from 'vitest';
import {VOCAB,plural} from './vocabulary';

describe('vocabulary',()=>{
 it('holds the owner approved words (decision 6d, spec 111)',()=>{
  expect(VOCAB).toMatchObject({business:'Negocio',person:'Persona',contact:'Contactar',scheduleTask:'Agendar tarea',businessOwner:'Responsable del negocio',assignedTo:'Asignada a',deleteMistake:'Borrar (cargada por error)',noLongerNeeded:'Ya no hace falta',
   registerCommunication:'Registrar comunicación',note:'Nota',verified:'Verificado',unverified:'Sin verificar',nextTask:'Próxima tarea'});
 });

 it('drops the retired management words (spec 111 D1)',()=>{
  for(const key of ['management','managements','stage','managementOwner','logWhatHappened','logOutcome','howDidItGo','whatsNext','noTaskScheduled'])expect(VOCAB).not.toHaveProperty(key);
 });

 it('pluralizes counts',()=>{
  expect(plural(1,'tarea','tareas')).toBe('1 tarea');
  expect(plural(0,'tarea','tareas')).toBe('0 tareas');
  expect(plural(2,'persona','personas')).toBe('2 personas');
 });
});
