import {describe,expect,it} from 'vitest';
import {advancedFilterField,dropUnknownFilterRules,schema} from '../endpoints/leads_GET.schema';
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
  it('drops pre-111 status rules and empty groups',()=>{
    const groups=[{rules:[{field:'businessStatus' as const,operator:'eq' as const,value:'reviewed'}]},{rules:[{field:'ciudad' as const,operator:'eq' as const,value:'Colón'},{field:'businessStatus' as const,operator:'neq' as const,value:'reviewed'}]}];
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

describe('advanced filter fields (spec 111)',()=>{
  const legacyFields=['estado','managementType','prioridad','commercialProfile','quienCargo','asignadoA','medioContactoPreferido','resultadoUltimoContacto','clientePotencialRecurrente','archivoAdjunto','creadoPor','reviewStatus'];
  it('lists no management field',()=>{
    expect(legacyFields.filter(field=>advancedFilterField.safeParse(field).success)).toEqual([]);
  });
  it('drops rules on removed or unknown fields before validation, keeps the rest and flags it',()=>{
    // Arrange: a saved view written before 111, as the URL sends it.
    const raw=JSON.stringify([{rules:[{field:'estado',operator:'eq',value:'Nuevo'}]},{rules:[{field:'ciudad',operator:'eq',value:'Colón'},{field:'managementType',operator:'eq',value:'main'},{field:'campoInventado',operator:'empty'}]}]);
    // Act
    const dropped=dropUnknownFilterRules({value:raw});
    const parsed=parse({filterGroups:raw});
    // Assert
    expect(dropped.removed).toBe(true);
    expect(parsed.filterGroups).toEqual([{rules:[{field:'ciudad',operator:'eq',value:'Colón'}]}]);
  });
  it('flags nothing for current rules and still rejects a malformed rule',()=>{
    expect(dropUnknownFilterRules({value:[{rules:[{field:'verified',operator:'is_true'}]}]}).removed).toBe(false);
    expect(()=>parse({filterGroups:JSON.stringify([{rules:[{field:'ciudad',operator:'no-such-operator'}]}])})).toThrow();
  });
});
