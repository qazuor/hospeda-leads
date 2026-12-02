import {describe,expect,it} from 'vitest';
import {schema} from '../endpoints/leads_GET.schema';
import {isCurrentFilterRule,sanitizeBusinessListInput,sanitizeFilterGroups} from './businessListSanitize';

const parse=(query:Record<string,string>)=>schema.parse(query);

describe('sanitizeBusinessListInput',()=>{
  it('keeps a current input untouched',()=>{
    // Arrange
    const input=parse({ciudades:JSON.stringify(['Colón']),sortBy:'nombre'});
    // Act
    const result=sanitizeBusinessListInput({input});
    // Assert
    expect(result.removed).toBe(false);
    expect(result.input.ciudades).toEqual(['Colón']);
    expect(result.input.sortBy).toBe('nombre');
  });
  it('drops management filters, legacy sorts and flags them',()=>{
    const input=parse({estados:JSON.stringify(['Nuevo']),prioridad:'Alta',recurrent:'true',classification:'won',sortBy:'prioridad',textFilters:JSON.stringify([{field:'archivoAdjunto',mode:'not_empty'},{field:'nombre',mode:'contains',value:'x'}])});
    const result=sanitizeBusinessListInput({input});
    expect(result.removed).toBe(true);
    expect(result.input.estados).toEqual([]);
    expect(result.input.prioridad).toBeUndefined();
    expect(result.input.recurrent).toBeUndefined();
    expect(result.input.classification).toBeUndefined();
    expect(result.input.sortBy).toBeUndefined();
    expect(result.input.textFilters).toEqual([{field:'nombre',mode:'contains',value:'x'}]);
  });
  it('turns the managements list and the board into the business table without flagging',()=>{
    const result=sanitizeBusinessListInput({input:parse({entity:'opportunity',view:'board'})});
    expect(result.input.entity).toBe('business');
    expect(result.input.view).toBe('table');
    expect(result.removed).toBe(false);
  });
});

describe('sanitizeFilterGroups',()=>{
  it('drops removed rules and empty groups',()=>{
    const groups=[{rules:[{field:'estado' as const,operator:'eq' as const,value:'Nuevo'}]},{rules:[{field:'ciudad' as const,operator:'eq' as const,value:'Colón'},{field:'reviewStatus' as const,operator:'is_true' as const}]}];
    const result=sanitizeFilterGroups({groups});
    expect(result.removed).toBe(true);
    expect(result.groups).toEqual([{rules:[{field:'ciudad',operator:'eq',value:'Colón'}]}]);
  });
  it('keeps only spec 111 status values',()=>{
    expect(isCurrentFilterRule({rule:{field:'businessStatus',operator:'eq',value:'interested'}})).toBe(true);
    expect(isCurrentFilterRule({rule:{field:'businessStatus',operator:'eq',value:'reviewed'}})).toBe(false);
    expect(isCurrentFilterRule({rule:{field:'businessStatus',operator:'empty'}})).toBe(true);
  });
});
