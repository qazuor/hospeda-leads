import type {z} from 'zod';
import type {AdvancedFilterGroup,AdvancedFilterRule,schema} from '../endpoints/leads_GET.schema';
import {isBusinessStatus} from './businessStatus';

/**
 * Spec 111 (§API, `/_api/leads`; T-205): saved views and URLs written before 111 may carry filters on fields that no longer exist
 * (management stage, priority, commercial profile, «quién cargó», «asignado a» text, «medio de contacto», last result, recurrent,
 * attachment, «creado por», the old review mark, management type) or old business status values. They are dropped, never reinterpreted, and the
 * caller tells the user that some filters were removed.
 */

type ListInput=z.infer<typeof schema>;
/** Advanced-filter fields that disappeared with managements. */
export const REMOVED_FILTER_FIELDS:ReadonlySet<string>=new Set(['estado','managementType','prioridad','commercialProfile','quienCargo','asignadoA','medioContactoPreferido','resultadoUltimoContacto','clientePotencialRecurrente','archivoAdjunto','creadoPor','reviewStatus']);
/** Sort keys that no longer exist; the list falls back to the default sort. */
const REMOVED_SORTS:ReadonlySet<string>=new Set(['estado','commercialProfile','reviewStatus','quienCargo','asignadoA','medioContactoPreferido','resultadoUltimoContacto','prioridad','clientePotencialRecurrente','archivoAdjunto','creadoPor']);
/** Set filters (include, exclude, singular legacy) that no longer exist. */
const REMOVED_SET_FILTERS=[['estados','excludeEstados','estado'],['commercialProfiles','excludeCommercialProfiles','commercialProfile'],['prioridades','excludePrioridades','prioridad'],['asignados','excludeAsignados','asignado'],['quienesCargaron','excludeQuienesCargaron',null],['mediosContacto','excludeMediosContacto',null],['creadosPor','excludeCreadosPor',null]] as const;
const REMOVED_TEXT_FIELDS:ReadonlySet<string>=new Set(['resultadoUltimoContacto','archivoAdjunto']);

/** A rule survives when its field still exists and, for the status, its value is a 111 status (or empty). */
export function isCurrentFilterRule({rule}:{rule:AdvancedFilterRule}):boolean {
 if(REMOVED_FILTER_FIELDS.has(rule.field))return false;
 if(rule.field==='businessStatus'&&(rule.operator==='eq'||rule.operator==='neq'))return !rule.value||rule.value==='__EMPTY__'||isBusinessStatus(rule.value);
 return true;
}

/** Drops removed rules; a group left empty is dropped (an empty OR would match nothing). */
export function sanitizeFilterGroups({groups}:{groups:readonly AdvancedFilterGroup[]}):{groups:AdvancedFilterGroup[];removed:boolean} {
 let removed=false;
 const out=groups.flatMap(group=>{const rules=group.rules.filter(rule=>isCurrentFilterRule({rule}));if(rules.length!==group.rules.length)removed=true;return rules.length?[{rules}]:[];});
 return {groups:out,removed};
}

/** Returns the input without any removed filter and whether something was dropped. Pure. */
export function sanitizeBusinessListInput({input}:{input:ListInput}):{input:ListInput;removed:boolean} {
 const next:ListInput={...input};
 let removed=false;
 const drop=()=>{removed=true;};
 for(const [include,exclude,single] of REMOVED_SET_FILTERS){
  if(next[include].length||next[exclude].length){drop();next[include]=[];next[exclude]=[];}
  if(single&&next[single]){drop();next[single]=undefined;}
 }
 const textFilters=next.textFilters.filter(filter=>!REMOVED_TEXT_FIELDS.has(filter.field));
 if(textFilters.length!==next.textFilters.length){drop();next.textFilters=textFilters;}
 if(next.recurrent){drop();next.recurrent=undefined;}
 if(next.classification){drop();next.classification=undefined;}
 // The managements list and the stage board no longer exist: every request is the business table.
 next.entity='business';next.view='table';
 const groups=sanitizeFilterGroups({groups:next.filterGroups});
 if(groups.removed){drop();next.filterGroups=groups.groups;}
 if(next.sortBy&&REMOVED_SORTS.has(next.sortBy)){drop();next.sortBy=undefined;}
 return {input:next,removed};
}
