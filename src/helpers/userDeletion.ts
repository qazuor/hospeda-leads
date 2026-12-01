import {plural} from '../content/vocabulary';

/** Seller-friendly counts of everything that would be lost or refused if a user row were deleted. */
export type UserDeleteBlockers={businesses:number;managements:number;tasks:number;history:number};

/** Total number of references that block the deletion. */
export const totalDeleteBlockers=({businesses,managements,tasks,history}:UserDeleteBlockers):number=>businesses+managements+tasks+history;

/**
 * Spanish reason shown when a deactivated user cannot be deleted, or `null` when nothing blocks it.
 * @example userDeleteBlockedReason({businesses:23,managements:0,tasks:4,history:0}) // "Tiene 23 negocios y 4 tareas asignados. Reasignalos antes de borrar."
 */
export const userDeleteBlockedReason=(blockers:UserDeleteBlockers):string|null=>{
  const assigned=[
    blockers.businesses>0&&plural(blockers.businesses,'negocio','negocios'),
    blockers.managements>0&&plural(blockers.managements,'gestión','gestiones'),
    blockers.tasks>0&&plural(blockers.tasks,'tarea','tareas')
  ].filter((part):part is string=>!!part);
  const list=assigned.length>1?`${assigned.slice(0,-1).join(', ')} y ${assigned[assigned.length-1]}`:assigned[0];
  const parts:string[]=[];
  if(list){
    const total=blockers.businesses+blockers.managements+blockers.tasks;
    parts.push(`Tiene ${list} ${total>1?'asignados':blockers.businesses?'asignado':'asignada'}. ${total>1?'Reasignalos':blockers.businesses?'Reasignalo':'Reasignala'} antes de borrar.`);
  }
  if(blockers.history>0)parts.push(`${list?'También tiene':'Tiene'} ${plural(blockers.history,'registro de historial','registros de historial')} a su nombre, que se ${blockers.history>1?'perderían':'perdería'}.`);
  return parts.length?parts.join(' '):null;
};
