import {sql} from 'kysely';

/** Server only. SQL predicate over a `users` alias: the user accepted the invitation (has a password), see `isOperationalUser`. */
export const acceptedInvitation=(alias:string)=>sql<boolean>`EXISTS (SELECT 1 FROM user_passwords p WHERE p.user_id=${sql.ref(alias+'.id')})`;
