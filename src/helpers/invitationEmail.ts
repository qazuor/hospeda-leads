/** The invitation email could not be sent; the message is the friendly `invitationFailureMessage`, safe to show. */
export class InvitationSendError extends Error{
 constructor(message:string){super(message);this.name='InvitationSendError';}
}

/** The admin action that sends an invitation email. */
export type InvitationAction='invite'|'resend'|'reactivate';

/**
 * Friendly message when the invitation email could not be sent (smoke 2: the raw «Brevo rechazó la invitación: unauthorized: Key not
 * found» reached the admin). The link is never shown: its token is deleted when the send fails, so there is nothing to copy.
 */
export function invitationFailureMessage({action}:{action:InvitationAction}):string {
 if(action==='invite')return 'El usuario quedó creado, pero no se pudo mandar el email de invitación. Reintentá más tarde con «Reenviar invitación».';
 if(action==='reactivate')return 'No se pudo mandar el email de invitación, así que el usuario sigue inactivo. Reintentá más tarde.';
 return 'No se pudo mandar el email de invitación. Reintentá más tarde.';
}
