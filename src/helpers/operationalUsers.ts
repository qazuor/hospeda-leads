/**
 * Spec 111 smoke N11: a user counts for assignment, «Todos los vendedores» and team stats only once active (not deactivated) and after
 * accepting the invitation, i.e. with a password (the CRM's only login). Pending invites stay visible in Configuración > Usuarios only.
 */
export function isOperationalUser({deactivatedAt,hasPassword}:{deactivatedAt?:Date|string|null;hasPassword?:boolean}):boolean{
 return !deactivatedAt&&hasPassword!==false;
}
