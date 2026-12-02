import {plural} from '../content/vocabulary';

/** Seller-friendly counts of everything that would be lost or refused if a user row were deleted. */
/** `sales` are the sales the user is the seller of (spec 111): deleting the user would erase who earned them. */
export type UserDeleteBlockers={businesses:number;sales:number;tasks:number;history:number};

/** Total number of references that block the deletion. */
export const totalDeleteBlockers=({businesses,sales,tasks,history}:UserDeleteBlockers):number=>businesses+sales+tasks+history;

/**
 * Spanish reason shown when a deactivated user cannot be deleted, or `null` when nothing blocks it.
 * Only fully clean users can be deleted: closed, archived and deleted rows still reference the user and cannot be reassigned from the UI, so the reason never asks to reassign.
 * @example userDeleteBlockedReason({businesses:23,sales:0,tasks:4,history:0}) // "Tiene a su nombre 23 negocios y 4 tareas. Queda inactivo: borrarlo haría perder ese historial."
 */
export const userDeleteBlockedReason=(blockers:UserDeleteBlockers):string|null=>{
  const parts=[
    blockers.businesses>0&&plural(blockers.businesses,'negocio','negocios'),
    blockers.sales>0&&plural(blockers.sales,'venta','ventas'),
    blockers.tasks>0&&plural(blockers.tasks,'tarea','tareas'),
    blockers.history>0&&plural(blockers.history,'registro de historial','registros de historial')
  ].filter((part):part is string=>!!part);
  if(!parts.length)return null;
  const list=parts.length>1?`${parts.slice(0,-1).join(', ')} y ${parts[parts.length-1]}`:parts[0];
  return `Tiene a su nombre ${list}. Queda inactivo: borrarlo haría perder ese historial.`;
};
