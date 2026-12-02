import {z} from 'zod';

/** Values of `users.sex` the CRM writes. */
export const USER_SEX_VALUES=['masculino','femenino','otro','prefiero_no_decir'] as const;
/** A stored or submitted `users.sex`. */
export type UserSex=(typeof USER_SEX_VALUES)[number];
const legacy:Readonly<Record<string,UserSex>>={f:'femenino',femenino:'femenino',mujer:'femenino',m:'masculino',masculino:'masculino',hombre:'masculino',otro:'otro',prefiero_no_decir:'prefiero_no_decir'};

/**
 * Normalizes a stored `users.sex` (legacy imports and seeds wrote «F»/«M»): F/M map to femenino/masculino, empty is null, and any other
 * unknown value becomes «prefiero_no_decir» instead of failing a save the user did not touch (spec 111 smoke M2).
 */
export function normalizeUserSex(value:unknown):UserSex|null{
 if(value==null)return null;
 const text=String(value).trim().toLowerCase();
 if(!text)return null;
 return legacy[text]??'prefiero_no_decir';
}

/** Zod input for `sex`: accepts legacy values and stores a known one or null. */
export const userSexInput=z.preprocess(normalizeUserSex,z.enum(USER_SEX_VALUES).nullable());
