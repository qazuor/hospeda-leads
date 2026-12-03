import {z} from 'zod';
import {apiJson} from '../helpers/apiClient';
import type {DuplicateCandidate as SimilarCandidate} from '../helpers/businessDuplicateMatch';
/** Shared with the server (409) and the creation dialog (owner decisions 1C and 13). */
export const DNC_DUPLICATE_MESSAGE='Ese negocio pidió no ser contactado. Consultá con un administrador.';

/** GET /_api/business/similar (spec 111 §API): what the user typed in «Agregar negocio» (name, phone, Instagram or email) and the city if known. */
export const schema=z.object({q:z.string().trim().min(3).max(120),city:z.string().trim().max(200).optional()}).strict();
/** Query as the screen sends it. */
export type InputType=z.input<typeof schema>;
/** A similar business. `ownerName` only for admins. */
export type {SimilarCandidate};
/**
 * Response: at most 10 candidates (strong matches first, then score) and whether creating would be blocked (only the admin may create
 * anyway). `requestable`: the block can be answered with a request or «Es otro negocio, pedirle al admin» (false for No contactar phones).
 * `confirmable`: a seller blocked only by her own active businesses may create anyway after confirming («Crear igual», owner decision «opción 4»).
 */
export type OutputType={candidates:SimilarCandidate[];blocked:boolean;blockReason:string|null;requestable:boolean;confirmable:boolean};

/** Searches similar businesses for «Agregar negocio». */
export const findSimilarBusinesses=(input:InputType,init:RequestInit={}):Promise<OutputType>=>{
 const p=schema.parse(input);
 return apiJson<OutputType>('/_api/business/similar?'+new URLSearchParams({q:p.q,...(p.city?{city:p.city}:{})}),init,{fallback:'No se pudo revisar si el negocio ya existe.'});
};

/** @deprecated Pre-111 duplicate warning types, still read by old UI helpers until the Phase 2b screens replace them. */
export type DuplicateCheckInput = {nombre?:string; ciudad?:string; telefono?:string; email?:string; whatsapp?:string; instagram?:string; personPhone?:string};
/** @deprecated See `DuplicateCheckInput`. */
export type DuplicateCandidate = {id:string; nombre:string; ciudad:string|null; doNotContact:boolean; archived:boolean; deleted:false; status?:string|null; responsibleName?:string|null; reasons:string[]; canOpen:boolean; blocking:boolean};
