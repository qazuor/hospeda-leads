/**
 * «Derivar al admin» modes (owner decision 2026-12-02, spec 111). Client-safe: no database imports, so dialogs, cards and the server share
 * the same copy. Sellers never read an admin's name: the admin is always «el admin».
 */

/** Stored in `crm_accounts.referral_mode` while the business is referred. */
export const referralModes=['help','handover'] as const;
/** «Pedir ayuda al admin» (`help`) or «Pasárselo al admin» (`handover`). */
export type ReferralMode=(typeof referralModes)[number];

/** Option title and explanation shown in the «Derivar al admin» dialog. */
export const referralModeCopy:Readonly<Record<ReferralMode,{title:string;description:string}>>={
 help:{title:'Pedir ayuda al admin',description:'El negocio sigue siendo tuyo: seguís a cargo, lo ves en tu lista y tus tareas no cambian. El admin lo ve en «Para revisar» y puede registrar comunicaciones, tareas y notas. Si se vende, la venta es tuya. Cuando el admin termina, cierra la ayuda y todo sigue igual.'},
 handover:{title:'Pasárselo al admin',description:'El negocio pasa al admin con todas sus tareas pendientes. Sale de tu lista y de tus números, y ya no lo vas a ver. Si se vende, la venta es del admin. Si el admin te lo devuelve, vuelve a vos con sus tareas pendientes.'},
};

/** Chip next to the status of a referred business. */
export const referralModeTag:Readonly<Record<ReferralMode,string>>={help:'Ayuda del admin',handover:'Pasado al admin'};

/** Mode of a referred business; a referral stored without mode (before migration 077) reads as `help`. Null when not referred. */
export function referralModeOf({account}:{account:{referredToLeandro?:unknown;referralMode?:string|null}}):ReferralMode|null {
 if(!account.referredToLeandro)return null;
 return account.referralMode==='handover'?'handover':'help';
}

/** Name of the admin action that ends the referral: close the help, or give the business back. */
export const endReferralLabel=({mode}:{mode:ReferralMode}):string=>mode==='help'?'Cerrar ayuda':'Devolver al vendedor';

/** Name of the admin action that switches to the other mode. */
export const switchReferralLabel=({mode}:{mode:ReferralMode}):string=>mode==='help'?'Pasar al admin':'Cambiar a ayuda';
