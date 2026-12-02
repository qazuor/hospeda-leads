/** Message shown (UI) and returned (server) when someone who is not responsible tries to record "Pidió no ser contactado" (decision D1). */
export const DO_NOT_CONTACT_RECORD_DENIED='Solo el responsable del negocio o un administrador puede registrar «Pidió no ser contactado».';
/** Spec 104 D2: message when someone who is not responsible tries to add a channel restriction (same rule as decision D1). */
export const RESTRICTION_RECORD_DENIED='Solo el responsable del negocio o un administrador puede registrar restricciones por canal.';
/** Message for any other change to a No contactar business (decision 1C). */
export const DO_NOT_CONTACT_READ_ONLY='Este negocio pidió no ser contactado. Solo un administrador puede modificarlo.';

/**
 * Decision D1 as narrowed by spec 111 (D9), single rule for client and server: "Pidió no ser contactado" may be recorded by an admin or by
 * the owner of the business: its responsible (crm_accounts.assigned_user_email) or, while it is referred to Leandro, its original owner.
 * The server mirrors it with `assertCanRecordDoNotContact` (crmPermissions.ts).
 */
export function canRecordDoNotContact({admin,userEmail,businessOwnerEmail,referredOriginalOwnerEmail}:{admin:boolean;userEmail?:string|null;businessOwnerEmail?:string|null;referredOriginalOwnerEmail?:string|null}):boolean {
  if(admin)return true;
  if(!userEmail)return false;
  return businessOwnerEmail===userEmail||referredOriginalOwnerEmail===userEmail;
}

/** Decision 1C: only an administrator lifts a No contactar block. */
export const DO_NOT_CONTACT_LIFT_DENIED='Solo un administrador puede levantar el bloqueo No contactar. Pedíselo a un administrador.';
