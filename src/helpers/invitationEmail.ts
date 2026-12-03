/** The invitation email could not be sent; the message is the friendly `invitationFailureMessage`, safe to show. */
export class InvitationSendError extends Error{
 constructor(message:string){super(message);this.name='InvitationSendError';}
}

/** The admin action that sends an invitation email. */
export type InvitationAction='invite'|'invite_existing'|'resend'|'reactivate';

/**
 * Friendly message when the invitation email could not be sent (smoke 2: the raw «Brevo rechazó la invitación: unauthorized: Key not
 * found» reached the admin). The link is never shown: its token is deleted when the send fails, so there is nothing to copy.
 */
export function invitationFailureMessage({action}:{action:InvitationAction}):string {
 // Review of bc0f83ee: inviting an email that already had a user without password creates nothing new.
 if(action==='invite_existing')return 'Ese email ya tenía un usuario sin acceso creado, pero no se pudo mandar el email de invitación. Reintentá más tarde con «Reenviar invitación».';
 if(action==='invite')return 'El usuario quedó creado, pero no se pudo mandar el email de invitación. Reintentá más tarde con «Reenviar invitación».';
 if(action==='reactivate')return 'No se pudo mandar el email de invitación, así que el usuario sigue inactivo. Reintentá más tarde.';
 return 'No se pudo mandar el email de invitación. Reintentá más tarde.';
}
